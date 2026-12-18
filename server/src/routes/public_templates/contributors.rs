use super::*;

async fn status(db: &impl ConnectionTrait, user: Uuid) -> Reply {
    let query="SELECT jsonb_build_object('username',c.username,'changesRemaining',greatest(0,2-count(h.id)),
 'nextEligibleAt',CASE WHEN count(h.id)>=2 THEN min(h.changed_at)+interval '168 hours' END) result
 FROM (SELECT $1::uuid AS uid) u LEFT JOIN contributors c ON c.user_id=u.uid
 LEFT JOIN username_changes h ON h.contributor_id=c.id AND h.changed_at>statement_timestamp()-interval '168 hours'
 GROUP BY c.username";
    data(db, sql(query, vec![user.into()])).await
}
pub(super) async fn get(State(s): State<AppState>, auth: AuthUser) -> Reply {
    status(&s.db, auth.user.id).await
}
#[derive(Deserialize)]
pub(super) struct Claim {
    username: String,
}
pub(super) async fn claim(
    State(s): State<AppState>,
    Writer(user): Writer,
    Json(body): Json<Claim>,
) -> Reply {
    let raw = body.username.trim();
    let name = raw.strip_prefix('@').unwrap_or(raw).to_ascii_lowercase();
    if !(3..=30).contains(&name.len())
        || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        return Err(bad("Use 3–30 letters (A–Z), digits or underscores."));
    }
    let tx = s.db.begin().await?;
    // Serialize the short claim transaction, including names with no current owner.
    tx.execute_unprepared("LOCK TABLE contributors IN SHARE ROW EXCLUSIVE MODE")
        .await?;
    let Json(current) = status(&tx, user).await?;
    if current["username"] == name {
        return Ok(Json(current));
    }
    if current["changesRemaining"] == 0 {
        let next = current["nextEligibleAt"]
            .as_str()
            .unwrap()
            .parse::<chrono::DateTime<chrono::FixedOffset>>()
            .unwrap();
        let wait = (next - chrono::Utc::now().fixed_offset())
            .num_seconds()
            .max(0)
            + 1;
        return Err(Problem(
            (
                StatusCode::TOO_MANY_REQUESTS,
                [("retry-after", wait.to_string())],
                Json(json!({"error":"Username change limit reached.","nextEligibleAt":next})),
            )
                .into_response(),
        ));
    }
    let reserved = "SELECT id FROM contributors WHERE username=$1 OR
      (user_id<>$2 AND id IN (SELECT contributor_id FROM username_changes
      WHERE previous=$1 AND changed_at>statement_timestamp()-interval '720 hours')) LIMIT 1";
    if tx
        .query_one_raw(sql(reserved, vec![name.clone().into(), user.into()]))
        .await?
        .is_some()
    {
        return Err(conflict("Username unavailable."));
    }
    let record = "INSERT INTO username_changes(contributor_id,previous)
        SELECT id,username FROM contributors WHERE user_id=$1";
    tx.execute_raw(sql(record, vec![user.into()])).await?;
    let claim = "INSERT INTO contributors(id,user_id,username) VALUES ($1,$2,$3)
        ON CONFLICT(user_id) DO UPDATE SET username=excluded.username";
    tx.execute_raw(sql(
        claim,
        vec![Uuid::new_v4().into(), user.into(), name.into()],
    ))
    .await?;
    let result = status(&tx, user).await?;
    tx.commit().await?;
    Ok(result)
}
