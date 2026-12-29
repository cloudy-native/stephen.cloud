//! Files on a task's notes and Done-when checks (docs/design/attachments.md). The bytes are in S3; here is whose they
//! are, what they hang on, and the count against the plan (0033_attachments.sql).
use super::*;

/// Where a file's bytes are in the bucket.
pub fn attachment_key(ws: Uuid, id: Uuid) -> String {
    format!("{ws}/{id}")
}

/// `{name, type, size}`: a file about to be uploaded. Nothing shows it until a note or a check uses it.
pub async fn create_attachment(db: &Db, ctx: Ctx, issue: Uuid, body: &Value) -> Result<Value> {
    only(body, &["name", "type", "size"])?;
    // The last part of a path, without what a header or a file system can't hold.
    let name: String = str_arg(body, "name")
        .and_then(|n| n.rsplit(['/', '\\']).next())
        .unwrap_or("")
        .chars()
        .filter(|c| !c.is_control())
        .take(200)
        .collect();
    // "." and ".." would be steps in the file's address.
    if name.is_empty() || name == "." || name == ".." {
        return Err(bad("a file needs a name"));
    }
    let size = body["size"].as_i64().unwrap_or(0);
    if size < 1 {
        return Err(bad("that file is empty"));
    }
    let size = i32::try_from(size).unwrap_or(i32::MAX);
    let kind = str_arg(body, "type")
        .filter(|t| t.len() <= 100 && t.is_ascii() && !t.contains(|c: char| c.is_control()))
        .unwrap_or("application/octet-stream");
    in_ws!(db, ctx, |tx| async {
        json(
            tx.query(
                "INSERT INTO attachments (issue_id, name, type, size)
                 SELECT i.id, :name, :type, CAST(:size AS integer) FROM issues i WHERE i.id = CAST(:issue AS uuid)
                 RETURNING CAST(attachment_json(attachments) AS text)",
                &[
                    ("issue", p(issue)),
                    ("name", p(name)),
                    ("type", p(kind)),
                    ("size", p(size)),
                ],
            )
            .await?,
        )
    })
}

pub async fn attachment(db: &Db, ctx: Ctx, id: Uuid) -> Result<Value> {
    in_ws!(db, ctx, |tx| async {
        json(
            tx.query(
                "SELECT CAST(attachment_json(a) AS text) FROM attachments a WHERE a.id = CAST(:id AS uuid)",
                &[("id", p(id))],
            )
            .await?,
        )
    })
}

/// Take a file off its note (None), or put it back on one of the same task.
pub async fn move_attachment(db: &Db, ctx: Ctx, id: Uuid, comment: Option<Uuid>) -> Result<Value> {
    in_ws!(db, ctx, |tx| async {
        json(
            tx.query(
                "UPDATE attachments a SET comment_id = CAST(:comment AS uuid)
                 WHERE a.id = CAST(:id AS uuid) AND (CAST(:comment AS uuid) IS NULL
                   OR EXISTS (SELECT 1 FROM comments c WHERE c.id = CAST(:comment AS uuid) AND c.issue_id = a.issue_id))
                 RETURNING CAST(attachment_json(a) AS text)",
                &[("id", p(id)), ("comment", comment.map(|c| c.to_string()))],
            )
            .await?,
        )
    })
}

/// The names of files for a check, if all of them can go on it.
pub async fn check_files(db: &Db, ctx: Ctx, issue: Uuid, ids: &[Uuid]) -> Result<Vec<String>> {
    in_ws!(db, ctx, |tx| async {
        loose_attachments(tx, issue, ids).await
    })
}

/// What a note says: its words, or the names of its files when it has none.
pub(crate) async fn note_body(
    tx: &mut dyn Tx,
    issue: Uuid,
    body: &str,
    files: &[Uuid],
) -> Result<String> {
    let names = loose_attachments(tx, issue, files).await?;
    Ok(match body.trim().is_empty() && !names.is_empty() {
        true => format!("Attached {}", names.join(", ")),
        false => body.to_owned(),
    })
}

/// The names of files uploaded for this task that are on no note yet, in the order given. All of them, or an error.
async fn loose_attachments(tx: &mut dyn Tx, issue: Uuid, ids: &[Uuid]) -> Result<Vec<String>> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    if ids.len() > 20 {
        return Err(bad("at most 20 files together"));
    }
    let names: Vec<String> = json(
        tx.query(
            "SELECT CAST(COALESCE(jsonb_agg(a.name ORDER BY f.n), '[]') AS text)
             FROM jsonb_array_elements_text(CAST(:ids AS jsonb)) WITH ORDINALITY f(id, n)
             JOIN attachments a ON a.id = CAST(f.id AS uuid)
             WHERE a.issue_id = CAST(:issue AS uuid) AND a.comment_id IS NULL",
            &[("ids", p(json!(ids))), ("issue", p(issue))],
        )
        .await?,
    )?;
    if names.len() != ids.len() {
        return Err(bad("a file is missing: attach it again"));
    }
    Ok(names)
}

pub(crate) async fn put_on_note(tx: &mut dyn Tx, comment: &Value, ids: &[Uuid]) -> Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    tx.exec(
        "UPDATE attachments SET comment_id = CAST(:comment AS uuid)
         WHERE id IN (SELECT CAST(x AS uuid) FROM jsonb_array_elements_text(CAST(:ids AS jsonb)) x)",
        &[
            ("comment", comment["id"].as_str().map(str::to_owned)),
            ("ids", p(json!(ids))),
        ],
    )
    .await?;
    Ok(())
}

/// Forget files that nothing has used for a day after their upload, in every workspace. Those of a deleted task stay as
/// long as it can come back. Returns how many.
pub async fn forget_attachments(db: &Db) -> Result<u64> {
    let mut tx = db.begin_admin().await?;
    let r = tx
        .exec(
            "DELETE FROM attachments a WHERE a.created_at < now() - interval '1 day' AND NOT attachment_used(a)
               AND NOT EXISTS (SELECT 1 FROM issue_trash t WHERE t.issue_id = a.issue_id
                 AND t.workspace_id = a.workspace_id AND t.deleted_at > now() - interval '30 days')",
            &[],
        )
        .await;
    finish(tx, r).await
}

/// Which of these keys in the bucket belong to no file any more.
pub async fn stray_keys(db: &Db, keys: &[String]) -> Result<Vec<String>> {
    json(
        db.query(
            "SELECT CAST(COALESCE(json_agg(k), '[]') AS text) FROM jsonb_array_elements_text(CAST(:keys AS jsonb)) k
             WHERE NOT EXISTS (SELECT 1 FROM attachments a WHERE a.workspace_id || '/' || a.id = k)",
            &[("keys", p(json!(keys)))],
        )
        .await?,
    )
}
