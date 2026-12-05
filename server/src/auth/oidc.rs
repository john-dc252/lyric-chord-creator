use chrono::Utc;
use openidconnect::{
    AuthType, AuthenticationFlow, AuthorizationCode, ClientId, ClientSecret, CsrfToken, IssuerUrl,
    Nonce, OAuth2TokenResponse, PkceCodeChallenge, PkceCodeVerifier, RedirectUrl, Scope,
    TokenResponse,
    core::{CoreClient, CoreJsonWebKeySet, CoreProviderMetadata, CoreResponseType},
};
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, ExprTrait, QueryFilter, Set,
    sea_query::{Expr, Func},
};
use uuid::Uuid;

use crate::{
    entities::{oidc_identity, user},
    error::AppError,
    state::AppState,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OidcProvider {
    Google,
    Microsoft,
}

impl OidcProvider {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw.to_ascii_lowercase().as_str() {
            "google" => Ok(Self::Google),
            "microsoft" => Ok(Self::Microsoft),
            _ => Err(AppError::BadRequest(format!("Unsupported OIDC provider: {raw}"))),
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Google => "google",
            Self::Microsoft => "microsoft",
        }
    }
}

pub struct OidcStartResult {
    pub authorization_url: String,
    pub state: String,
    pub nonce: String,
    pub pkce_verifier: String,
}

pub struct VerifiedOidcUser {
    pub subject: String,
    pub email: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
}

fn oidc_http_client() -> Result<openidconnect::reqwest::Client, AppError> {
    openidconnect::reqwest::ClientBuilder::new()
        .redirect(openidconnect::reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| AppError::Internal(format!("OIDC HTTP client init failed: {e}")))
}

async fn discover_provider(
    state: &AppState,
    provider: OidcProvider,
) -> Result<(CoreProviderMetadata, String, String, String), AppError> {
    let http = oidc_http_client()?;
    let redirect_uri = format!(
        "{}/api/auth/oidc/{}/callback",
        state.config.public_server_url,
        provider.as_str()
    );

    match provider {
        OidcProvider::Google => {
            let cfg = state.config.google.as_ref().ok_or_else(|| {
                AppError::ProviderNotConfigured(
                    "Google OIDC is not configured (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET)".to_string(),
                )
            })?;
            let issuer = IssuerUrl::new("https://accounts.google.com".to_string())
                .map_err(|e| AppError::Internal(e.to_string()))?;
            let metadata = CoreProviderMetadata::discover_async(issuer, &http)
                .await
                .map_err(|e| AppError::Upstream(format!("Google OIDC discovery failed: {e}")))?;
            Ok((
                metadata,
                cfg.client_id.clone(),
                cfg.client_secret.clone(),
                redirect_uri,
            ))
        }
        OidcProvider::Microsoft => {
            let cfg = state.config.microsoft.as_ref().ok_or_else(|| {
                AppError::ProviderNotConfigured(
                    "Microsoft OIDC is not configured (set MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET)".to_string(),
                )
            })?;
            let discovery_url = format!(
                "https://login.microsoftonline.com/{}/v2.0/.well-known/openid-configuration",
                cfg.tenant
            );
            let mut raw_meta: serde_json::Value = state
                .http
                .get(&discovery_url)
                .send()
                .await
                .map_err(|e| AppError::Upstream(format!("Microsoft OIDC discovery failed: {e}")))?
                .error_for_status()
                .map_err(|e| AppError::Upstream(format!("Microsoft OIDC discovery failed: {e}")))?
                .json()
                .await
                .map_err(|e| AppError::Upstream(format!("Invalid Microsoft OIDC discovery JSON: {e}")))?;

            // Microsoft's /common/v2.0 endpoint returns `https://login.microsoftonline.com/{tenantid}/v2.0`
            if let Some(iss) = raw_meta.get("issuer").and_then(|v| v.as_str()) {
                let normalized = iss.replace("{tenantid}", &cfg.tenant);
                raw_meta["issuer"] = serde_json::Value::String(normalized);
            }

            let metadata: CoreProviderMetadata = serde_json::from_value(raw_meta)
                .map_err(|e| AppError::Upstream(format!("Failed to parse Microsoft OIDC metadata: {e}")))?;

            let jwks: CoreJsonWebKeySet = state
                .http
                .get(metadata.jwks_uri().as_str())
                .send()
                .await
                .map_err(|e| AppError::Upstream(format!("Microsoft JWKS fetch failed: {e}")))?
                .error_for_status()
                .map_err(|e| AppError::Upstream(format!("Microsoft JWKS fetch failed: {e}")))?
                .json()
                .await
                .map_err(|e| AppError::Upstream(format!("Invalid Microsoft JWKS JSON: {e}")))?;

            let metadata = metadata.set_jwks(jwks);
            Ok((
                metadata,
                cfg.client_id.clone(),
                cfg.client_secret.clone(),
                redirect_uri,
            ))
        }
    }
}

