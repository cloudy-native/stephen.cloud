//! Share links: one project, read-only, for whoever has the link (docs/design/sharing.md).
use super::*;

pub const SHARE_PREFIX: &str = "pvs_";
/// Links a project can have at once.
const MOST: i64 = 20;

/// A link that works: what it opens, and until when (Unix seconds).
#[derive(Debug, Clone, Copy, serde::Deserialize)]
pub struct ShareLink {
    pub id: Uuid,
    pub ws: Uuid,
    pub expires: Option<u64>,
}

/// `{name, days?}`; without `days` it works until it is removed. The token is returned once.
pub async fn create_share(db: &Db, ctx: Ctx, project: Uuid, body: &Value) -> Result<Value> {
    only(body, &["name", "days"])?;
    let name = str_arg(body, "name").ok_or_else(|| bad("name is required"))?;
    let days = match &body["days"] {
        Value::Null => None,
        d => Some(
            d.as_i64()
                .filter(|d| (1..=365).contains(d))
                .ok_or_else(|| bad("days must be 1 to 365"))?,
        ),
    };
    let secret = format!(
        "{SHARE_PREFIX}{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    in_ws!(db, ctx, |tx| async {
        // The lock makes two at once count one after the other. No row: not a project here.
        let n: i64 = json(
            tx.query(
                "WITH p AS (SELECT id FROM projects WHERE id = CAST(:project AS uuid) FOR UPDATE)
                 SELECT CAST((SELECT count(*) FROM share_links s WHERE s.project_id = p.id) AS text) FROM p",
                &[("project", p(project))],
            )
            .await?,
        )?;
        if n >= MOST {
            return Err(bad(format!(
                "a project can have {MOST} share links; remove one first"
            )));
        }
        let mut v: Value = json(
            tx.query(
                &format!(
                    "INSERT INTO share_links (project_id, name, token_hash, expires_at)
                     VALUES (CAST(:project AS uuid), :name, {HASH}, now() + CAST(:days AS integer) * interval '1 day')
                     RETURNING CAST(share_json(share_links) AS text)"
                ),
                &[
                    ("project", p(project)),
                    ("name", p(name)),
                    ("token", p(&secret)),
                    ("days", days.map(|d| d.to_string())),
                ],
            )
            .await?,
        )?;
        v["token"] = Value::String(secret.clone());
        Ok(v)
    })
}

/// A project's links, ended ones too, newest first. Never their tokens: those aren't kept.
pub async fn list_shares(db: &Db, ctx: Ctx, project: Uuid) -> Result<Value> {
    in_ws!(db, ctx, |tx| async {
        json(
            tx.query(
                "SELECT CAST(COALESCE(jsonb_agg(share_json(s) ORDER BY s.created_at DESC), '[]') AS text)
                 FROM share_links s WHERE s.project_id = CAST(:project AS uuid)",
                &[("project", p(project))],
            )
            .await?,
        )
    })
}

/// Refuses a link that isn't in the caller's workspace.
pub async fn own_share(db: &Db, ctx: Ctx, id: Uuid) -> Result<()> {
    in_ws!(db, ctx, |tx| async {
        tx.query(
            "SELECT CAST(id AS text) FROM share_links WHERE id = CAST(:id AS uuid)",
            &[("id", p(id))],
        )
        .await?
        .map(|_| ())
        .ok_or(Error::NotFound)
    })
}

/// Its viewers lose the project at once. History keeps that it was removed.
pub async fn delete_share(db: &Db, ctx: Ctx, id: Uuid) -> Result<()> {
    delete(db, ctx, "share_links", id).await
}

/// The link a token opens, if it still works (admin lookup: the token picks the workspace).
pub async fn share_link(db: &Db, token: &str) -> Result<Option<ShareLink>> {
    let row = db
        .query(
            &format!(
                "SELECT CAST(json_build_object('id', id, 'ws', workspace_id,
                   'expires', CAST(floor(extract(epoch FROM expires_at)) AS bigint)) AS text)
                 FROM share_links WHERE token_hash = {HASH} AND (expires_at IS NULL OR expires_at > now())"
            ),
            &[("token", p(token))],
        )
        .await?;
    row.map(|r| json(Some(r))).transpose()
}

