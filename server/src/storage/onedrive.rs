use async_trait::async_trait;
use chrono::DateTime;
use serde::Deserialize;

use crate::{
    error::AppError,
    storage::{
        CloudStorageProvider, PutTemplateRequest, RemoteFolder, RemoteTemplateFile,
        RemoteTemplateMeta, is_template_filename, strip_lcct_extension, to_lcct_filename,
    },
};

#[derive(Clone)]
pub struct OneDriveProvider {
    http: reqwest::Client,
    graph_base: String,
}

impl OneDriveProvider {
    pub fn new(http: reqwest::Client) -> Self {
        Self {
            http,
            graph_base: "https://graph.microsoft.com/v1.0".to_string(),
        }
    }

    pub fn with_base_url(http: reqwest::Client, graph_base: String) -> Self {
        Self {
            http,
            graph_base: graph_base.trim_end_matches('/').to_string(),
        }
    }
}

#[derive(Deserialize)]
struct GraphChildrenResponse {
    value: Vec<GraphDriveItem>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphParentRef {
    path: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphDriveItem {
    id: String,
    name: String,
    #[serde(rename = "eTag")]
    e_tag: Option<String>,
    #[serde(rename = "cTag")]
    c_tag: Option<String>,
    last_modified_date_time: Option<String>,
    folder: Option<serde_json::Value>,
    parent_reference: Option<GraphParentRef>,
}

impl GraphDriveItem {
    fn to_meta(&self) -> RemoteTemplateMeta {
        let etag = self
            .e_tag
            .clone()
            .or_else(|| self.c_tag.clone())
            .or_else(|| self.last_modified_date_time.clone())
            .unwrap_or_else(|| "0".to_string());

        let updated_at = self
            .last_modified_date_time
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
impl CloudStorageProvider for OneDriveProvider {
    async fn list_folders(
        &self,
        token: &str,
        parent_id: Option<&str>,
    ) -> Result<Vec<RemoteFolder>, AppError> {
        let endpoint = match parent_id {
            Some(pid) if !pid.is_empty() && pid != "root" => {
                format!("{}/me/drive/items/{}/children", self.graph_base, pid)
            }
            _ => format!("{}/me/drive/root/children", self.graph_base),
        };

        let res = self
            .http
            .get(&endpoint)
            .bearer_auth(token)
            .query(&[
                ("$select", "id,name,folder,parentReference"),
                ("$top", "200"),
            ])
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("OneDrive list_folders failed: {e}")))?;

        if !res.status().is_success() {
            let status = res.status();
            let text = res.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!(
                "OneDrive list_folders returned {status}: {text}"
            )));
        }

        let list: GraphChildrenResponse = res
            .json()
            .await
            .map_err(|e| AppError::Upstream(format!("Invalid OneDrive folder list JSON: {e}")))?;

        Ok(list
            .value
            .into_iter()
            .filter(|item| item.folder.is_some())
            .map(|item| {
                let path = item.parent_reference.and_then(|p| p.path).map(|raw| {
                    let clean = raw
                        .split_once(':')
                        .map(|(_, rest)| rest)
                        .unwrap_or(&raw)
                        .trim_end_matches('/');
                    format!("{clean}/{}", item.name)
                });
                RemoteFolder {
                    id: item.id,
                    name: item.name,
                    path,
                }
            })
            .collect())
    }