pub async fn start_oidc_login(
    state: &AppState,
    provider: OidcProvider,
) -> Result<OidcStartResult, AppError> {
    let (metadata, client_id, client_secret, redirect_uri) =
        discover_provider(state, provider).await?;

    let mut client = CoreClient::from_provider_metadata(
        metadata,
        ClientId::new(client_id),
        Some(ClientSecret::new(client_secret)),
    )
    .set_redirect_uri(RedirectUrl::new(redirect_uri).map_err(|e| AppError::Internal(e.to_string()))?);

    if provider == OidcProvider::Microsoft {
        client = client.set_auth_type(AuthType::RequestBody);
    }

    let (pkce_challenge, pkce_verifier) = PkceCodeChallenge::new_random_sha256();
    let mut auth_req = client
        .authorize_url(
            AuthenticationFlow::<CoreResponseType>::AuthorizationCode,
            CsrfToken::new_random,
            Nonce::new_random,
        )
        .add_scope(Scope::new("email".to_string()))
        .add_scope(Scope::new("profile".to_string()))
        .set_pkce_challenge(pkce_challenge);

    if provider == OidcProvider::Microsoft {
        // Entra ID v2.0 requires a resource scope (User.Read) to include `access_token` in the token response.
        auth_req = auth_req.add_scope(Scope::new("User.Read".to_string()));
    }

    let (auth_url, csrf_state, nonce) = auth_req.url();

    Ok(OidcStartResult {
        authorization_url: auth_url.to_string(),
        state: csrf_state.secret().clone(),
        nonce: nonce.secret().clone(),
        pkce_verifier: pkce_verifier.secret().clone(),
    })
}

pub async fn complete_oidc_login(
    state: &AppState,
    provider: OidcProvider,
    code: String,
    pkce_verifier: String,
    expected_nonce: String,
) -> Result<VerifiedOidcUser, AppError> {
    let (metadata, client_id, client_secret, redirect_uri) =
        discover_provider(state, provider).await?;
    let http = oidc_http_client()?;

    let mut client = CoreClient::from_provider_metadata(
        metadata,
        ClientId::new(client_id),
        Some(ClientSecret::new(client_secret)),
    )
    .set_redirect_uri(RedirectUrl::new(redirect_uri).map_err(|e| AppError::Internal(e.to_string()))?);

    if provider == OidcProvider::Microsoft {
        client = client.set_auth_type(AuthType::RequestBody);
    }

    let token_response = client
        .exchange_code(AuthorizationCode::new(code))
        .map_err(|e| AppError::Upstream(format!("OIDC token endpoint missing: {e}")))?
        .set_pkce_verifier(PkceCodeVerifier::new(pkce_verifier))
        .request_async(&http)
        .await
        .map_err(|e| AppError::Upstream(format!("OIDC code exchange failed: {e}")))?;

    let id_token = token_response
        .id_token()
        .ok_or_else(|| AppError::Upstream("Provider response missing ID token".to_string()))?;

    let mut verifier = client.id_token_verifier();
    if provider == OidcProvider::Microsoft {
        // Microsoft Entra /common/v2.0 issues tokens with concrete tenant UUIDs in `iss`.
        verifier = verifier.require_issuer_match(false);
    }

    let claims = id_token
        .claims(&verifier, &Nonce::new(expected_nonce))
        .map_err(|e| AppError::Unauthorized(format!("ID token verification failed: {e}")))?;

    if provider == OidcProvider::Microsoft {
        let iss = claims.issuer().as_str();
        if !iss.starts_with("https://login.microsoftonline.com/") || !iss.ends_with("/v2.0") {
            return Err(AppError::Unauthorized(format!(
                "Unexpected Microsoft issuer: {iss}"
            )));
        }
    }

    let _access_token_present = !token_response.access_token().secret().is_empty();

    let subject = claims.subject().as_str().to_string();
    let email = claims
        .email()
        .map(|e| e.as_str().to_string())
        .or_else(|| claims.preferred_username().map(|u| u.as_str().to_string()))
        .ok_or_else(|| AppError::Unauthorized("OIDC token missing email claim".to_string()))?;

    let display_name = claims
        .name()
        .and_then(|n| n.get(None))
        .map(|n| n.as_str().to_string())
        .unwrap_or_else(|| email.clone());

    let avatar_url = claims
        .picture()
        .and_then(|p| p.get(None))
        .map(|p| p.as_str().to_string());

    Ok(VerifiedOidcUser {
        subject,
        email,
        display_name,
        avatar_url,
    })
}

