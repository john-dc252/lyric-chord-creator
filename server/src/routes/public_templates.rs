mod contributors;
mod search;
pub use search::backfill;

use crate::{
    auth::session::{AuthUser, load_session_record},
    error::AppError,
    state::AppState,
};
use axum::{
    Json, Router,
    extract::{ConnectInfo, Path, Query, Request, State},
    http::{Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
};
use axum_extra::extract::cookie::CookieJar;
use sea_orm::{
    ConnectionTrait, DatabaseTransaction, DbBackend, DbErr, Statement, TransactionTrait, Value,
};
use serde::Deserialize;
use serde_json::{Value as Data, json};
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{LazyLock, Mutex},
    time::Instant,
};
use uuid::Uuid;

type Reply = Result<Json<Data>, Problem>;
struct Problem(Response);
impl IntoResponse for Problem {
    fn into_response(self) -> Response {
        self.0
    }
}
impl From<AppError> for Problem {
    fn from(e: AppError) -> Self {
        Self(e.into_response())
    }
}
impl From<DbErr> for Problem {
    fn from(e: DbErr) -> Self {
        AppError::Database(e).into()
    }
}
fn problem(status: StatusCode, msg: &str) -> Problem {
    Problem((status, Json(json!({"error":msg}))).into_response())
}
fn bad(msg: &str) -> Problem {
    problem(StatusCode::BAD_REQUEST, msg)
}
fn missing() -> Problem {
    problem(
        StatusCode::NOT_FOUND,
        "This template is no longer available.",
    )
}
fn conflict(msg: &str) -> Problem {
    problem(StatusCode::CONFLICT, msg)
}
fn sql(s: &str, args: Vec<Value>) -> Statement {
    Statement::from_sql_and_values(DbBackend::Postgres, s, args)
}
async fn data(db: &impl ConnectionTrait, stmt: Statement) -> Reply {
    let row = db.query_one_raw(stmt).await?.ok_or_else(missing)?;
    Ok(Json(row.try_get("", "result")?))
}

pub fn router() -> Router<AppState> {
    use axum::routing::get;
    Router::new()
        .route(
            "/public/contributor",
            get(contributors::get).put(contributors::claim),
        )
        .route("/public/templates", get(search::list).post(create))
        .route(
            "/public/templates/{id}",
            get(detail).patch(update).delete(remove),
        )
        .route(
            "/public/templates/{id}/reports",
            axum::routing::post(report),
        )
        .layer(middleware::from_fn(guard))
}
type Counters = HashMap<(std::net::IpAddr, bool), (Instant, u32)>;
static REQUESTS: LazyLock<Mutex<Counters>> = LazyLock::new(Default::default);
async fn guard(req: Request, next: Next) -> Response {
    if std::env::var("PUBLIC_LIBRARY_ENABLED").as_deref() == Ok("false") {
        return missing().into_response();
    }
    let write = req.method() != Method::GET;
    if let Some(peer) = req.extensions().get::<ConnectInfo<SocketAddr>>() {
        let mut map = REQUESTS.lock().unwrap();
        map.retain(|_, (start, _)| start.elapsed().as_secs() < 60);
        let (_, count) = map
            .entry((peer.ip(), write))
            .or_insert_with(|| (Instant::now(), 0));
        *count += 1;
        if *count > if write { 60 } else { 300 } {
            return problem(
                StatusCode::TOO_MANY_REQUESTS,
                "Please wait a minute and retry.",
            )
            .into_response();
        }
    }
    let mut res = next.run(req).await;
    res.headers_mut()
        .insert("cache-control", "private, no-store".parse().unwrap());
    res
}

struct Writer(Uuid);
impl axum::extract::FromRequestParts<AppState> for Writer {
    type Rejection = AppError;
    async fn from_request_parts(
        parts: &mut axum::http::request::Parts,
        state: &AppState,
    ) -> Result<Self, AppError> {
        let auth = AuthUser::from_request_parts(parts, state).await?;
        let origin = parts.headers.get("origin").and_then(|v| v.to_str().ok());
        let cfg = &state.config;
        if origin.is_none()
            || !(origin
                == url::Url::parse(&cfg.frontend_url)
                    .ok()
                    .map(|u| u.origin().ascii_serialization())
                    .as_deref()
                || origin == cfg.cors_allowed_origin.as_deref())
        {
            return Err(AppError::Forbidden("Invalid request origin".into()));
        }
        Ok(Self(auth.user.id))
    }
}
async fn viewer(state: &AppState, jar: &CookieJar) -> Result<Option<Uuid>, Problem> {
    Ok(load_session_record(state, jar)
        .await?
        .and_then(|(_, s, _)| s.user_id))
}

