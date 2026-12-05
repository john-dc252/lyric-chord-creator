use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "users")]
pub struct Model {
    #[sea_orm(primary_key, auto_increment = false)]
    pub id: Uuid,
    pub email: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {
    #[sea_orm(has_many = "super::oidc_identity::Entity")]
    OidcIdentities,
    #[sea_orm(has_many = "super::storage_connection::Entity")]
    StorageConnections,
    #[sea_orm(has_many = "super::cloud_library::Entity")]
    CloudLibraries,
    #[sea_orm(has_many = "super::session::Entity")]
    Sessions,
}

impl Related<super::oidc_identity::Entity> for Entity {
    fn to() -> RelationDef {
        Relation::OidcIdentities.def()
    }
}

impl Related<super::storage_connection::Entity> for Entity {
    fn to() -> RelationDef {
        Relation::StorageConnections.def()
    }
}

impl Related<super::cloud_library::Entity> for Entity {
    fn to() -> RelationDef {
        Relation::CloudLibraries.def()
    }
}

impl Related<super::session::Entity> for Entity {
    fn to() -> RelationDef {
        Relation::Sessions.def()
    }
}

impl ActiveModelBehavior for ActiveModel {}
