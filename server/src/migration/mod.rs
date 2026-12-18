mod m20261218_000002_public;
mod m20261218_000003_moderation;
mod m20261218_000004_visibility;
use sea_orm_migration::prelude::*;

pub mod m20261205_000001_initial_schema;

pub struct Migrator;

#[async_trait::async_trait]
impl MigratorTrait for Migrator {
    fn migrations() -> Vec<Box<dyn MigrationTrait>> {
        vec![
            Box::new(m20261205_000001_initial_schema::Migration),
            Box::new(m20261218_000002_public::Migration),
            Box::new(m20261218_000003_moderation::Migration),
            Box::new(m20261218_000004_visibility::Migration),
        ]
    }
}
