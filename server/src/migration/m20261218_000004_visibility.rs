use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        // Keep any historical review records intact on preview databases.
        manager
            .get_connection()
            .execute_unprepared(
                "DROP VIEW IF EXISTS public.public_review_queue;
             DROP FUNCTION IF EXISTS public.review_public_template(uuid, boolean, text);",
            )
            .await?;
        Ok(())
    }

    async fn down(&self, _: &SchemaManager) -> Result<(), DbErr> {
        // The old review routine is retired in both directions.
        Ok(())
    }
}
