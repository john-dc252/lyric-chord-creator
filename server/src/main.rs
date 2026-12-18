use lcc_server::{build_router, config::AppConfig, migration::Migrator, state::AppState};
use sea_orm::Database;
use sea_orm_migration::MigratorTrait;
use std::net::SocketAddr;
use tracing_subscriber::{EnvFilter, layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let _ = dotenvy::dotenv();

    tracing_subscriber::registry()
        .with(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "lcc_server=debug,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = AppConfig::from_env().map_err(|e| format!("Configuration error: {e}"))?;
    let addr: SocketAddr = format!("{}:{}", config.host, config.port).parse()?;

    tracing::info!("Connecting to PostgreSQL...");
    let db = Database::connect(&config.database_url).await?;

    tracing::info!("Running SeaORM migrations...");
    Migrator::up(&db, None).await?;
    if std::env::args().nth(1).as_deref() == Some("reindex-public") {
        lcc_server::routes::public_templates::backfill(&db).await?;
        return Ok(());
    }

    let state = AppState::new(config, db);
    let app = build_router(state);

    tracing::info!("Lyric-Chord Creator server listening on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await?;
    Ok(())
}
