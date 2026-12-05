use chrono::{Duration, Utc};
use openidconnect::PkceCodeChallenge;
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, QueryFilter, Set};
use serde::Deserialize;
use url::Url;
use uuid::Uuid;

use crate::{
    crypto::generate_random_token,
    entities::storage_connection,
    error::AppError,
    state::AppState,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StorageProviderKind {
    GoogleDrive,
    OneDrive,
}

impl StorageProviderKind {
    pub fn parse(raw: &str) -> Result<Self, AppError> {
        match raw.to_ascii_lowercase().as_str() {
            "google_drive" | "google" => Ok(Self::GoogleDrive),
            "onedrive" | "microsoft" => Ok(Self::OneDrive),
            _ => Err(AppError::BadRequest(format!(
                "Unsupported storage provider: {raw}"
            ))),
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::GoogleDrive => "google_drive",
            Self::OneDrive => "onedrive",
        }
    }
}

pub struct StorageOAuthStart {
    pub authorization_url: String,
    pub state: String,
    pub pkce_verifier: String,
}

#[derive(Deserialize)]
struct OAuthTokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: Option<i64>,
    scope: Option<String>,
}

pub fn start_storage_connect(
    state: &AppState,
    provider: StorageProviderKind,
) -> Result<StorageOAuthStart, AppError> {
    let csrf_state = generate_random_token(24);
    let (pkce_challenge, pkce_verifier) = PkceCodeChallenge::new_random_sha256();
    let redirect_uri = format!(
        "{}/api/storage/{}/callback",
        state.config.public_server_url,
        provider.as_str()
    );

    let url = match provider {
        StorageProviderKind::GoogleDrive => {
            let cfg = state.config.google.as_ref().ok_or_else(|| {
                AppError::ProviderNotConfigured("Google Drive OAuth is not configured".to_string())
            })?;
            let mut u = Url::parse("https://accounts.google.com/o/oauth2/v2/auth")
                .map_err(|e| AppError::Internal(e.to_string()))?;
            u.query_pairs_mut()
                .append_pair("client_id", &cfg.client_id)
                .append_pair("redirect_uri", &redirect_uri)
                .append_pair("response_type", "code")
                .append_pair(
                    "scope",
                    "https://www.googleapis.com/auth/drive.file openid email",
                )
                .append_pair("access_type", "offline")
                .append_pair("prompt", "consent")
                .append_pair("include_granted_scopes", "true")
                .append_pair("state", &csrf_state)
                .append_pair("code_challenge", pkce_challenge.as_str())
                .append_pair("code_challenge_method", "S256");
            u
        }
        StorageProviderKind::OneDrive => {
            let cfg = state.config.microsoft.as_ref().ok_or_else(|| {
                AppError::ProviderNotConfigured("OneDrive OAuth is not configured".to_string())
            })?;
            let mut u = Url::parse(&format!(
                "https://login.microsoftonline.com/{}/oauth2/v2.0/authorize",
                cfg.tenant
            ))
            .map_err(|e| AppError::Internal(e.to_string()))?;
            u.query_pairs_mut()
                .append_pair("client_id", &cfg.client_id)
                .append_pair("redirect_uri", &redirect_uri)
                .append_pair("response_type", "code")
                .append_pair("scope", "Files.ReadWrite offline_access User.Read")
                .append_pair("state", &csrf_state)
                .append_pair("code_challenge", pkce_challenge.as_str())
                .append_pair("code_challenge_method", "S256");
            u
        }
    };

    Ok(StorageOAuthStart {
        authorization_url: url.to_string(),
        state: csrf_state,
        pkce_verifier: pkce_verifier.secret().clone(),
    })
}

