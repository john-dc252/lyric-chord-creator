use super::*;

pub(super) fn extract(name: &str, content: &str) -> Result<(Data, Data), Problem> {
    let mut songs = Vec::new();
    let mut title = None;
    let mut artist = None;
    let mut first_artist = None;
    let mut lyrics = String::new();
    for line in content.lines().map(str::trim) {
        if let Some(t) = line.strip_prefix("@title:") {
            if let Some(prev) = title.take() {
                songs.push(json!({"title":prev,"artist":artist.take()}));
            }
            title = Some(if t.trim().is_empty() {
                "Untitled Song"
            } else {
                t.trim()
            });
            lyrics.push('\n');
        } else if let Some(a) = line.strip_prefix("@artist:") {
            artist = Some(a.trim()).filter(|v| !v.is_empty());
            if first_artist.is_none() {
                first_artist = artist
            }
        } else if !line.starts_with(['@', '[']) {
            let mut chord = false;
            for ch in line.chars() {
                match ch {
                    '{' if !chord => chord = true,
                    '}' if chord => chord = false,
                    '{' | '}' => return Err(bad("Check the chord braces in the template.")),
                    _ if !chord => lyrics.push(ch),
                    _ => {}
                }
            }
            if chord {
                return Err(bad("Unclosed chord in template."));
            }
            lyrics.push(' ');
        }
    }
    if let Some(last) = title {
        songs.push(json!({"title":last,"artist":artist}))
    }
    let titles = if songs.is_empty() {
        "untitled song".to_owned()
    } else {
        songs
            .iter()
            .filter_map(|s| s["title"].as_str())
            .collect::<Vec<_>>()
            .join("\n")
            .to_lowercase()
    };
    let artists = first_artist
        .into_iter()
        .chain(songs.iter().filter_map(|s| s["artist"].as_str()))
        .collect::<Vec<_>>()
        .join("\n")
        .to_lowercase();
    let words = lyrics
        .lines()
        .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect::<Vec<_>>()
        .join("\n");
    Ok((
        json!(songs),
        json!({"name":name.trim().to_lowercase(),"title":titles,"artist":artists,"lyrics":words.to_lowercase(),"raw":content.to_lowercase()}),
    ))
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
pub(super) struct Filter {
    q: String,
    field: String,
    page: u32,
    page_size: Option<u32>,
    contributor_id: Option<Uuid>,
}
pub(super) async fn list(
    State(s): State<AppState>,
    jar: CookieJar,
    Query(f): Query<Filter>,
) -> Reply {
    let user = viewer(&s, &jar).await?;
    let size = f.page_size.unwrap_or(10).clamp(1, 50) as i64;
    let page = f.page.max(1) as i64;
    let q = f.q.trim().to_lowercase();
    if q.len() > 512 || q.contains(['\n', '\0']) {
        return Err(bad("Invalid search query."));
    }
    let field = if f.field.is_empty() { "all" } else { &f.field };
    if !matches!(
        field,
        "all" | "name" | "title" | "artist" | "lyrics" | "contributor"
    ) {
        return Err(bad("Unknown field."));
    }
    data(
        &s.db,
        sql(
            include_str!("catalog.sql"),
            vec![
                f.contributor_id.into(),
                q.into(),
                field.into(),
                size.into(),
                ((page - 1) * size).into(),
                page.into(),
                user.into(),
            ],
        ),
    )
    .await
}

pub async fn backfill(db: &sea_orm::DatabaseConnection) -> Result<(), DbErr> {
    use crate::entities::public_template::Column;
    use crate::entities::public_template::Entity;
    use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder, QuerySelect};
    let mut cursor = Uuid::nil();
    loop {
        let rows = Entity::find()
            .filter(Column::Id.gt(cursor))
            .order_by_asc(Column::Id)
            .limit(50)
            .all(db)
            .await?;
        if rows.is_empty() {
            return Ok(());
        }
        for row in rows {
            let (songs, index) = extract(&row.name, &row.content)
                .map_err(|_| DbErr::Custom(format!("Invalid template {}", row.id)))?;
            db.execute_raw(sql(
                "UPDATE public_templates SET songs=$1,search=$2 WHERE id=$3 AND revision=$4",
                vec![
                    songs.into(),
                    index.into(),
                    row.id.into(),
                    row.revision.into(),
                ],
            ))
            .await?;
            cursor = row.id;
        }
    }
}