pub enum LinkIdentityOutcome {
    Linked,
    AlreadyLinkedToOtherUser,
}

pub async fn link_oidc_identity(
    state: &AppState,
    user_id: Uuid,
    provider: OidcProvider,
    verified: VerifiedOidcUser,
) -> Result<LinkIdentityOutcome, AppError> {
    let now = Utc::now().fixed_offset();
    let normalized_email = verified.email.trim().to_ascii_lowercase();

    if let Some(existing) = oidc_identity::Entity::find()
        .filter(oidc_identity::Column::Provider.eq(provider.as_str()))
        .filter(oidc_identity::Column::Subject.eq(&verified.subject))
        .one(&state.db)
        .await?
    {
        if existing.user_id != user_id {
            return Ok(LinkIdentityOutcome::AlreadyLinkedToOtherUser);
        }
        let mut active: oidc_identity::ActiveModel = existing.into();
        active.email = Set(normalized_email);
        active.update(&state.db).await?;
        return Ok(LinkIdentityOutcome::Linked);
    }

    let identity = oidc_identity::ActiveModel {
        id: Set(Uuid::new_v4()),
        user_id: Set(user_id),
        provider: Set(provider.as_str().to_string()),
        subject: Set(verified.subject),
        email: Set(normalized_email),
        created_at: Set(now),
    };
    identity.insert(&state.db).await?;
    Ok(LinkIdentityOutcome::Linked)
}

pub async fn upsert_oidc_user(
    state: &AppState,
    provider: OidcProvider,
    verified: VerifiedOidcUser,
) -> Result<user::Model, AppError> {
    let now = Utc::now().fixed_offset();
    let normalized_email = verified.email.trim().to_ascii_lowercase();

    if let Some(identity) = oidc_identity::Entity::find()
        .filter(oidc_identity::Column::Provider.eq(provider.as_str()))
        .filter(oidc_identity::Column::Subject.eq(&verified.subject))
        .one(&state.db)
        .await?
        && let Some(existing_user) = user::Entity::find_by_id(identity.user_id)
            .one(&state.db)
            .await?
    {
        let mut active: user::ActiveModel = existing_user.into();
        active.display_name = Set(verified.display_name);
        active.avatar_url = Set(verified.avatar_url);
        active.updated_at = Set(now);
        return Ok(active.update(&state.db).await?);
    }

    // Reuse existing user if same email (case-insensitive) already signed in via another OIDC provider
    let user_model = if let Some(existing) = user::Entity::find()
        .filter(ExprTrait::eq(
            Expr::expr(Func::lower(Expr::col(user::Column::Email))),
            normalized_email.as_str(),
        ))
        .one(&state.db)
        .await?
    {
        let mut active: user::ActiveModel = existing.into();
        active.display_name = Set(verified.display_name);
        if verified.avatar_url.is_some() {
            active.avatar_url = Set(verified.avatar_url);
        }
        active.updated_at = Set(now);
        active.update(&state.db).await?
    } else {
        let new_user = user::ActiveModel {
            id: Set(Uuid::new_v4()),
            email: Set(normalized_email.clone()),
            display_name: Set(verified.display_name),
            avatar_url: Set(verified.avatar_url),
            created_at: Set(now),
            updated_at: Set(now),
        };
        new_user.insert(&state.db).await?
    };

    let identity = oidc_identity::ActiveModel {
        id: Set(Uuid::new_v4()),
        user_id: Set(user_model.id),
        provider: Set(provider.as_str().to_string()),
        subject: Set(verified.subject),
        email: Set(normalized_email),
        created_at: Set(now),
    };
    identity.insert(&state.db).await?;

    Ok(user_model)
}
