use axum::{
    Router,
    body::{Body, to_bytes},
    http::Request,
};
use lcc_server::{
    auth::session::upsert_session, build_router, config::AppConfig, migration::Migrator,
    state::AppState,
};
use sea_orm::{ConnectionTrait, Database, DbBackend, Statement};
use sea_orm_migration::MigratorTrait;
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

async fn user(s: &AppState) -> String {
    let id = Uuid::new_v4();
    s.db.execute_unprepared(&format!(
        "INSERT INTO users VALUES ('{id}','{id}@example.com','Private',null,now(),now())"
    ))
    .await
    .unwrap();
    let (_, cookie) = upsert_session(s, None, Some(id), Default::default())
        .await
        .unwrap();
    format!("{}={}", cookie.name(), cookie.value())
}
async fn call(app: &Router, cookie: &str, method: &str, path: &str, body: Value) -> (u16, Value) {
    let req = Request::builder()
        .method(method)
        .uri(format!("/api/public/{path}"))
        .header("cookie", cookie)
        .header("content-type", "application/json")
        .header("origin", "http://localhost:3000")
        .body(Body::from(body.to_string()))
        .unwrap();
    let res = app.clone().oneshot(req).await.unwrap();
    let code = res.status().as_u16();
    let bytes = to_bytes(res.into_body(), 1000000).await.unwrap();
    (
        code,
        serde_json::from_slice(&bytes).unwrap_or_else(|_| json!(String::from_utf8_lossy(&bytes))),
    )
}
#[tokio::test]
#[ignore = "requires disposable PUBLIC_TEST_DATABASE_URL"]
async fn catalog() {
    let db = Database::connect(std::env::var("PUBLIC_TEST_DATABASE_URL").unwrap())
        .await
        .unwrap();
    Migrator::up(&db, None).await.unwrap();
    let retired = db
        .query_one_raw(Statement::from_string(
            DbBackend::Postgres,
            "SELECT to_regprocedure('public.review_public_template(uuid,boolean,text)') IS NULL
         AND to_regclass('public.public_review_queue') IS NULL AS retired",
        ))
        .await
        .unwrap()
        .unwrap();
    assert!(retired.try_get::<bool>("", "retired").unwrap());
    let mut cfg = AppConfig::from_env().unwrap();
    cfg.frontend_url = "http://localhost:3000/apps/".into();
    let s = AppState::new(cfg, db);
    let app = build_router(s.clone());
    let a = user(&s).await;
    let b = user(&s).await;
    let name = format!("u{}", &Uuid::new_v4().simple().to_string()[..10]);
    let claim = |cookie: &str, n: String| {
        let app = &app;
        let cookie = cookie.to_owned();
        async move { call(app, &cookie, "PUT", "contributor", json!({"username":n})).await }
    };
    let (x, y) = tokio::join!(claim(&a, name.clone()), claim(&b, name.to_uppercase()));
    assert!(matches!((x.0, y.0), (200, 409) | (409, 200)), "{x:?} {y:?}");
    let (a, b) = if x.0 == 200 { (a, b) } else { (b, a) };
    assert_eq!(claim(&b, format!("{name}_more")).await.0, 200);
    let draft = json!({"name":"Original","content":include_str!("../../client/src/lib/public-search.fixture.txt"),"description":"","allowDuplicate":true,"requestId":Uuid::new_v4()});
    assert_eq!(
        call(&app, "", "POST", "templates", draft.clone()).await.0,
        401
    );
    let (code, created) = call(&app, &a, "POST", "templates", draft.clone()).await;
    assert_eq!(code, 200, "{created}");
    assert_eq!(
        call(&app, &a, "POST", "templates", draft.clone()).await.1,
        created
    );
    let id = created["id"].as_str().unwrap();
    let path = format!("templates/{id}");
    let preview = call(&app, "", "GET", &path, Value::Null).await.1;
    assert_eq!(preview["canManage"], false, "{preview}");
    assert!(!preview.to_string().contains("example.com"));
    let contributor = preview["contributorId"].as_str().unwrap();
    for query in [
        "q=amazing&field=lyrics",
        "q=second&field=title",
        "q=100%25_&field=artist",
        &format!("q=@{name}"),
    ] {
        let (status, result) = call(
            &app,
            "",
            "GET",
            &format!("templates?{query}&contributorId={contributor}"),
            Value::Null,
        )
        .await;
        assert_eq!(status, 200, "{result}");
        assert_eq!(result["total"], 1, "{query} {result}");
        assert!(result["items"][0].get("content").is_none());
    }
    let mut version = draft.clone();
    version["parentId"] = json!(id);
    version["sourceRevision"] = json!(1);
    let child = call(&app, &b, "POST", "templates", version).await.1;
    let child_path = format!("templates/{}", child["id"].as_str().unwrap());
    let (status, page) = call(
        &app,
        "",
        "GET",
        &format!("templates?field=contributor&q={name}&pageSize=1&page=2"),
        Value::Null,
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(page["total"], 2);
    assert_eq!(page["items"][0]["id"], id);
    let exact = call(
        &app,
        "",
        "GET",
        &format!("templates?q=@{}", name.to_uppercase()),
        Value::Null,
    )
    .await
    .1;
    assert_eq!(exact["total"], 1);
    let edit = json!({"revision":1,"name":"Edited","content":"abc","description":""});
    assert_eq!(call(&app, &b, "PATCH", &path, edit.clone()).await.0, 403);
    assert_eq!(
        call(&app, &b, "DELETE", &path, json!({"revision":1}))
            .await
            .0,
        403
    );
    let mut forged = edit.clone();
    forged["ownerId"] = json!(Uuid::new_v4());
    assert_eq!(call(&app, &b, "PATCH", &path, forged).await.0, 422);
    let (first, second) = tokio::join!(
        call(&app, &a, "PATCH", &path, edit.clone()),
        call(&app, &a, "PATCH", &path, edit)
    );
    assert!(matches!((first.0, second.0), (200, 409) | (409, 200)));
    assert_eq!(
        call(
            &app,
            &b,
            "POST",
            &format!("{path}/reports"),
            json!({"reason":"review"})
        )
        .await
        .0,
        200
    );
    for hidden in [true, false] {
        let result =
            s.db.execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "UPDATE public_templates SET hidden = $1 WHERE id = $2",
                [hidden.into(), Uuid::parse_str(id).unwrap().into()],
            ))
            .await
            .unwrap();
        assert_eq!(result.rows_affected(), 1);
        assert_eq!(call(&app, "", "GET", &child_path, Value::Null).await.0, 200);
        assert_eq!(
            call(&app, "", "GET", &path, Value::Null).await.0,
            if hidden { 404 } else { 200 }
        );
        let results = call(
            &app,
            "",
            "GET",
            &format!("templates?contributorId={contributor}"),
            Value::Null,
        )
        .await
        .1;
        assert_eq!(results["total"], if hidden { 0 } else { 1 });
    }
    assert_eq!(
        call(&app, &a, "DELETE", &path, json!({"revision":2}))
            .await
            .0,
        200
    );
    let surviving = call(&app, "", "GET", &child_path, Value::Null).await.1;
    assert_eq!(surviving["source"]["name"], "Original");
    assert!(surviving["parentId"].is_null());
    assert_eq!(claim(&a, format!("{name}1")).await.0, 200);
    assert_eq!(
        claim(&a, format!("@{name}1")).await.1["changesRemaining"],
        1
    );
    assert_eq!(claim(&b, name.clone()).await.0, 409);
    let (x, y) = tokio::join!(claim(&a, format!("{name}2")), claim(&a, format!("{name}3")));
    assert!(matches!((x.0, y.0), (200, 429) | (429, 200)), "{x:?} {y:?}");
    s.db.execute_unprepared(&format!(
        "UPDATE username_changes SET changed_at=now()-interval '168 hours' WHERE previous='{name}'"
    ))
    .await
    .unwrap();
    assert_eq!(claim(&a, format!("{name}4")).await.0, 200);
}
