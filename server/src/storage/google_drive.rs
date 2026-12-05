use async_trait::async_trait;
use chrono::DateTime;
use reqwest::multipart::{Form, Part};
use serde::Deserialize;

use crate::{
    error::AppError,
    storage::{
        CloudStorageProvider, PutTemplateRequest, RemoteFolder, RemoteTemplateFile,
        RemoteTemplateMeta, is_template_filename, strip_lcct_extension, to_lcct_filename,
    },
};

#[derive(Clone)]
pub struct GoogleDriveProvider {
    http: reqwest::Client,
    api_base: String,
    upload_base: String,
}

impl GoogleDriveProvider {
    pub fn new(http: reqwest::Client) -> Self {
        Self {
            http,
            api_base: "https://www.googleapis.com/drive/v3".to_string(),
            upload_base: "https://www.googleapis.com/upload/drive/v3".to_string(),
        }
    }

    pub fn with_base_urls(http: reqwest::Client, api_base: String, upload_base: String) -> Self {
        Self {
            http,
            api_base: api_base.trim_end_matches('/').to_string(),
            upload_base: upload_base.trim_end_matches('/').to_string(),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DriveFileList {
    files: Vec<DriveFile>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DriveFile {
    id: String,
    name: String,
    modified_time: Option<String>,
    version: Option<String>,
    head_revision_id: Option<String>,
    md5_checksum: Option<String>,
}

impl DriveFile {
    fn to_meta(&self) -> RemoteTemplateMeta {
        let etag = self
            .head_revision_id
            .clone()
            .or_else(|| self.version.clone())
            .or_else(|| self.md5_checksum.clone())
            .or_else(|| self.modified_time.clone())
            .unwrap_or_else(|| "0".to_string());

        let updated_at = self
            .modified_time
            .as_deref()
            .and_then(|ts| DateTime::parse_from_rfc3339(ts).ok())
            .map(|dt| dt.timestamp_millis())
            .unwrap_or(0);

        RemoteTemplateMeta {
            remote_file_id: self.id.clone(),
            name: strip_lcct_extension(&self.name),
            filename: self.name.clone(),
            etag,
            updated_at,
        }
    }
}

#[async_trait]
impl CloudStorageProvider for GoogleDriveProvider {
    async fn list_folders(
        &self,
        token: &str,
        parent_id: Option<&str>,
    ) -> Result<Vec<RemoteFolder>, AppError> {
        let parent = parent_id.unwrap_or("root");
        let query = format!(
            "'{}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
            parent.replace('\'', "\\'")
        );

        let res = self
            .http
            .get(format!("{}/files", self.api_base))
            .bearer_auth(token)
            .query(&[
                ("q", query.as_str()),
                ("fields", "files(id,name)"),
                ("orderBy", "name"),
                ("pageSize", "100"),
            ])
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("Google Drive list_folders failed: {e}")))?;

        if !res.status().is_success() {
            let status = res.status();
            let text = res.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!(
                "Google Drive list_folders returned {status}: {text}"
            )));
        }

        let list: DriveFileList = res
            .json()
            .await
            .map_err(|e| AppError::Upstream(format!("Invalid Drive folder list JSON: {e}")))?;

        Ok(list
            .files
            .into_iter()
            .map(|f| RemoteFolder {
                id: f.id,
                name: f.name,
                path: None,
            })
            .collect())
    }

