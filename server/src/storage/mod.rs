pub mod google_drive;
pub mod onedrive;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::error::AppError;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFolder {
    pub id: String,
    pub name: String,
    pub path: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteTemplateMeta {
    pub remote_file_id: String,
    pub name: String,
    pub filename: String,
    pub etag: String,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteTemplateFile {
    pub meta: RemoteTemplateMeta,
    pub content: String,
}

#[derive(Clone, Debug)]
pub struct PutTemplateRequest<'a> {
    pub folder_id: &'a str,
    pub remote_file_id: Option<&'a str>,
    pub template_name: &'a str,
    pub content: &'a str,
    pub if_match: Option<&'a str>,
    pub force_overwrite: bool,
}

#[async_trait]
pub trait CloudStorageProvider: Send + Sync {
    async fn list_folders(
        &self,
        token: &str,
        parent_id: Option<&str>,
    ) -> Result<Vec<RemoteFolder>, AppError>;

    async fn list_templates(
        &self,
        token: &str,
        folder_id: &str,
    ) -> Result<Vec<RemoteTemplateMeta>, AppError>;

    async fn get_template(
        &self,
        token: &str,
        file_id: &str,
    ) -> Result<RemoteTemplateFile, AppError>;

    async fn put_template(
        &self,
        token: &str,
        req: PutTemplateRequest<'_>,
    ) -> Result<RemoteTemplateMeta, AppError>;

    async fn delete_template(&self, token: &str, file_id: &str) -> Result<(), AppError>;
}

pub fn to_lcct_filename(template_name: &str) -> String {
    let trimmed = template_name.trim();
    if trimmed.to_ascii_lowercase().ends_with(".lcct.txt") {
        return trimmed.to_string();
    }
    let safe: String = trimmed
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            _ => c,
        })
        .collect();
    let cleaned = safe.trim();
    let stem = if cleaned.is_empty() {
        "untitled-template"
    } else {
        cleaned
    };
    format!("{stem}.lcct.txt")
}

pub fn strip_lcct_extension(filename: &str) -> String {
    let lower = filename.to_ascii_lowercase();
    if lower.ends_with(".lcct.txt") {
        filename[..filename.len() - ".lcct.txt".len()].to_string()
    } else if lower.ends_with(".scgt") {
        filename[..filename.len() - ".scgt".len()].to_string()
    } else if lower.ends_with(".txt") {
        filename[..filename.len() - ".txt".len()].to_string()
    } else {
        filename.to_string()
    }
}

pub fn is_template_filename(filename: &str) -> bool {
    let lower = filename.to_ascii_lowercase();
    lower.ends_with(".lcct.txt") || lower.ends_with(".scgt") || lower.ends_with(".txt")
}
