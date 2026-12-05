use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "storage_connections")]
pub struct Model {
    #[sea_orm(primary_key, auto_increment = false)]
    pub id: Uuid,
    pub user_id: Uuid,
    pub provider: String,
    pub account_email: String,
    #[serde(skip_serializing)]
    pub encrypted_access_token: Vec<u8>,
    #[serde(skip_serializing)]
    pub encrypted_refresh_token: Option<Vec<u8>>,
    pub token_expires_at: Option<DateTimeWithTimeZone>,
    pub scopes: String,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {
    #[sea_orm(
        belongs_to = "super::user::Entity",
        from = "Column::UserId",
        to = "super::user::Column::Id",
        on_delete = "Cascade"
    )]
    User,
    #[sea_orm(has_many = "super::cloud_library::Entity")]
    CloudLibraries,
}

impl Related<super::user::Entity> for Entity {
    fn to() -> RelationDef {
        Relation::User.def()
    }
}

impl Related<super::cloud_library::Entity> for Entity {
    fn to() -> RelationDef {
        Relation::CloudLibraries.def()
    }
}

impl ActiveModelBehavior for ActiveModel {}
