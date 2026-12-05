use axum::{
    Json, Router,
    extract::{Path, State},
    routing::{get, patch, post, put},
};
use chrono::Utc;
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, QueryFilter, QueryOrder, Set};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{
    auth::{
        session::AuthUser,
        storage_oauth::{StorageProviderKind, get_valid_access_token},
    },
    entities::{cloud_library, storage_connection},
    error::AppError,
    state::AppState,
    storage::{
        CloudStorageProvider, PutTemplateRequest, RemoteTemplateFile, RemoteTemplateMeta,
        google_drive::GoogleDriveProvider, onedrive::OneDriveProvider,
    },
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/libraries", get(list_libraries).post(create_library))
        .route("/libraries/{id}", patch(update_library).delete(delete_library))
        .route("/libraries/{id}/sync", post(sync_library))
        .route("/libraries/{id}/templates", put(put_template))
        .route(
            "/libraries/{id}/templates/{remote_file_id}",
            get(get_template).delete(delete_template),
        )
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CloudLibraryDto {
    id: Uuid,
    storage_connection_id: Uuid,
    provider: String,
    account_email: String,
    name: String,
    remote_folder_id: String,
    remote_folder_path: Option<String>,
    last_synced_at: Option<i64>,
    created_at: i64,
}

async fn load_owned_library(
    state: &AppState,
    user_id: Uuid,
    library_id: Uuid,
) -> Result<(cloud_library::Model, storage_connection::Model), AppError> {
    let lib = cloud_library::Entity::find_by_id(library_id)
        .one(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Cloud library not found".to_string()))?;

    if lib.user_id != user_id {
        return Err(AppError::Forbidden("Access denied".to_string()));
    }

    let conn = storage_connection::Entity::find_by_id(lib.storage_connection_id)
        .one(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Storage connection not found".to_string()))?;

    Ok((lib, conn))
}

fn make_provider(
    state: &AppState,
    provider_str: &str,
) -> Result<Box<dyn CloudStorageProvider>, AppError> {
    match StorageProviderKind::parse(provider_str)? {
        StorageProviderKind::GoogleDrive => {
            Ok(Box::new(GoogleDriveProvider::new(state.http.clone())))
        }
        StorageProviderKind::OneDrive => Ok(Box::new(OneDriveProvider::new(state.http.clone()))),
    }
}

async fn list_libraries(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<Vec<CloudLibraryDto>>, AppError> {
    let libs = cloud_library::Entity::find()
        .filter(cloud_library::Column::UserId.eq(auth.user.id))
        .order_by_asc(cloud_library::Column::CreatedAt)
        .all(&state.db)
        .await?;

    let conns = storage_connection::Entity::find()
        .filter(storage_connection::Column::UserId.eq(auth.user.id))
        .all(&state.db)
        .await?;

    let mut out = Vec::with_capacity(libs.len());
    for lib in libs {
        if let Some(conn) = conns.iter().find(|c| c.id == lib.storage_connection_id) {
            out.push(CloudLibraryDto {
                id: lib.id,
                storage_connection_id: lib.storage_connection_id,
                provider: conn.provider.clone(),
                account_email: conn.account_email.clone(),
                name: lib.name,
                remote_folder_id: lib.remote_folder_id,
                remote_folder_path: lib.remote_folder_path,
                last_synced_at: lib.last_synced_at.map(|ts| ts.timestamp_millis()),
                created_at: lib.created_at.timestamp_millis(),
            });
        }
    }

    Ok(Json(out))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateLibraryRequest {
    storage_connection_id: Uuid,
    name: String,
    remote_folder_id: String,
    remote_folder_path: Option<String>,
}

async fn create_library(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(body): Json<CreateLibraryRequest>,
) -> Result<Json<CloudLibraryDto>, AppError> {
    let trimmed_name = body.name.trim();
    if trimmed_name.is_empty() {
        return Err(AppError::BadRequest(
            "Cloud library name cannot be empty".to_string(),
        ));
    }
    if body.remote_folder_id.trim().is_empty() {
        return Err(AppError::BadRequest(
            "remoteFolderId cannot be empty".to_string(),
        ));
    }

    let conn = storage_connection::Entity::find_by_id(body.storage_connection_id)
        .one(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("Storage connection not found".to_string()))?;

    if conn.user_id != auth.user.id {
        return Err(AppError::Forbidden("Access denied".to_string()));
    }

    let now = Utc::now().fixed_offset();
    let created = cloud_library::ActiveModel {
        id: Set(Uuid::new_v4()),
        user_id: Set(auth.user.id),
        storage_connection_id: Set(conn.id),
        name: Set(trimmed_name.to_string()),
        remote_folder_id: Set(body.remote_folder_id.trim().to_string()),
        remote_folder_path: Set(body.remote_folder_path),
        last_synced_at: Set(None),
        created_at: Set(now),
        updated_at: Set(now),
    }
    .insert(&state.db)
    .await?;

    Ok(Json(CloudLibraryDto {
        id: created.id,
        storage_connection_id: created.storage_connection_id,
        provider: conn.provider,
        account_email: conn.account_email,
        name: created.name,
        remote_folder_id: created.remote_folder_id,
        remote_folder_path: created.remote_folder_path,
        last_synced_at: None,
        created_at: created.created_at.timestamp_millis(),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateLibraryRequest {
    name: String,
}

async fn update_library(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(library_id): Path<Uuid>,
    Json(body): Json<UpdateLibraryRequest>,
) -> Result<Json<CloudLibraryDto>, AppError> {
    let trimmed = body.name.trim();
    if trimmed.is_empty() {
        return Err(AppError::BadRequest(
            "Cloud library name cannot be empty".to_string(),
        ));
    }

    let (lib, conn) = load_owned_library(&state, auth.user.id, library_id).await?;
    let mut active: cloud_library::ActiveModel = lib.into();
    active.name = Set(trimmed.to_string());
    active.updated_at = Set(Utc::now().fixed_offset());
    let updated = active.update(&state.db).await?;

    Ok(Json(CloudLibraryDto {
        id: updated.id,
        storage_connection_id: updated.storage_connection_id,
        provider: conn.provider,
        account_email: conn.account_email,
        name: updated.name,
        remote_folder_id: updated.remote_folder_id,
        remote_folder_path: updated.remote_folder_path,
        last_synced_at: updated.last_synced_at.map(|ts| ts.timestamp_millis()),
        created_at: updated.created_at.timestamp_millis(),
    }))
}

async fn delete_library(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(library_id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, AppError> {
    let (lib, _) = load_owned_library(&state, auth.user.id, library_id).await?;
    cloud_library::Entity::delete_by_id(lib.id)
        .exec(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SyncLibraryRequest {
    /// Map of remoteFileId -> known ETag on client; files with unchanged ETag skip content download.
    #[serde(default)]
    known_etags: std::collections::HashMap<String, String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncLibraryResponse {
    synced_at: i64,
    remote_files: Vec<RemoteTemplateMeta>,
    changed_files: Vec<RemoteTemplateFile>,
}

async fn sync_library(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(library_id): Path<Uuid>,
    body: Option<Json<SyncLibraryRequest>>,
) -> Result<Json<SyncLibraryResponse>, AppError> {
    let (lib, conn) = load_owned_library(&state, auth.user.id, library_id).await?;
    let token = get_valid_access_token(&state, &conn).await?;
    let provider = make_provider(&state, &conn.provider)?;

    let known_etags = body.map(|b| b.0.known_etags).unwrap_or_default();
    let remote_files = provider
        .list_templates(&token, &lib.remote_folder_id)
        .await?;

    let mut changed_files = Vec::new();
    for meta in &remote_files {
        let unchanged = known_etags
            .get(&meta.remote_file_id)
            .map(|e| e == &meta.etag)
            .unwrap_or(false);
        if !unchanged {
            let full = provider.get_template(&token, &meta.remote_file_id).await?;
            changed_files.push(full);
        }
    }

    let now = Utc::now().fixed_offset();
    let mut active: cloud_library::ActiveModel = lib.into();
    active.last_synced_at = Set(Some(now));
    active.updated_at = Set(now);
    active.update(&state.db).await?;

    Ok(Json(SyncLibraryResponse {
        synced_at: now.timestamp_millis(),
        remote_files,
        changed_files,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PutTemplateBody {
    remote_file_id: Option<String>,
    name: String,
    content: String,
    if_match: Option<String>,
    #[serde(default)]
    force_overwrite: bool,
}

async fn put_template(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(library_id): Path<Uuid>,
    Json(body): Json<PutTemplateBody>,
) -> Result<Json<RemoteTemplateMeta>, AppError> {
    let (lib, conn) = load_owned_library(&state, auth.user.id, library_id).await?;
    let token = get_valid_access_token(&state, &conn).await?;
    let provider = make_provider(&state, &conn.provider)?;

    let res = provider
        .put_template(
            &token,
            PutTemplateRequest {
                folder_id: &lib.remote_folder_id,
                remote_file_id: body.remote_file_id.as_deref(),
                template_name: &body.name,
                content: &body.content,
                if_match: body.if_match.as_deref(),
                force_overwrite: body.force_overwrite,
            },
        )
        .await;

    match res {
        Ok(meta) => Ok(Json(meta)),
        Err(AppError::Conflict {
            message,
            mut remote_etag,
            mut remote_updated_at,
            mut remote_content,
        }) => {
            // Hydrate latest remote content so the conflict modal can show the remote changed state
            if let Some(file_id) = body.remote_file_id.as_deref()
                && let Ok(latest) = provider.get_template(&token, file_id).await
            {
                remote_etag = Some(latest.meta.etag);
                remote_updated_at = Some(latest.meta.updated_at);
                remote_content = Some(latest.content);
            }
            Err(AppError::Conflict {
                message,
                remote_etag,
                remote_updated_at,
                remote_content,
            })
        }
        Err(other) => Err(other),
    }
}

async fn get_template(
    State(state): State<AppState>,
    auth: AuthUser,
    Path((library_id, remote_file_id)): Path<(Uuid, String)>,
) -> Result<Json<RemoteTemplateFile>, AppError> {
    let (_lib, conn) = load_owned_library(&state, auth.user.id, library_id).await?;
    let token = get_valid_access_token(&state, &conn).await?;
    let provider = make_provider(&state, &conn.provider)?;

    let file = provider.get_template(&token, &remote_file_id).await?;
    Ok(Json(file))
}

async fn delete_template(
    State(state): State<AppState>,
    auth: AuthUser,
    Path((library_id, remote_file_id)): Path<(Uuid, String)>,
) -> Result<Json<serde_json::Value>, AppError> {
    let (_lib, conn) = load_owned_library(&state, auth.user.id, library_id).await?;
    let token = get_valid_access_token(&state, &conn).await?;
    let provider = make_provider(&state, &conn.provider)?;

    provider.delete_template(&token, &remote_file_id).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}