pub async fn complete_storage_connect(
    state: &AppState,
    user_id: Uuid,
    provider: StorageProviderKind,
    code: String,
    pkce_verifier: String,
) -> Result<storage_connection::Model, AppError> {
    let redirect_uri = format!(
        "{}/api/storage/{}/callback",
        state.config.public_server_url,
        provider.as_str()
    );

    let (token_url, client_id, client_secret) = match provider {
        StorageProviderKind::GoogleDrive => {
            let cfg = state.config.google.as_ref().ok_or_else(|| {
                AppError::ProviderNotConfigured("Google Drive OAuth is not configured".to_string())
            })?;
            (
                "https://oauth2.googleapis.com/token".to_string(),
                cfg.client_id.clone(),
                cfg.client_secret.clone(),
            )
        }
        StorageProviderKind::OneDrive => {
            let cfg = state.config.microsoft.as_ref().ok_or_else(|| {
                AppError::ProviderNotConfigured("OneDrive OAuth is not configured".to_string())
            })?;
            (
                format!(
                    "https://login.microsoftonline.com/{}/oauth2/v2.0/token",
                    cfg.tenant
                ),
                cfg.client_id.clone(),
                cfg.client_secret.clone(),
            )
        }
    };

    let res = state
        .http
        .post(&token_url)
        .form(&[
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("client_id", client_id.as_str()),
            ("client_secret", client_secret.as_str()),
            ("code_verifier", pkce_verifier.as_str()),
        ])
        .send()
        .await
        .map_err(|e| AppError::Upstream(format!("OAuth token request failed: {e}")))?;

    if !res.status().is_success() {
        let body = res.text().await.unwrap_or_default();
        return Err(AppError::Upstream(format!(
            "OAuth token exchange rejected: {body}"
        )));
    }

    let token: OAuthTokenResponse = res
        .json()
        .await
        .map_err(|e| AppError::Upstream(format!("Invalid token JSON: {e}")))?;

    let account_email = fetch_storage_account_email(&state.http, provider, &token.access_token)
        .await
        .unwrap_or_else(|_| format!("{}@connected", provider.as_str()));

    let encrypted_access = state
        .vault
        .encrypt(&token.access_token)
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let encrypted_refresh = token
        .refresh_token
        .as_deref()
        .map(|rt| state.vault.encrypt(rt))
        .transpose()
        .map_err(|e| AppError::Internal(e.to_string()))?;

    let now = Utc::now().fixed_offset();
    let expires_at = token
        .expires_in
        .map(|secs| (Utc::now() + Duration::seconds(secs)).fixed_offset());
    let scopes = token.scope.unwrap_or_default();

    if let Some(existing) = storage_connection::Entity::find()
        .filter(storage_connection::Column::UserId.eq(user_id))
        .filter(storage_connection::Column::Provider.eq(provider.as_str()))
        .filter(storage_connection::Column::AccountEmail.eq(&account_email))
        .one(&state.db)
        .await?
    {
        let mut active: storage_connection::ActiveModel = existing.into();
        active.encrypted_access_token = Set(encrypted_access);
        if encrypted_refresh.is_some() {
            active.encrypted_refresh_token = Set(encrypted_refresh);
        }
        active.token_expires_at = Set(expires_at);
        if !scopes.is_empty() {
            active.scopes = Set(scopes);
        }
        active.updated_at = Set(now);
        return Ok(active.update(&state.db).await?);
    }

    let created = storage_connection::ActiveModel {
        id: Set(Uuid::new_v4()),
        user_id: Set(user_id),
        provider: Set(provider.as_str().to_string()),
        account_email: Set(account_email),
        encrypted_access_token: Set(encrypted_access),
        encrypted_refresh_token: Set(encrypted_refresh),
        token_expires_at: Set(expires_at),
        scopes: Set(scopes),
        created_at: Set(now),
        updated_at: Set(now),
    };
    Ok(created.insert(&state.db).await?)
}

async fn fetch_storage_account_email(
    http: &reqwest::Client,
    provider: StorageProviderKind,
    access_token: &str,
) -> Result<String, AppError> {
    match provider {
        StorageProviderKind::GoogleDrive => {
            #[derive(Deserialize)]
            struct GoogleUserInfo {
                email: Option<String>,
            }
            let info: GoogleUserInfo = http
                .get("https://www.googleapis.com/oauth2/v3/userinfo")
                .bearer_auth(access_token)
                .send()
                .await
                .map_err(|e| AppError::Upstream(e.to_string()))?
                .json()
                .await
                .map_err(|e| AppError::Upstream(e.to_string()))?;
            info.email
                .ok_or_else(|| AppError::Upstream("Google userinfo missing email".to_string()))
        }
        StorageProviderKind::OneDrive => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct GraphMe {
                mail: Option<String>,
                user_principal_name: Option<String>,
            }
            let me: GraphMe = http
                .get("https://graph.microsoft.com/v1.0/me")
                .bearer_auth(access_token)
                .send()
                .await
                .map_err(|e| AppError::Upstream(e.to_string()))?
                .json()
                .await
                .map_err(|e| AppError::Upstream(e.to_string()))?;
            me.mail
                .or(me.user_principal_name)
                .ok_or_else(|| AppError::Upstream("Graph /me missing email".to_string()))
        }
    }
}

