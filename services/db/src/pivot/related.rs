//! One workspace-scoped lookup for the whole ranked list. Relationships
//! explain possible shared work, never readiness or permission to start.
use super::*;

pub async fn related(db: &Db, ctx: Ctx, keys: &[&str]) -> Result<Value> {
    in_ws!(db, ctx, |tx| async {
        json(
            tx.query(
                include_str!("related.sql"),
                &[
                    ("keys", p(json!(keys))),
                    ("quiet", p(crate::repo::CLAIM_QUIET)),
                ],
            )
            .await?,
        )
    })
}

/// A directed preference. Only 'blocks' participates in readiness.
pub async fn set_fast_follow(db: &Db, ctx: Ctx, from: Uuid, to: Uuid, on: bool) -> Result<()> {
    if from == to {
        return Err(bad("a task cannot follow itself"));
    }
    in_ws!(db, ctx, |tx| async {
        let params = [("a", p(from)), ("b", p(to))];
        let same = tx
            .query(
                "SELECT 'yes' FROM issues a JOIN issues b ON a.project_id = b.project_id
            WHERE a.id = CAST(:a AS uuid) AND b.id = CAST(:b AS uuid) FOR UPDATE OF a,b",
                &params,
            )
            .await?;
        if same.is_none() {
            return Err(bad("fast follows need two tasks in the same project"));
        }
        let sql = if on {
            "INSERT INTO issue_links(from_id,to_id,kind)
            SELECT CAST(:a AS uuid), CAST(:b AS uuid), 'fast_follow'
            WHERE NOT EXISTS (SELECT 1 FROM issue_links WHERE from_id=CAST(:a AS uuid) AND to_id=CAST(:b AS uuid) AND kind='fast_follow')
            ON CONFLICT DO NOTHING"
        } else {
            "DELETE FROM issue_links WHERE from_id=CAST(:a AS uuid) AND to_id=CAST(:b AS uuid) AND kind='fast_follow'"
        };
        if tx.exec(sql, &params).await? > 0 {
            touch_issue(tx, from).await?;
            touch_issue(tx, to).await?;
        }
        Ok(())
    })
}
