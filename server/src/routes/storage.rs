use axum::{
    Json, Router,
    extract::{Path, Query, State},
    response::{IntoResponse, Redirect},
    routing::{delete, get, post},
};
use axum_extra::extract::cookie::CookieJar;
use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    auth::{
        session::{
            AuthUser, PendingStorageState, load_session_record, upsert_session,
        },
        storage_oauth::{
            StorageProviderKind, complete_storage_connect, get_valid_access_token,
            start_storage_connect,
        },
    },
    entities::storage_connection,
    error::AppError,
    state::AppState,
    storage::{
        CloudStorageProvider, RemoteFolder, google_drive::GoogleDriveProvider,
        onedrive::OneDriveProvider,
    },
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/storage/connections", get(list_connections))
        .route("/storage/connections/{id}", delete(delete_connection))
        .route("/storage/connections/{id}/folders", get(list_folders))
        .route("/storage/{provider}/connect", get(connect_storage))
        .route("/storage/{provider}/callback", get(storage_callback))
        .route(
            "/storage/google_drive/{id}/picker-token",
            post(get_google_picker_token),
        )
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StorageConnectionDto {
    id: Uuid,
    provider: String,
    account_email: String,
    scopes: String,
    created_at: i64,
}

async fn list_connections(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<Vec<StorageConnectionDto>>, AppError> {
    let rows = storage_connection::Entity::find()
        .filter(storage_connection::Column::UserId.eq(auth.user.id))
        .order_by_asc(storage_connection::Column::CreatedAt)
        .all(&state.db)
        .await?;

    Ok(Json(
        rows.into_iter()
            .map(|r| StorageConnectionDto {
                id: r.id,
                provider: r.provider,
                account_email: r.account_email,
                scopes: r.scopes,
                created_at: r.created_at.timestamp_millis(),
            })
            .collect(),
    ))
}

async fn delete_connection(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, AppError> {
    let conn = storage_connection::Entity::find_by_id(id)
        .one(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Storage connection not found".to_string()))?;

    if conn.user_id != auth.user.id {
        return Err(AppError::Forbidden("Access denied".to_string()));
    }

    storage_connection::Entity::delete_by_id(id)
        .exec(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConnectQuery {
    return_to: Option<String>,
}

async fn connect_storage(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(provider_raw): Path<String>,
    Query(query): Query<ConnectQuery>,
    jar: CookieJar,
) -> Result<impl IntoResponse, AppError> {
    let provider = StorageProviderKind::parse(&provider_raw)?;
    let start = match start_storage_connect(&state, provider) {
        Ok(start) => start,
        Err(AppError::ProviderNotConfigured(_)) => {
            let base = state.config.frontend_url.trim_end_matches('/');
            let target = format!("{base}/#/gallery?storageError=provider_not_configured");
            return Ok((jar, Redirect::temporary(&target)));
        }
        Err(err) => return Err(err),
    };

    let (raw_token, _, mut payload) = load_session_record(&state, &jar)
        .await?
        .ok_or_else(|| AppError::Unauthorized("Missing active session".to_string()))?;

    payload.pending_storage = Some(PendingStorageState {
        provider: provider.as_str().to_string(),
        state: start.state,
        pkce_verifier: start.pkce_verifier,
        return_to: query.return_to,
    });

    let (_, cookie) = upsert_session(&state, Some(raw_token), Some(auth.user.id), payload).await?;
    Ok((jar.add(cookie), Redirect::temporary(&start.authorization_url)))
}

#[derive(Deserialize)]
struct StorageCallbackQuery {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

async fn storage_callback(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(provider_raw): Path<String>,
    Query(query): Query<StorageCallbackQuery>,
    jar: CookieJar,
) -> Result<impl IntoResponse, AppError> {
    if let Some(err) = query.error {
        tracing::warn!(
            provider = %provider_raw,
            error = %err,
            description = ?query.error_description,
            "Storage OAuth callback returned error"
        );
        let mut updated_jar = jar;
        if let Ok(Some((raw_token, _, mut payload))) =
            load_session_record(&state, &updated_jar).await
            && payload.pending_storage.take().is_some()
            && let Ok((_, cookie)) =
                upsert_session(&state, Some(raw_token), Some(auth.user.id), payload).await
        {
            updated_jar = updated_jar.add(cookie);
        }

        let code = if err == "access_denied" {
            "cancelled"
        } else {
            err.as_str()
        };
        let encoded: String = url::form_urlencoded::byte_serialize(code.as_bytes()).collect();
        let base = state.config.frontend_url.trim_end_matches('/');
        let target = format!("{base}/#/gallery?storageError={encoded}");
        return Ok((updated_jar, Redirect::temporary(&target)));
    }

    let provider = StorageProviderKind::parse(&provider_raw)?;
    let code = query
        .code
        .ok_or_else(|| AppError::BadRequest("Missing OAuth code".to_string()))?;
    let returned_state = query
        .state
        .ok_or_else(|| AppError::BadRequest("Missing OAuth state".to_string()))?;

    let (raw_token, _, mut payload) = load_session_record(&state, &jar)
        .await?
        .ok_or_else(|| AppError::Unauthorized("Missing active session".to_string()))?;

    let pending = payload.pending_storage.take().ok_or_else(|| {
        AppError::Unauthorized("No pending cloud storage connection in session".to_string())
    })?;

    if pending.provider != provider.as_str() || pending.state != returned_state {
        return Err(AppError::Unauthorized(
            "Cloud storage OAuth CSRF state mismatch".to_string(),
        ));
    }

    let conn = complete_storage_connect(
        &state,
        auth.user.id,
        provider,
        code,
        pending.pkce_verifier,
    )
    .await?;

    let (_, cookie) = upsert_session(&state, Some(raw_token), Some(auth.user.id), payload).await?;
    let base = state.config.frontend_url.trim_end_matches('/');
    let target = format!("{base}/#/gallery?connected={}", conn.id);
    Ok((jar.add(cookie), Redirect::temporary(&target)))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GooglePickerTokenResponse {
    access_token: String,
    client_id: String,
    api_key: String,
    app_id: String,
}

async fn get_google_picker_token(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(connection_id): Path<Uuid>,
) -> Result<Json<GooglePickerTokenResponse>, AppError> {
    let conn = storage_connection::Entity::find_by_id(connection_id)
        .one(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Storage connection not found".to_string()))?;

    if conn.user_id != auth.user.id {
        return Err(AppError::Forbidden("Access denied".to_string()));
    }
    if conn.provider != "google_drive" {
        return Err(AppError::BadRequest(
            "Connection is not a Google Drive account".to_string(),
        ));
    }

    let google_cfg = state.config.google.as_ref().ok_or_else(|| {
        AppError::ProviderNotConfigured("Google Picker configuration missing".to_string())
    })?;

    let access_token = get_valid_access_token(&state, &conn).await?;

    Ok(Json(GooglePickerTokenResponse {
        access_token,
        client_id: google_cfg.client_id.clone(),
        api_key: google_cfg.picker_api_key.clone(),
        app_id: google_cfg.picker_app_id.clone(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ListFoldersQuery {
    parent_id: Option<String>,
}

async fn list_folders(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(connection_id): Path<Uuid>,
    Query(query): Query<ListFoldersQuery>,
) -> Result<Json<Vec<RemoteFolder>>, AppError> {
    let conn = storage_connection::Entity::find_by_id(connection_id)
        .one(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Storage connection not found".to_string()))?;

    if conn.user_id != auth.user.id {
        return Err(AppError::Forbidden("Access denied".to_string()));
    }

    let token = get_valid_access_token(&state, &conn).await?;
    let provider = StorageProviderKind::parse(&conn.provider)?;

    let folders = match provider {
        StorageProviderKind::GoogleDrive => {
            GoogleDriveProvider::new(state.http.clone())
                .list_folders(&token, query.parent_id.as_deref())
                .await?
        }
        StorageProviderKind::OneDrive => {
            OneDriveProvider::new(state.http.clone())
                .list_folders(&token, query.parent_id.as_deref())
                .await?
        }
    };

    Ok(Json(folders))
}
