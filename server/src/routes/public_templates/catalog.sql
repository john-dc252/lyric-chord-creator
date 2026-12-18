-- Limit the ordered IDs before fetching summaries. Count and page share one snapshot.
WITH matches AS (
    SELECT t.id, t.created_at
    FROM public_templates t JOIN contributors c ON t.owner_id = c.user_id
    WHERE NOT t.hidden AND ($1::uuid IS NULL OR c.id = $1)
      AND CASE
        WHEN $2 = '' THEN true
        WHEN $3 IN ('all','contributor') AND left($2,1) = '@' THEN c.username = substr($2,2)
        WHEN $3 = 'contributor' THEN strpos(c.username,$2) > 0
        WHEN $3 = 'all' THEN strpos(c.username,$2) > 0
            OR EXISTS (SELECT FROM jsonb_each_text(search) WHERE strpos(value,$2) > 0)
        ELSE strpos(search->>$3::text,$2) > 0
            OR ($3 = 'lyrics' AND strpos(search->>'raw',$2) > 0)
      END
), slice AS (
    SELECT * FROM matches ORDER BY created_at DESC, id DESC LIMIT $4 OFFSET $5
)
SELECT jsonb_build_object(
    'page', $6::bigint, 'pageSize', $4::bigint, 'total', (SELECT count(*) FROM matches),
    'username', (SELECT username FROM contributors WHERE id = $1),
    'items', coalesce(jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', name, 'description', description, 'songs', songs,
        'username', c.username, 'contributorId', c.id, 'canManage', coalesce(owner_id = $7,false)
    ) ORDER BY t.created_at DESC, t.id DESC),'[]')
) result
FROM slice JOIN public_templates t ON slice.id = t.id JOIN contributors c ON c.user_id = t.owner_id
