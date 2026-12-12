use axum::{
    Json, Router,
    extract::{Path, Query, State},
    response::{IntoResponse, Redirect},
    routing::{get, post},
};
use axum_extra::extract::cookie::CookieJar;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    auth::{
        oidc::{OidcProvider, complete_oidc_login, start_oidc_login, upsert_oidc_user},
        session::{
            AuthUser, PendingOidcState, SessionPayload, destroy_session, load_session_record,
            upsert_session,
        },
    },
    error::AppError,
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/auth/me", get(get_me))
        .route("/auth/logout", post(logout))
        .route("/auth/oidc/{provider}/login", get(oidc_login))
        .route("/auth/oidc/{provider}/callback", get(oidc_callback))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthMeResponse {
    authenticated: bool,
    user: Option<UserDto>,
    providers: ConfiguredProvidersDto,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ConfiguredProvidersDto {
    google: bool,
    microsoft: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UserDto {
    id: Uuid,
    email: String,
    display_name: String,
    avatar_url: Option<String>,
}

async fn get_me(
    State(state): State<AppState>,
    auth: Result<AuthUser, AppError>,
) -> Json<AuthMeResponse> {
    let providers = ConfiguredProvidersDto {
        google: state.config.google.is_some(),
        microsoft: state.config.microsoft.is_some(),
    };

    match auth {
        Ok(auth_user) => Json(AuthMeResponse {
            authenticated: true,
            user: Some(UserDto {
                id: auth_user.user.id,
                email: auth_user.user.email,
                display_name: auth_user.user.display_name,
                avatar_url: auth_user.user.avatar_url,
            }),
            providers,
        }),
        Err(_) => Json(AuthMeResponse {
            authenticated: false,
            user: None,
            providers,
        }),
    }
}

async fn logout(State(state): State<AppState>, jar: CookieJar) -> Result<impl IntoResponse, AppError> {
    let clear_cookie = destroy_session(&state, &jar).await?;
    Ok((jar.add(clear_cookie), Json(serde_json::json!({ "ok": true }))))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginQuery {
    return_to: Option<String>,
}

async fn oidc_login(
    State(state): State<AppState>,
    Path(provider_raw): Path<String>,
    Query(query): Query<LoginQuery>,
    jar: CookieJar,
) -> Result<impl IntoResponse, AppError> {
    let provider = OidcProvider::parse(&provider_raw)?;
    let start = match start_oidc_login(&state, provider).await {
        Ok(start) => start,
        Err(AppError::ProviderNotConfigured(_)) => {
            let target = append_hash_query(
                &build_frontend_redirect(&state.config.frontend_url, query.return_to.as_deref()),
                "authError",
                "provider_not_configured",
            );
            return Ok((jar, Redirect::temporary(&target)));
        }
        Err(err) => return Err(err),
    };

    let existing = load_session_record(&state, &jar).await?;
    let (existing_token, existing_user_id, mut payload) = match existing {
        Some((tok, rec, pay)) => (Some(tok), rec.user_id, pay),
        None => (None, None, SessionPayload::default()),
    };

    payload.pending_oidc = Some(PendingOidcState {
        provider: provider.as_str().to_string(),
        state: start.state,
        nonce: start.nonce,
        pkce_verifier: start.pkce_verifier,
        return_to: query.return_to,
    });

    let (_, cookie) = upsert_session(&state, existing_token, existing_user_id, payload).await?;
    Ok((jar.add(cookie), Redirect::temporary(&start.authorization_url)))
}

#[derive(Deserialize)]
struct OidcCallbackQuery {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

async fn oidc_callback(
    State(state): State<AppState>,
    Path(provider_raw): Path<String>,
    Query(query): Query<OidcCallbackQuery>,
    jar: CookieJar,
) -> Result<impl IntoResponse, AppError> {
    if let Some(err) = query.error {
        tracing::warn!(
            provider = %provider_raw,
            error = %err,
            description = ?query.error_description,
            "OIDC callback returned error"
        );
        let mut return_to = None;
        let mut updated_jar = jar;
        if let Ok(Some((raw_token, record, mut payload))) =
            load_session_record(&state, &updated_jar).await
            && let Some(pending) = payload.pending_oidc.take()
        {
            return_to = pending.return_to;
            if let Ok((_, cookie)) =
                upsert_session(&state, Some(raw_token), record.user_id, payload).await
            {
                updated_jar = updated_jar.add(cookie);
            }
        }

        let code = if err == "access_denied" {
            "cancelled"
        } else {
            err.as_str()
        };
        let target = append_hash_query(
            &build_frontend_redirect(&state.config.frontend_url, return_to.as_deref()),
            "authError",
            code,
        );
        return Ok((updated_jar, Redirect::temporary(&target)));
    }

    let provider = OidcProvider::parse(&provider_raw)?;
    let code = query
        .code
        .ok_or_else(|| AppError::BadRequest("Missing OIDC authorization code".to_string()))?;
    let returned_state = query
        .state
        .ok_or_else(|| AppError::BadRequest("Missing OIDC state parameter".to_string()))?;

    let (raw_token, _record, mut payload) = load_session_record(&state, &jar)
        .await?
        .ok_or_else(|| AppError::Unauthorized("Missing or expired login session".to_string()))?;

    let pending = payload
        .pending_oidc
        .take()
        .ok_or_else(|| AppError::Unauthorized("No pending OIDC login in session".to_string()))?;

    if pending.provider != provider.as_str() || pending.state != returned_state {
        return Err(AppError::Unauthorized("OIDC CSRF state mismatch".to_string()));
    }

    let verified = complete_oidc_login(
        &state,
        provider,
        code,
        pending.pkce_verifier,
        pending.nonce,
    )
    .await?;

    let user_model = upsert_oidc_user(&state, provider, verified).await?;
    let (_, cookie) = upsert_session(&state, Some(raw_token), Some(user_model.id), payload).await?;

    let target = build_frontend_redirect(&state.config.frontend_url, pending.return_to.as_deref());
    Ok((jar.add(cookie), Redirect::temporary(&target)))
}

fn build_frontend_redirect(frontend_url: &str, return_to: Option<&str>) -> String {
    let base = frontend_url.trim_end_matches('/');
    match return_to {
        Some(hash_or_path) if hash_or_path.starts_with('#') => format!("{base}/{hash_or_path}"),
        _ => format!("{base}/#/gallery"),
    }
}

fn append_hash_query(url: &str, key: &str, value: &str) -> String {
    let encoded: String = url::form_urlencoded::byte_serialize(value.as_bytes()).collect();
    let sep = if url.contains('?') { '&' } else { '?' };
    format!("{url}{sep}{key}={encoded}")
}