async fn detail(State(s): State<AppState>, jar: CookieJar, Path(id): Path<Uuid>) -> Reply {
    let user = viewer(&s, &jar).await?;
    let query = "SELECT jsonb_build_object(
        'id', t.id, 'name', name, 'description', description, 'content', content,
        'revision', revision, 'songs', songs, 'username', c.username, 'contributorId', c.id,
        'canManage', coalesce(owner_id=$2,false), 'source', source,
        'parentId', (SELECT id FROM public_templates WHERE id=t.parent_template_id AND NOT hidden)
    ) result FROM public_templates t JOIN contributors c ON c.user_id=t.owner_id
    WHERE t.id=$1 AND NOT hidden";
    data(&s.db, sql(query, vec![id.into(), user.into()])).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Draft {
    name: String,
    description: String,
    content: String,
    revision: Option<i32>,
    request_id: Option<Uuid>,
    parent_id: Option<Uuid>,
    source_revision: Option<i32>,
    #[serde(default)]
    allow_duplicate: bool,
}
impl Draft {
    fn fields(&self) -> Result<Vec<Value>, Problem> {
        if self.name.trim().is_empty()
            || self.name.len() > 200
            || self.description.len() > 2000
            || self.content.trim().is_empty()
            || self.content.len() > 256 * 1024
            || self.content.lines().count() > 5000
            || self.content.lines().any(|l| l.len() > 4096)
            || [&self.name, &self.description, &self.content]
                .iter()
                .any(|v| v.contains('\0'))
        {
            return Err(bad(
                "Check the name (200 bytes), description (2 KB) and content (256 KB, 5000 lines, 4096 bytes per line).",
            ));
        }
        let (songs, index) = search::extract(&self.name, &self.content)?;
        Ok(vec![
            self.name.trim().into(),
            self.description.trim().into(),
            self.content.clone().into(),
            songs.into(),
            index.into(),
        ])
    }
}
async fn create(State(s): State<AppState>, Writer(user): Writer, Json(body): Json<Draft>) -> Reply {
    let mut args = body.fields()?;
    let key = body.request_id.ok_or_else(|| bad("Missing request ID"))?;
    if body.revision.is_some() || body.parent_id.is_some() != body.source_revision.is_some() {
        return Err(bad("Invalid source or revision"));
    }
    let tx = s.db.begin().await?;
    if tx
        .query_one_raw(sql(
            "SELECT id FROM contributors WHERE user_id=$1 FOR UPDATE",
            vec![user.into()],
        ))
        .await?
        .is_none()
    {
        return Err(bad("Choose a username before publishing."));
    }
    if let Some(row) = tx
        .query_one_raw(sql(
            "SELECT id FROM public_templates WHERE owner_id=$1 AND request_id=$2",
            vec![user.into(), key.into()],
        ))
        .await?
    {
        return Ok(Json(json!({"id":row.try_get::<Uuid>("","id")?})));
    }
    let source = if let Some(parent) = body.parent_id {
        let query = "SELECT jsonb_build_object(
            'name',t.name, 'revision',revision, 'contributorId',c.id, 'username',username
        ) AS source FROM public_templates t JOIN contributors c ON c.user_id=t.owner_id
        WHERE t.id=$1 AND NOT hidden AND revision=$2 FOR SHARE OF t";
        let row=tx.query_one_raw(sql(query,vec![parent.into(),body.source_revision.into()])).await?
          .ok_or_else(||conflict("The source changed or is unavailable. Save privately or start again from the latest version."))?;
        Some(row.try_get::<Data>("", "source")?)
    } else {
        None
    };
    if !body.allow_duplicate
        && tx
            .query_one_raw(sql(
                "SELECT id FROM public_templates WHERE NOT hidden AND content=$1 LIMIT 1",
                vec![body.content.into()],
            ))
            .await?
            .is_some()
    {
        return Err(problem(
            StatusCode::PRECONDITION_FAILED,
            "Identical content is already published. Publish another copy?",
        ));
    }
    let id = Uuid::new_v4();
    args.extend([
        id.into(),
        user.into(),
        key.into(),
        body.parent_id.into(),
        source.into(),
    ]);
    let insert = "INSERT INTO public_templates(
        name,description,content,songs,search,id,owner_id,request_id,parent_template_id,source
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";
    tx.execute_raw(sql(insert, args)).await?;
    tx.commit().await?;
    Ok(Json(json!({"id":id})))
}
async fn owned(
    tx: &DatabaseTransaction,
    id: Uuid,
    user: Uuid,
    revision: i32,
) -> Result<(), Problem> {
    let row = tx
        .query_one_raw(sql(
            "SELECT owner_id,revision FROM public_templates WHERE id=$1 AND NOT hidden FOR UPDATE",
            vec![id.into()],
        ))
        .await?
        .ok_or_else(missing)?;
    if row.try_get::<Uuid>("", "owner_id")? != user {
        return Err(problem(
            StatusCode::FORBIDDEN,
            "Only the publisher can change this template.",
        ));
    }
    if row.try_get::<i32>("", "revision")? != revision {
        return Err(conflict(
            "Publication changed. Save your draft privately or reload the latest revision.",
        ));
    }
    Ok(())
}
async fn update(
    State(s): State<AppState>,
    Writer(user): Writer,
    Path(id): Path<Uuid>,
    Json(body): Json<Draft>,
) -> Reply {
    if body.parent_id.is_some() || body.source_revision.is_some() || body.request_id.is_some() {
        return Err(bad("Cannot change the source"));
    }
    let rev = body.revision.ok_or_else(|| bad("Missing revision"))?;
    let tx = s.db.begin().await?;
    owned(&tx, id, user, rev).await?;
    let mut args = body.fields()?;
    args.extend([id.into(), user.into(), rev.into()]);
    let update = "UPDATE public_templates SET name=$1,description=$2,content=$3,
        songs=$4,search=$5,revision=revision+1,updated_at=now()
        WHERE id=$6 AND owner_id=$7 AND revision=$8";
    tx.execute_raw(sql(update, args)).await?;
    tx.commit().await?;
    Ok(Json(json!({"id":id})))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Revision {
    revision: i32,
}
async fn remove(
    State(s): State<AppState>,
    Writer(user): Writer,
    Path(id): Path<Uuid>,
    Json(r): Json<Revision>,
) -> Reply {
    let tx = s.db.begin().await?;
    owned(&tx, id, user, r.revision).await?;
    tx.execute_raw(sql(
        "DELETE FROM public_templates WHERE id=$1 AND owner_id=$2 AND revision=$3",
        vec![id.into(), user.into(), r.revision.into()],
    ))
    .await?;
    tx.commit().await?;
    Ok(Json(json!({})))
}
#[derive(Deserialize)]
struct Report {
    reason: String,
    details: Option<String>,
}
async fn report(
    State(s): State<AppState>,
    Writer(user): Writer,
    Path(id): Path<Uuid>,
    Json(r): Json<Report>,
) -> Reply {
    if r.reason.trim().is_empty()
        || r.reason.len() > 200
        || r.details.as_ref().is_some_and(|d| d.len() > 2000)
    {
        return Err(bad(
            "Provide a short reason (200 bytes maximum) and up to 2 KB of details.",
        ));
    }
    let query = "INSERT INTO public_reports(id,template_id,reporter_id,reason,details)
        SELECT $1,id,$2,$3,$4 FROM public_templates WHERE id=$5 AND NOT hidden
        ON CONFLICT(template_id,reporter_id) WHERE status='open'
        DO UPDATE SET reason=excluded.reason,details=excluded.details,updated_at=now()
        RETURNING '{}'::jsonb result";
    data(
        &s.db,
        sql(
            query,
            vec![
                Uuid::new_v4().into(),
                user.into(),
                r.reason.into(),
                r.details.into(),
                id.into(),
            ],
        ),
    )
    .await
}
