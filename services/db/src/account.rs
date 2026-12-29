//! Deleting an account (docs/design/accounts.md): everything its workspace holds, and what else to clean up.
use crate::{Db, Result, finish, json, p};
use serde::Deserialize;
use uuid::Uuid;

/// What an account has outside the database, found through its rows.
#[derive(Debug, Deserialize)]
pub struct Holds {
    pub ws: Uuid,
    /// In the address of its GitHub webhook.
    pub hook: Option<Uuid>,
    /// Token hashes of its share links.
    pub shares: Vec<String>,
}

/// None if the account has no workspace. Unlike `ensure_workspace`, this never makes one.
pub async fn holds(db: &Db, sub: &str) -> Result<Option<Holds>> {
    let found = db
        .query(
            "SELECT CAST(json_build_object('ws', w.id,
               'hook', (SELECT hook FROM github_connections WHERE workspace_id = w.id),
               'shares', COALESCE((SELECT json_agg(token_hash) FROM share_links WHERE workspace_id = w.id), '[]')) AS text)
             FROM workspaces w WHERE w.owner_sub = :sub",
            &[("sub", p(sub))],
        )
        .await?;
    found.map(|v| json(Some(v))).transpose()
}

/// Delete the account's workspace with every row in it, the history too. Requests can't: they run as `pivot_app`, which
/// may not delete a workspace or any history. So this runs as the owner, and names the account in each statement.
pub async fn delete(db: &Db, sub: &str) -> Result<()> {
    let mut tx = db.begin_admin().await?;
    let r = async {
        // Nothing is left to hold the history of this.
        crate::changes::pause(&mut *tx).await?;
        // Tasks and notes first: they name members, who go with the workspace.
        for sql in [
            "DELETE FROM projects WHERE workspace_id = (SELECT id FROM workspaces WHERE owner_sub = :sub)",
            "DELETE FROM workspaces WHERE owner_sub = :sub",
        ] {
            tx.exec(sql, &[("sub", p(sub))]).await?;
        }
        Ok(())
    }
    .await;
    finish(tx, r).await
}
