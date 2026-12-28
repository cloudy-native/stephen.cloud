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