/// Returns a valid plaintext access token, refreshing and re-encrypting it in PostgreSQL if expiring soon.
pub async fn get_valid_access_token(
    state: &AppState,
    conn: &storage_connection::Model,
) -> Result<String, AppError> {
    let needs_refresh = conn
        .token_expires_at
        .map(|exp| exp <= (Utc::now() + Duration::seconds(60)).fixed_offset())
        .unwrap_or(false);

    if !needs_refresh {
        return state
            .vault
            .decrypt(&conn.encrypted_access_token)
            .map_err(|e| AppError::Internal(e.to_string()));
    }

    let lock = state.refresh_lock_for(conn.id).await;
    let _guard = lock.lock().await;

    // Re-read connection after acquiring lock in case a sibling request already refreshed it
    let fresh = storage_connection::Entity::find_by_id(conn.id)
        .one(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Storage connection not found".to_string()))?;

    let still_needs_refresh = fresh
        .token_expires_at
        .map(|exp| exp <= (Utc::now() + Duration::seconds(60)).fixed_offset())
        .unwrap_or(false);

    if !still_needs_refresh {
        return state
            .vault
            .decrypt(&fresh.encrypted_access_token)
            .map_err(|e| AppError::Internal(e.to_string()));
    }

    let refresh_blob = fresh.encrypted_refresh_token.as_ref().ok_or_else(|| {
        AppError::Unauthorized(
            "Cloud storage session expired and no refresh token is available. Please reconnect."
                .to_string(),
        )
    })?;
    let refresh_token = state
        .vault
        .decrypt(refresh_blob)
        .map_err(|e| AppError::Internal(e.to_string()))?;

    let provider = StorageProviderKind::parse(&fresh.provider)?;
    let (token_url, client_id, client_secret) = match provider {
        StorageProviderKind::GoogleDrive => {
            let cfg = state.config.google.as_ref().ok_or_else(|| {
                AppError::ProviderNotConfigured("Google OAuth is not configured".to_string())
            })?;
            (
                "https://oauth2.googleapis.com/token".to_string(),
                cfg.client_id.clone(),
                cfg.client_secret.clone(),
            )
        }
        StorageProviderKind::OneDrive => {
            let cfg = state.config.microsoft.as_ref().ok_or_else(|| {
                AppError::ProviderNotConfigured("Microsoft OAuth is not configured".to_string())
            })?;
            (
                format!(
                    "https://login.microsoftonline.com/{}/oauth2/v2.0/token",
                    cfg.tenant
                ),
                cfg.client_id.clone(),
                cfg.client_secret.clone(),
            )
        }
    };

    let res = state
        .http
        .post(&token_url)
        .form(&[
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh_token.as_str()),
            ("client_id", client_id.as_str()),
            ("client_secret", client_secret.as_str()),
        ])
        .send()
        .await
        .map_err(|e| AppError::Upstream(format!("Token refresh failed: {e}")))?;

    if !res.status().is_success() {
        return Err(AppError::Unauthorized(
            "Cloud storage authorization was revoked or expired. Please reconnect.".to_string(),
        ));
    }

    let refreshed: OAuthTokenResponse = res
        .json()
        .await
        .map_err(|e| AppError::Upstream(format!("Invalid refresh token JSON: {e}")))?;

    let encrypted_access = state
        .vault
        .encrypt(&refreshed.access_token)
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let new_refresh = refreshed
        .refresh_token
        .as_deref()
        .map(|rt| state.vault.encrypt(rt))
        .transpose()
        .map_err(|e| AppError::Internal(e.to_string()))?;

    let mut active: storage_connection::ActiveModel = fresh.into();
    active.encrypted_access_token = Set(encrypted_access);
    if let Some(rt) = new_refresh {
        active.encrypted_refresh_token = Set(Some(rt));
    }
    active.token_expires_at = Set(refreshed
        .expires_in
        .map(|s| (Utc::now() + Duration::seconds(s)).fixed_offset()));
    active.updated_at = Set(Utc::now().fixed_offset());
    active.update(&state.db).await?;

    Ok(refreshed.access_token)
}
