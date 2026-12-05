use std::{collections::HashMap, sync::Arc};
use tokio::sync::Mutex;
use uuid::Uuid;

use crate::{config::AppConfig, crypto::TokenVault};

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<AppConfig>,
    pub db: sea_orm::DatabaseConnection,
    pub vault: TokenVault,
    pub http: reqwest::Client,
    pub refresh_locks: Arc<Mutex<HashMap<Uuid, Arc<Mutex<()>>>>>,
}

impl AppState {
    pub fn new(config: AppConfig, db: sea_orm::DatabaseConnection) -> Self {
        let vault = TokenVault::new(&config.token_encryption_key);
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("Failed to initialize HTTP client");

        Self {
            config: Arc::new(config),
            db,
            vault,
            http,
            refresh_locks: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn refresh_lock_for(&self, connection_id: Uuid) -> Arc<Mutex<()>> {
        let mut guard = self.refresh_locks.lock().await;
        guard
            .entry(connection_id)
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }
}
