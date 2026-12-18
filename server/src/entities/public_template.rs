use sea_orm::entity::prelude::*;
use serde::Serialize;

#[derive(Clone, Debug, Serialize, PartialEq, Eq, DeriveEntityModel)]
#[sea_orm(table_name = "public_templates")]
pub struct Model {
    #[sea_orm(primary_key, auto_increment = false)]
    pub id: Uuid,
    #[serde(skip)]
    pub owner_id: Uuid,
    #[serde(skip)]
    pub request_id: Uuid,
    pub name: String,
    pub description: String,
    pub content: String,
    pub revision: i32,
    pub songs: Json,
    #[serde(skip)]
    pub search: Json,
    pub parent_template_id: Option<Uuid>,
    pub source: Option<Json>,
    pub hidden: bool,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}
#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}
impl ActiveModelBehavior for ActiveModel {}