    async fn list_templates(
        &self,
        token: &str,
        folder_id: &str,
    ) -> Result<Vec<RemoteTemplateMeta>, AppError> {
        let query = format!(
            "'{}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false",
            folder_id.replace('\'', "\\'")
        );

        let res = self
            .http
            .get(format!("{}/files", self.api_base))
            .bearer_auth(token)
            .query(&[
                ("q", query.as_str()),
                (
                    "fields",
                    "files(id,name,modifiedTime,version,headRevisionId,md5Checksum)",
                ),
                ("orderBy", "modifiedTime desc"),
                ("pageSize", "200"),
            ])
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("Google Drive list_templates failed: {e}")))?;

        if !res.status().is_success() {
            let status = res.status();
            let text = res.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!(
                "Google Drive list_templates returned {status}: {text}"
            )));
        }

        let list: DriveFileList = res
            .json()
            .await
            .map_err(|e| AppError::Upstream(format!("Invalid Drive file list JSON: {e}")))?;

        Ok(list
            .files
            .into_iter()
            .filter(|f| is_template_filename(&f.name))
            .map(|f| f.to_meta())
            .collect())
    }

    async fn get_template(
        &self,
        token: &str,
        file_id: &str,
    ) -> Result<RemoteTemplateFile, AppError> {
        let meta_res = self
            .http
            .get(format!("{}/files/{}", self.api_base, file_id))
            .bearer_auth(token)
            .query(&[(
                "fields",
                "id,name,modifiedTime,version,headRevisionId,md5Checksum",
            )])
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("Google Drive get metadata failed: {e}")))?;

        if meta_res.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(AppError::NotFound(format!(
                "Drive file {file_id} not found"
            )));
        }
        if !meta_res.status().is_success() {
            let status = meta_res.status();
            let text = meta_res.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!(
                "Google Drive get metadata returned {status}: {text}"
            )));
        }

        let file: DriveFile = meta_res
            .json()
            .await
            .map_err(|e| AppError::Upstream(format!("Invalid Drive metadata JSON: {e}")))?;

        let content_res = self
            .http
            .get(format!("{}/files/{}", self.api_base, file_id))
            .bearer_auth(token)
            .query(&[("alt", "media")])
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("Google Drive get content failed: {e}")))?;

        if !content_res.status().is_success() {
            let status = content_res.status();
            let text = content_res.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!(
                "Google Drive get content returned {status}: {text}"
            )));
        }

        let content = content_res
            .text()
            .await
            .map_err(|e| AppError::Upstream(format!("Failed to read Drive file text: {e}")))?;

        Ok(RemoteTemplateFile {
            meta: file.to_meta(),
            content,
        })
    }

    async fn put_template(
        &self,
        token: &str,
        req: PutTemplateRequest<'_>,
    ) -> Result<RemoteTemplateMeta, AppError> {
        let filename = to_lcct_filename(req.template_name);

        if let Some(file_id) = req.remote_file_id {
            // Precondition check against current Drive revision/version before overwriting
            if !req.force_overwrite
                && let Some(expected_etag) = req.if_match
            {
                let meta_res = self
                    .http
                    .get(format!("{}/files/{}", self.api_base, file_id))
                    .bearer_auth(token)
                    .query(&[(
                        "fields",
                        "id,name,modifiedTime,version,headRevisionId,md5Checksum",
                    )])
                    .send()
                    .await
                    .map_err(|e| AppError::Upstream(e.to_string()))?;

                if meta_res.status().is_success() {
                    let current: DriveFile = meta_res
                        .json()
                        .await
                        .map_err(|e| AppError::Upstream(e.to_string()))?;
                    let current_meta = current.to_meta();
                    if current_meta.etag != expected_etag {
                        return Err(AppError::Conflict {
                            message: format!(
                                "\"{}\" was modified remotely in Google Drive since you opened it.",
                                req.template_name
                            ),
                            remote_etag: Some(current_meta.etag),
                            remote_updated_at: Some(current_meta.updated_at),
                            remote_content: None,
                        });
                    }
                }
            }

            let metadata = serde_json::json!({
                "name": filename,
                "mimeType": "text/plain"
            });

            let form = Form::new()
                .part(
                    "metadata",
                    Part::text(metadata.to_string())
                        .mime_str("application/json")
                        .map_err(|e| AppError::Internal(e.to_string()))?,
                )
                .part(
                    "file",
                    Part::text(req.content.to_string())
                        .mime_str("text/plain; charset=utf-8")
                        .map_err(|e| AppError::Internal(e.to_string()))?,
                );

            let res = self
                .http
                .patch(format!("{}/files/{}", self.upload_base, file_id))
                .bearer_auth(token)
                .query(&[
                    ("uploadType", "multipart"),
                    (
                        "fields",
                        "id,name,modifiedTime,version,headRevisionId,md5Checksum",
                    ),
                ])
                .multipart(form)
                .send()
                .await
                .map_err(|e| AppError::Upstream(format!("Google Drive update failed: {e}")))?;

            if !res.status().is_success() {
                let status = res.status();
                let text = res.text().await.unwrap_or_default();
                return Err(AppError::Upstream(format!(
                    "Google Drive update returned {status}: {text}"
                )));
            }

            let updated: DriveFile = res
                .json()
                .await
                .map_err(|e| AppError::Upstream(e.to_string()))?;
            return Ok(updated.to_meta());
        }

        // Create new file inside folder
        let metadata = serde_json::json!({
            "name": filename,
            "parents": [req.folder_id],
            "mimeType": "text/plain"
        });

        let form = Form::new()
            .part(
                "metadata",
                Part::text(metadata.to_string())
                    .mime_str("application/json")
                    .map_err(|e| AppError::Internal(e.to_string()))?,
            )
            .part(
                "file",
                Part::text(req.content.to_string())
                    .mime_str("text/plain; charset=utf-8")
                    .map_err(|e| AppError::Internal(e.to_string()))?,
            );

        let res = self
            .http
            .post(format!("{}/files", self.upload_base))
            .bearer_auth(token)
            .query(&[
                ("uploadType", "multipart"),
                (
                    "fields",
                    "id,name,modifiedTime,version,headRevisionId,md5Checksum",
                ),
            ])
            .multipart(form)
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("Google Drive create failed: {e}")))?;

        if !res.status().is_success() {
            let status = res.status();
            let text = res.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!(
                "Google Drive create returned {status}: {text}"
            )));
        }

        let created: DriveFile = res
            .json()
            .await
            .map_err(|e| AppError::Upstream(e.to_string()))?;
        Ok(created.to_meta())
    }

    async fn delete_template(&self, token: &str, file_id: &str) -> Result<(), AppError> {
        let res = self
            .http
            .delete(format!("{}/files/{}", self.api_base, file_id))
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("Google Drive delete failed: {e}")))?;

        if res.status() == reqwest::StatusCode::NOT_FOUND || res.status().is_success() {
            return Ok(());
        }

        let status = res.status();
        let text = res.text().await.unwrap_or_default();
        Err(AppError::Upstream(format!(
            "Google Drive delete returned {status}: {text}"
        )))
    }
}