    async fn list_templates(
        &self,
        token: &str,
        folder_id: &str,
    ) -> Result<Vec<RemoteTemplateMeta>, AppError> {
        let endpoint = if folder_id == "root" {
            format!("{}/me/drive/root/children", self.graph_base)
        } else {
            format!("{}/me/drive/items/{}/children", self.graph_base, folder_id)
        };

        let res = self
            .http
            .get(&endpoint)
            .bearer_auth(token)
            .query(&[
                ("$select", "id,name,eTag,cTag,lastModifiedDateTime,folder"),
                ("$top", "200"),
            ])
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("OneDrive list_templates failed: {e}")))?;

        if !res.status().is_success() {
            let status = res.status();
            let text = res.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!(
                "OneDrive list_templates returned {status}: {text}"
            )));
        }

        let list: GraphChildrenResponse = res
            .json()
            .await
            .map_err(|e| AppError::Upstream(format!("Invalid OneDrive list JSON: {e}")))?;

        Ok(list
            .value
            .into_iter()
            .filter(|item| item.folder.is_none() && is_template_filename(&item.name))
            .map(|item| item.to_meta())
            .collect())
    }

    async fn get_template(
        &self,
        token: &str,
        file_id: &str,
    ) -> Result<RemoteTemplateFile, AppError> {
        let meta_res = self
            .http
            .get(format!("{}/me/drive/items/{}", self.graph_base, file_id))
            .bearer_auth(token)
            .query(&[("$select", "id,name,eTag,cTag,lastModifiedDateTime")])
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("OneDrive get metadata failed: {e}")))?;

        if meta_res.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(AppError::NotFound(format!(
                "OneDrive file {file_id} not found"
            )));
        }
        if !meta_res.status().is_success() {
            let status = meta_res.status();
            let text = meta_res.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!(
                "OneDrive get metadata returned {status}: {text}"
            )));
        }

        let item: GraphDriveItem = meta_res
            .json()
            .await
            .map_err(|e| AppError::Upstream(e.to_string()))?;

        // OneDrive /content returns a 302 redirect to a pre-authenticated download URL
        let download_http = reqwest::Client::new();
        let content_res = download_http
            .get(format!(
                "{}/me/drive/items/{}/content",
                self.graph_base, file_id
            ))
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("OneDrive download failed: {e}")))?;

        if !content_res.status().is_success() {
            let status = content_res.status();
            let text = content_res.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!(
                "OneDrive download returned {status}: {text}"
            )));
        }

        let content = content_res
            .text()
            .await
            .map_err(|e| AppError::Upstream(e.to_string()))?;

        Ok(RemoteTemplateFile {
            meta: item.to_meta(),
            content,
        })
    }

    async fn put_template(
        &self,
        token: &str,
        req: PutTemplateRequest<'_>,
    ) -> Result<RemoteTemplateMeta, AppError> {
        let filename = to_lcct_filename(req.template_name);
        let url = if let Some(file_id) = req.remote_file_id {
            format!("{}/me/drive/items/{}/content", self.graph_base, file_id)
        } else {
            let encoded_name = url::form_urlencoded::byte_serialize(filename.as_bytes())
                .collect::<String>()
                .replace('+', "%20");
            format!(
                "{}/me/drive/items/{}:/{}:/content",
                self.graph_base, req.folder_id, encoded_name
            )
        };

        let mut builder = self
            .http
            .put(&url)
            .bearer_auth(token)
            .header(reqwest::header::CONTENT_TYPE, "text/plain; charset=utf-8");

        if !req.force_overwrite
            && let Some(etag) = req.if_match
        {
            builder = builder.header(reqwest::header::IF_MATCH, etag);
        }

        let res = builder
            .body(req.content.to_string())
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("OneDrive upload failed: {e}")))?;

        if res.status() == reqwest::StatusCode::PRECONDITION_FAILED {
            return Err(AppError::Conflict {
                message: format!(
                    "\"{}\" was modified remotely in OneDrive since you opened it.",
                    req.template_name
                ),
                remote_etag: None,
                remote_updated_at: None,
                remote_content: None,
            });
        }

        if !res.status().is_success() {
            let status = res.status();
            let text = res.text().await.unwrap_or_default();
            return Err(AppError::Upstream(format!(
                "OneDrive upload returned {status}: {text}"
            )));
        }

        let saved: GraphDriveItem = res
            .json()
            .await
            .map_err(|e| AppError::Upstream(e.to_string()))?;

        // If renamed on an existing item, update filename via PATCH
        if let Some(file_id) = req.remote_file_id
            && saved.name != filename
        {
            let rename_res = self
                .http
                .patch(format!("{}/me/drive/items/{}", self.graph_base, file_id))
                .bearer_auth(token)
                .json(&serde_json::json!({ "name": filename }))
                .send()
                .await
                .map_err(|e| AppError::Upstream(e.to_string()))?;
            if rename_res.status().is_success()
                && let Ok(renamed) = rename_res.json::<GraphDriveItem>().await
            {
                return Ok(renamed.to_meta());
            }
        }

        Ok(saved.to_meta())
    }

    async fn delete_template(&self, token: &str, file_id: &str) -> Result<(), AppError> {
        let res = self
            .http
            .delete(format!("{}/me/drive/items/{}", self.graph_base, file_id))
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| AppError::Upstream(format!("OneDrive delete failed: {e}")))?;

        if res.status() == reqwest::StatusCode::NOT_FOUND || res.status().is_success() {
            return Ok(());
        }

        let status = res.status();
        let text = res.text().await.unwrap_or_default();
        Err(AppError::Upstream(format!(
            "OneDrive delete returned {status}: {text}"
        )))
    }
}
