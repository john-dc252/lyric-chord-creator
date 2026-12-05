use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        // users
        manager
            .create_table(
                Table::create()
                    .table(Users::Table)
                    .if_not_exists()
                    .col(ColumnDef::new(Users::Id).uuid().not_null().primary_key())
                    .col(ColumnDef::new(Users::Email).text().not_null())
                    .col(ColumnDef::new(Users::DisplayName).text().not_null())
                    .col(ColumnDef::new(Users::AvatarUrl).text().null())
                    .col(
                        ColumnDef::new(Users::CreatedAt)
                            .timestamp_with_time_zone()
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(Users::UpdatedAt)
                            .timestamp_with_time_zone()
                            .not_null(),
                    )
                    .to_owned(),
            )
            .await?;

        // oidc_identities
        manager
            .create_table(
                Table::create()
                    .table(OidcIdentities::Table)
                    .if_not_exists()
                    .col(
                        ColumnDef::new(OidcIdentities::Id)
                            .uuid()
                            .not_null()
                            .primary_key(),
                    )
                    .col(ColumnDef::new(OidcIdentities::UserId).uuid().not_null())
                    .col(ColumnDef::new(OidcIdentities::Provider).text().not_null())
                    .col(ColumnDef::new(OidcIdentities::Subject).text().not_null())
                    .col(ColumnDef::new(OidcIdentities::Email).text().not_null())
                    .col(
                        ColumnDef::new(OidcIdentities::CreatedAt)
                            .timestamp_with_time_zone()
                            .not_null(),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_oidc_identities_user")
                            .from(OidcIdentities::Table, OidcIdentities::UserId)
                            .to(Users::Table, Users::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_oidc_identities_provider_subject")
                    .table(OidcIdentities::Table)
                    .col(OidcIdentities::Provider)
                    .col(OidcIdentities::Subject)
                    .unique()
                    .to_owned(),
            )
            .await?;

        // storage_connections
        manager
            .create_table(
                Table::create()
                    .table(StorageConnections::Table)
                    .if_not_exists()
                    .col(
                        ColumnDef::new(StorageConnections::Id)
                            .uuid()
                            .not_null()
                            .primary_key(),
                    )
                    .col(ColumnDef::new(StorageConnections::UserId).uuid().not_null())
                    .col(
                        ColumnDef::new(StorageConnections::Provider)
                            .text()
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(StorageConnections::AccountEmail)
                            .text()
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(StorageConnections::EncryptedAccessToken)
                            .binary()
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(StorageConnections::EncryptedRefreshToken)
                            .binary()
                            .null(),
                    )
                    .col(
                        ColumnDef::new(StorageConnections::TokenExpiresAt)
                            .timestamp_with_time_zone()
                            .null(),
                    )
                    .col(ColumnDef::new(StorageConnections::Scopes).text().not_null())
                    .col(
                        ColumnDef::new(StorageConnections::CreatedAt)
                            .timestamp_with_time_zone()
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(StorageConnections::UpdatedAt)
                            .timestamp_with_time_zone()
                            .not_null(),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_storage_connections_user")
                            .from(StorageConnections::Table, StorageConnections::UserId)
                            .to(Users::Table, Users::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_storage_connections_user_provider_email")
                    .table(StorageConnections::Table)
                    .col(StorageConnections::UserId)
                    .col(StorageConnections::Provider)
                    .col(StorageConnections::AccountEmail)
                    .unique()
                    .to_owned(),
            )
            .await?;

        // cloud_libraries
        manager
            .create_table(
                Table::create()
                    .table(CloudLibraries::Table)
                    .if_not_exists()
                    .col(
                        ColumnDef::new(CloudLibraries::Id)
                            .uuid()
                            .not_null()
                            .primary_key(),
                    )
                    .col(ColumnDef::new(CloudLibraries::UserId).uuid().not_null())
                    .col(
                        ColumnDef::new(CloudLibraries::StorageConnectionId)
                            .uuid()
                            .not_null(),
                    )
                    .col(ColumnDef::new(CloudLibraries::Name).text().not_null())
                    .col(
                        ColumnDef::new(CloudLibraries::RemoteFolderId)
                            .text()
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(CloudLibraries::RemoteFolderPath)
                            .text()
                            .null(),
                    )
                    .col(
                        ColumnDef::new(CloudLibraries::LastSyncedAt)
                            .timestamp_with_time_zone()
                            .null(),
                    )
                    .col(
                        ColumnDef::new(CloudLibraries::CreatedAt)
                            .timestamp_with_time_zone()
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(CloudLibraries::UpdatedAt)
                            .timestamp_with_time_zone()
                            .not_null(),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_cloud_libraries_user")
                            .from(CloudLibraries::Table, CloudLibraries::UserId)
                            .to(Users::Table, Users::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_cloud_libraries_connection")
                            .from(CloudLibraries::Table, CloudLibraries::StorageConnectionId)
                            .to(StorageConnections::Table, StorageConnections::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        // sessions
        manager
            .create_table(
                Table::create()
                    .table(Sessions::Table)
                    .if_not_exists()
                    .col(ColumnDef::new(Sessions::Id).text().not_null().primary_key())
                    .col(ColumnDef::new(Sessions::UserId).uuid().null())
                    .col(ColumnDef::new(Sessions::Payload).json_binary().not_null())
                    .col(
                        ColumnDef::new(Sessions::ExpiresAt)
                            .timestamp_with_time_zone()
                            .not_null(),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_sessions_user")
                            .from(Sessions::Table, Sessions::UserId)
                            .to(Users::Table, Users::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(Table::drop().table(Sessions::Table).if_exists().to_owned())
            .await?;
        manager
            .drop_table(
                Table::drop()
                    .table(CloudLibraries::Table)
                    .if_exists()
                    .to_owned(),
            )
            .await?;
        manager
            .drop_table(
                Table::drop()
                    .table(StorageConnections::Table)
                    .if_exists()
                    .to_owned(),
            )
            .await?;
        manager
            .drop_table(
                Table::drop()
                    .table(OidcIdentities::Table)
                    .if_exists()
                    .to_owned(),
            )
            .await?;
        manager
            .drop_table(Table::drop().table(Users::Table).if_exists().to_owned())
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum Users {
    Table,
    Id,
    Email,
    DisplayName,
    AvatarUrl,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum OidcIdentities {
    Table,
    Id,
    UserId,
    Provider,
    Subject,
    Email,
    CreatedAt,
}

#[derive(DeriveIden)]
enum StorageConnections {
    Table,
    Id,
    UserId,
    Provider,
    AccountEmail,
    EncryptedAccessToken,
    EncryptedRefreshToken,
    TokenExpiresAt,
    Scopes,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum CloudLibraries {
    Table,
    Id,
    UserId,
    StorageConnectionId,
    Name,
    RemoteFolderId,
    RemoteFolderPath,
    LastSyncedAt,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum Sessions {
    Table,
    Id,
    UserId,
    Payload,
    ExpiresAt,
}
