pub mod auth;
pub mod config;
pub mod crypto;
pub mod entities;
pub mod error;
pub mod migration;
pub mod routes;
pub mod state;
pub mod storage;

use axum::{Json, Router, http::HeaderValue, routing::get};
use tower_http::{
    cors::{AllowOrigin, CorsLayer},
    trace::TraceLayer,
};

use crate::state::AppState;

pub fn build_router(state: AppState) -> Router {
    let api_routes = Router::new()
        .route("/health", get(health))
        .merge(routes::auth::router())
        .merge(routes::public_templates::router())
        .merge(routes::storage::router())
        .merge(routes::libraries::router());

    let mut router = Router::new()
        .nest("/api", api_routes)
        .layer(TraceLayer::new_for_http());

    if let Some(origin) = &state.config.cors_allowed_origin
        && let Ok(header_val) = HeaderValue::from_str(origin)
    {
        let cors = CorsLayer::new()
            .allow_origin(AllowOrigin::exact(header_val))
            .allow_credentials(true)
            .allow_methods([
                http::Method::GET,
                http::Method::POST,
                http::Method::PUT,
                http::Method::PATCH,
                http::Method::DELETE,
                http::Method::OPTIONS,
            ])
            .allow_headers([
                http::header::CONTENT_TYPE,
                http::header::ACCEPT,
                http::header::AUTHORIZATION,
            ]);
        router = router.layer(cors);
    }

    router.with_state(state)
}

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "status": "ok" }))
}
