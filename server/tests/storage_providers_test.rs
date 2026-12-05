use lcc_server::{
    error::AppError,
    storage::{
        CloudStorageProvider, PutTemplateRequest, google_drive::GoogleDriveProvider,
        onedrive::OneDriveProvider,
    },
};
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{header, method, path, query_param},
};

#[tokio::test]
async fn google_drive_lists_templates_and_detects_etag_conflict() {
    let mock_server = MockServer::start().await;

    // List templates inside picked folder
    Mock::given(method("GET"))
        .and(path("/files"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "files": [
                {
                    "id": "file-1",
                    "name": "Amazing Grace.lcct.txt",
                    "modifiedTime": "2026-12-05T10:00:00Z",
                    "headRevisionId": "rev-1"
                },
                {
                    "id": "file-2",
                    "name": "notes.pdf",
                    "modifiedTime": "2026-12-05T10:00:00Z",
                    "headRevisionId": "rev-9"
                }
            ]
        })))
        .mount(&mock_server)
        .await;

    let provider = GoogleDriveProvider::with_base_urls(
        reqwest::Client::new(),
        mock_server.uri(),
        mock_server.uri(),
    );

    let templates = provider
        .list_templates("tok-123", "folder-abc")
        .await
        .expect("list_templates should succeed");
    assert_eq!(templates.len(), 1);
    assert_eq!(templates[0].name, "Amazing Grace");
    assert_eq!(templates[0].etag, "rev-1");

    // Simulate remote edit changing headRevisionId to rev-2
    Mock::given(method("GET"))
        .and(path("/files/file-1"))
        .and(query_param(
            "fields",
            "id,name,modifiedTime,version,headRevisionId,md5Checksum",
        ))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "id": "file-1",
            "name": "Amazing Grace.lcct.txt",
            "modifiedTime": "2026-12-05T11:00:00Z",
            "headRevisionId": "rev-2"
        })))
        .mount(&mock_server)
        .await;

    let conflict_err = provider
        .put_template(
            "tok-123",
            PutTemplateRequest {
                folder_id: "folder-abc",
                remote_file_id: Some("file-1"),
                template_name: "Amazing Grace",
                content: "@title: Amazing Grace\nLocal edit",
                if_match: Some("rev-1"),
                force_overwrite: false,
            },
        )
        .await
        .expect_err("stale ETag must return conflict");

    assert!(matches!(conflict_err, AppError::Conflict { .. }));

    // Force overwrite bypasses conflict check
    Mock::given(method("PATCH"))
        .and(path("/files/file-1"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "id": "file-1",
            "name": "Amazing Grace.lcct.txt",
            "modifiedTime": "2026-12-05T11:05:00Z",
            "headRevisionId": "rev-3"
        })))
        .mount(&mock_server)
        .await;

    let forced = provider
        .put_template(
            "tok-123",
            PutTemplateRequest {
                folder_id: "folder-abc",
                remote_file_id: Some("file-1"),
                template_name: "Amazing Grace",
                content: "@title: Amazing Grace\nForced local edit",
                if_match: Some("rev-1"),
                force_overwrite: true,
            },
        )
        .await
        .expect("force_overwrite should succeed");
    assert_eq!(forced.etag, "rev-3");
}

#[tokio::test]
async fn onedrive_handles_412_conflict_and_force_overwrite() {
    let mock_server = MockServer::start().await;

    Mock::given(method("PUT"))
        .and(path("/me/drive/items/od-1/content"))
        .and(header("if-match", "\"etag-old\""))
        .respond_with(ResponseTemplate::new(412))
        .mount(&mock_server)
        .await;

    let provider = OneDriveProvider::with_base_url(reqwest::Client::new(), mock_server.uri());

    let err = provider
        .put_template(
            "ms-tok",
            PutTemplateRequest {
                folder_id: "od-folder",
                remote_file_id: Some("od-1"),
                template_name: "How Great",
                content: "@title: How Great\nLocal edit",
                if_match: Some("\"etag-old\""),
                force_overwrite: false,
            },
        )
        .await
        .expect_err("412 must map to AppError::Conflict");

    assert!(matches!(err, AppError::Conflict { .. }));

    // Force overwrite sends no If-Match header and succeeds
    Mock::given(method("PUT"))
        .and(path("/me/drive/items/od-1/content"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "id": "od-1",
            "name": "How Great.lcct.txt",
            "eTag": "\"etag-new\"",
            "lastModifiedDateTime": "2026-12-05T11:10:00Z"
        })))
        .mount(&mock_server)
        .await;

    let saved = provider
        .put_template(
            "ms-tok",
            PutTemplateRequest {
                folder_id: "od-folder",
                remote_file_id: Some("od-1"),
                template_name: "How Great",
                content: "@title: How Great\nForced local edit",
                if_match: Some("\"etag-old\""),
                force_overwrite: true,
            },
        )
        .await
        .expect("force overwrite should succeed");

    assert_eq!(saved.etag, "\"etag-new\"");
}
