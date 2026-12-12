use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("Unauthorized: {0}")]
    Unauthorized(String),

    #[error("Forbidden: {0}")]
    Forbidden(String),

    #[error("Bad request: {0}")]
    BadRequest(String),

    #[error("Not found: {0}")]
    NotFound(String),

    #[error("Remote template conflict")]
    Conflict {
        message: String,
        remote_etag: Option<String>,
        remote_updated_at: Option<i64>,
        remote_content: Option<String>,
    },

    #[error("Provider not configured: {0}")]
    ProviderNotConfigured(String),

    #[error("Upstream storage error: {0}")]
    Upstream(String),

    #[error("Database error: {0}")]
    Database(#[from] sea_orm::DbErr),

    #[error("Internal error: {0}")]
    Internal(String),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ErrorBody {
    error: String,
    code: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    remote_etag: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    remote_updated_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    remote_content: Option<String>,
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        match self {
            AppError::Unauthorized(msg) => {
                tracing::warn!(code = "UNAUTHORIZED", error = %msg, "Unauthorized request");
                (
                    StatusCode::UNAUTHORIZED,
                    Json(ErrorBody {
                        error: msg,
                        code: "UNAUTHORIZED",
                        remote_etag: None,
                        remote_updated_at: None,
                        remote_content: None,
                    }),
                )
                    .into_response()
            }
            AppError::Forbidden(msg) => {
                tracing::warn!(code = "FORBIDDEN", error = %msg, "Forbidden request");
                (
                    StatusCode::FORBIDDEN,
                    Json(ErrorBody {
                        error: msg,
                        code: "FORBIDDEN",
                        remote_etag: None,
                        remote_updated_at: None,
                        remote_content: None,
                    }),
                )
                    .into_response()
            }
            AppError::BadRequest(msg) => {
                tracing::warn!(code = "BAD_REQUEST", error = %msg, "Bad request");
                (
                    StatusCode::BAD_REQUEST,
                    Json(ErrorBody {
                        error: msg,
                        code: "BAD_REQUEST",
                        remote_etag: None,
                        remote_updated_at: None,
                        remote_content: None,
                    }),
                )
                    .into_response()
            }
            AppError::NotFound(msg) => {
                tracing::debug!(code = "NOT_FOUND", error = %msg, "Resource not found");
                (
                    StatusCode::NOT_FOUND,
                    Json(ErrorBody {
                        error: msg,
                        code: "NOT_FOUND",
                        remote_etag: None,
                        remote_updated_at: None,
                        remote_content: None,
                    }),
                )
                    .into_response()
            }
            AppError::Conflict {
                message,
                remote_etag,
                remote_updated_at,
                remote_content,
            } => {
                tracing::warn!(code = "REMOTE_CONFLICT", error = %message, "Remote template conflict");
                (
                    StatusCode::PRECONDITION_FAILED,
                    Json(ErrorBody {
                        error: message,
                        code: "REMOTE_CONFLICT",
                        remote_etag,
                        remote_updated_at,
                        remote_content,
                    }),
                )
                    .into_response()
            }
            AppError::ProviderNotConfigured(msg) => {
                tracing::error!(code = "PROVIDER_NOT_CONFIGURED", error = %msg, "OAuth provider not configured");
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(ErrorBody {
                        error: msg,
                        code: "PROVIDER_NOT_CONFIGURED",
                        remote_etag: None,
                        remote_updated_at: None,
                        remote_content: None,
                    }),
                )
                    .into_response()
            }
            AppError::Upstream(msg) => {
                tracing::error!(code = "UPSTREAM_ERROR", error = %msg, "Upstream provider error");
                (
                    StatusCode::BAD_GATEWAY,
                    Json(ErrorBody {
                        error: msg,
                        code: "UPSTREAM_ERROR",
                        remote_etag: None,
                        remote_updated_at: None,
                        remote_content: None,
                    }),
                )
                    .into_response()
            }
            AppError::Database(err) => {
                tracing::error!(error = %err, "Database error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(ErrorBody {
                        error: "Internal database error".to_string(),
                        code: "DATABASE_ERROR",
                        remote_etag: None,
                        remote_updated_at: None,
                        remote_content: None,
                    }),
                )
                    .into_response()
            }
            AppError::Internal(msg) => {
                tracing::error!(error = %msg, "Internal server error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(ErrorBody {
                        error: "Internal server error".to_string(),
                        code: "INTERNAL_ERROR",
                        remote_etag: None,
                        remote_updated_at: None,
                        remote_content: None,
                    }),
                )
                    .into_response()
            }
        }
    }
}