/// What a link shows. Every field is named here, so that a new column is private until someone adds it.
///
/// Left out on purpose: the brief and rules (written for agents), notes and the work log, files, places, artifacts, sessions
/// and costs, people, what a Needs you step asks, GitHub's status, blocks to other projects, and any task that is
/// about a security alert.
pub async fn shared_project(db: &Db, link: ShareLink) -> Result<Value> {
    let mut tx = db.begin_ws(link.ws).await?;
    let r = query_large(
            &mut *tx,
            "WITH p AS (
               SELECT x.* FROM projects x JOIN share_links s ON s.project_id = x.id
               WHERE s.id = CAST(:link AS uuid) AND (s.expires_at IS NULL OR s.expires_at > now())
             ), t AS (
               SELECT i.* FROM issues i JOIN p ON p.id = i.project_id
               WHERE NOT EXISTS (SELECT 1 FROM github_alerts a WHERE a.issue_id = i.id)
             )
             SELECT CAST(jsonb_build_object(
               'project', jsonb_build_object('key', p.key, 'short', p.short, 'color', p.color, 'name', p.name, 'stage', p.stage),
               'tracks', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) ORDER BY x.ord)
                 FROM tracks x WHERE x.project_id = p.id), '[]'),
               'milestones', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'due', m.due,
                   'state', m.state) ORDER BY m.due NULLS LAST, m.name)
                 FROM milestones m WHERE m.project_id = p.id), '[]'),
               'tasks', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'key', t.key, 'type', t.type,
                   'summary', t.summary, 'description', t.description, 'status', t.status, 'priority', t.priority,
                   'trackId', t.track_id, 'milestoneId', t.milestone_id, 'doneWhen', (SELECT COALESCE(jsonb_agg(d - 'files' ORDER BY n), '[]')
                     FROM jsonb_array_elements(t.done_when) WITH ORDINALITY x(d, n)),
                   'resolution', t.resolution, 'labels', to_jsonb(t.labels), 'fields', t.fields, 'createdAt', iso(t.created_at), 'updatedAt', iso(t.updated_at),
                   'blockedBy', COALESCE((SELECT jsonb_agg(o.key ORDER BY o.rank) FROM issue_links l JOIN t o ON o.id = l.from_id
                     WHERE l.to_id = t.id AND l.kind = 'blocks' AND o.status NOT IN ('done', 'dropped')), '[]'),
                   'links', COALESCE((SELECT jsonb_agg(jsonb_build_object('url', r.url, 'title', r.title) ORDER BY r.created_at)
                     FROM issue_refs r WHERE r.issue_id = t.id AND r.url ~* '^https?://'), '[]')
                 ) ORDER BY t.rank) FROM t), '[]')
             ) AS text) FROM p",
            &[("link", p(link.id))],
        )
        .await;
    json(finish(tx, r).await?)
}

/// Read one visible task's timeline separately so it doesn't inflate every project refresh.
/// Never return historical prose (including redacted titles), actors or private field names.
pub async fn shared_history(db: &Db, link: ShareLink, issue: Uuid) -> Result<Value> {
    let mut tx = db.begin_ws(link.ws).await?;
    let r = tx.query(
        "SELECT CAST(COALESCE((
           SELECT jsonb_agg(jsonb_build_object('at', iso(c.at), 'action', c.action,
             'fields', visible.fields) ORDER BY c.at DESC, c.id)
           FROM changes c
           CROSS JOIN LATERAL (
             SELECT jsonb_agg(jsonb_build_object('name', f->>'field',
               'value', CASE WHEN f->>'field' IN ('status','priority','type') THEN f->'to' END)) AS fields
             FROM jsonb_array_elements(c.fields) f
             WHERE f->>'field' IN ('status','priority','type','title','description','track',
               'milestone','doneWhen','resolution','labels','fields')
           ) visible
           WHERE c.issue_id = i.id AND c.project_id = i.project_id AND c.kind = 'task'
             AND c.from_project_id IS NULL AND visible.fields IS NOT NULL
         ), '[]') AS text)
         FROM issues i JOIN share_links s ON s.project_id = i.project_id
         WHERE s.id = CAST(:link AS uuid) AND i.id = CAST(:issue AS uuid)
           AND (s.expires_at IS NULL OR s.expires_at > now())
           AND NOT EXISTS (SELECT 1 FROM github_alerts a WHERE a.issue_id = i.id)",
        &[("link", p(link.id)), ("issue", p(issue))],
    ).await;
    json(finish(tx, r).await?)
}
