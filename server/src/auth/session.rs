use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use axum_extra::extract::cookie::{Cookie, CookieJar};
use chrono::{Duration, Utc};
use sea_orm::{ActiveModelTrait, EntityTrait, Set};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    config::CookieConfig,
    crypto::{generate_random_token, hash_session_token},
    entities::{session, user},
    error::AppError,
    state::AppState,
};

const SESSION_TTL_DAYS: i64 = 30;
const PRE_AUTH_TTL_MINUTES: i64 = 15;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct SessionPayload {
    pub pending_oidc: Option<PendingOidcState>,
    pub pending_storage: Option<PendingStorageState>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PendingOidcState {
    pub provider: String,
    pub state: String,
    pub nonce: String,
    pub pkce_verifier: String,
    pub return_to: Option<String>,
    #[serde(default)]
    pub link_user_id: Option<Uuid>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PendingStorageState {
    pub provider: String,
    pub state: String,
    pub pkce_verifier: String,
    pub return_to: Option<String>,
}

#[derive(Clone, Debug)]
pub struct AuthUser {
    pub user: user::Model,
    pub session_id_hash: String,
}

pub fn build_session_cookie(cfg: &CookieConfig, raw_token: String, max_age_secs: i64) -> Cookie<'static> {
    let mut builder = Cookie::build((cfg.name.clone(), raw_token))
        .path("/")
        .http_only(true)
        .secure(cfg.secure)
        .same_site(cfg.same_site)
        .max_age(time::Duration::seconds(max_age_secs));

    if let Some(domain) = &cfg.domain {
        builder = builder.domain(domain.clone());
    }

    builder.build()
}

pub fn build_clear_session_cookie(cfg: &CookieConfig) -> Cookie<'static> {
    let mut builder = Cookie::build((cfg.name.clone(), String::new()))
        .path("/")
        .http_only(true)
        .secure(cfg.secure)
        .same_site(cfg.same_site)
        .max_age(time::Duration::seconds(0));

    if let Some(domain) = &cfg.domain {
        builder = builder.domain(domain.clone());
    }

    builder.build()
}

pub async fn load_session_record(
    state: &AppState,
    jar: &CookieJar,
) -> Result<Option<(String, session::Model, SessionPayload)>, AppError> {
    let Some(cookie) = jar.get(&state.config.cookie.name) else {
        return Ok(None);
    };

    let raw_token = cookie.value().to_string();
    if raw_token.is_empty() {
        return Ok(None);
    }

    let id_hash = hash_session_token(&raw_token);
    let Some(record) = session::Entity::find_by_id(id_hash.clone())
        .one(&state.db)
        .await?
    else {
        return Ok(None);
    };

    if record.expires_at <= Utc::now().fixed_offset() {
        let _ = session::Entity::delete_by_id(id_hash).exec(&state.db).await;
        return Ok(None);
    }

    let payload: SessionPayload =
        serde_json::from_value(record.payload.clone()).unwrap_or_default();
    Ok(Some((raw_token, record, payload)))
}

pub async fn upsert_session(
    state: &AppState,
    existing_raw_token: Option<String>,
    user_id: Option<Uuid>,
    payload: SessionPayload,
) -> Result<(String, Cookie<'static>), AppError> {
    let raw_token = existing_raw_token.unwrap_or_else(|| generate_random_token(32));
    let id_hash = hash_session_token(&raw_token);
    let ttl_secs = if user_id.is_some() {
        SESSION_TTL_DAYS * 86_400
    } else {
        PRE_AUTH_TTL_MINUTES * 60
    };
    let expires_at = (Utc::now() + Duration::seconds(ttl_secs)).fixed_offset();
    let payload_json =
        serde_json::to_value(payload).map_err(|e| AppError::Internal(e.to_string()))?;

    let existing = session::Entity::find_by_id(id_hash.clone())
        .one(&state.db)
        .await?;

    if let Some(model) = existing {
        let mut active: session::ActiveModel = model.into();
        active.user_id = Set(user_id);
        active.payload = Set(payload_json);
        active.expires_at = Set(expires_at);
        active.update(&state.db).await?;
    } else {
        let active = session::ActiveModel {
            id: Set(id_hash),
            user_id: Set(user_id),
            payload: Set(payload_json),
            expires_at: Set(expires_at),
        };
        active.insert(&state.db).await?;
    }

    let cookie = build_session_cookie(&state.config.cookie, raw_token.clone(), ttl_secs);
    Ok((raw_token, cookie))
}

pub async fn destroy_session(state: &AppState, jar: &CookieJar) -> Result<Cookie<'static>, AppError> {
    if let Some(cookie) = jar.get(&state.config.cookie.name) {
        let id_hash = hash_session_token(cookie.value());
        let _ = session::Entity::delete_by_id(id_hash).exec(&state.db).await;
    }
    Ok(build_clear_session_cookie(&state.config.cookie))
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let jar = CookieJar::from_request_parts(parts, state)
            .await
            .map_err(|_| AppError::Unauthorized("Missing cookie jar".to_string()))?;

        let Some((_, record, _)) = load_session_record(state, &jar).await? else {
            return Err(AppError::Unauthorized("Not signed in".to_string()));
        };

        let Some(user_id) = record.user_id else {
            return Err(AppError::Unauthorized("Session not authenticated".to_string()));
        };

        let Some(user_model) = user::Entity::find_by_id(user_id).one(&state.db).await? else {
            return Err(AppError::Unauthorized("User account no longer exists".to_string()));
        };

        Ok(AuthUser {
            user: user_model,
            session_id_hash: record.id,
        })
    }
}
