//! Live updates. After a write, every open tab of that workspace gets a
//! "something changed" message over a WebSocket and fetches the new state
//! through the API like any other read. The message holds a version number and
//! who caused it, never data.
//!
//! The state lives in one small DynamoDB table, not in Aurora, so open tabs
//! and reconnects never wake a sleeping database:
//!
//! | pk | sk | holds |
//! | --- | --- | --- |
//! | `t#<ticket>` | `t` | the workspace a ticket lets in; one use, 60 seconds |
//! | `w#<workspace>` | `c#<connection>` | an open connection |
//! | `w#<workspace>` | `v` | the version: a count of changes |
//! | `u#<sub>` | `w` | an account's workspace, for reconnects |
//! | `u#<sub>` | `x` | that the account was deleted, until its sign-in has run out |
//! | `s#<token hash>` | `s` | what a share link opens, for viewers' tabs |
//! | `s#<link>` | `x` | that the link was removed, which outlives the row above |
//! | `w#<workspace>` | `s#<until>#<link>#<connection>` | a viewer's open connection |
//!
//! Notifications and GitHub keep rows of their own here (api/src/push.rs and
//! api/src/github.rs).
//!
//! A browser can't send its sign-in with a WebSocket, so it asks the API for a
//! ticket first. The API decides the workspace from the sign-in; nothing the
//! browser sends names one.

pub mod aws;
#[cfg(feature = "fixtures")]
pub mod fixtures;

use futures_util::future::join_all;
use serde_json::json;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use uuid::Uuid;

#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct Error(pub String);
pub type Result<T> = std::result::Result<T, Error>;

const TICKET_S: u64 = 60;
/// API Gateway closes a connection after 2 hours.
const CONNECTION_S: u64 = 2 * 3600 + 600;
const ACCOUNT_S: u64 = 7 * 24 * 3600;
/// An ID token works for an hour after its account is gone.
const CLOSED_S: u64 = 2 * 3600;
/// Viewers who hear of changes at once, per workspace. More can look, and catch up when they try to connect again.
const VIEWERS: usize = 100;
/// Announcing a change may never hold up the change itself for longer.
const PATIENCE: Duration = Duration::from_secs(2);

/// A key-value table with expiring rows.
#[async_trait::async_trait]
pub trait Store: Send + Sync {
    async fn put(&self, pk: &str, sk: &str, value: &str, expires: u64) -> Result<()>;
    async fn get(&self, pk: &str, sk: &str) -> Result<Option<Row>>;
    /// Delete a row and return it; of two at once, only one gets it.
    async fn take(&self, pk: &str, sk: &str) -> Result<Option<Row>>;
    /// The sort keys under `pk` that start with `prefix`.
    async fn keys(&self, pk: &str, prefix: &str) -> Result<Vec<String>>;
    /// Add one to a counter and return it.
    async fn bump(&self, pk: &str, sk: &str) -> Result<u64>;
    async fn counter(&self, pk: &str, sk: &str) -> Result<u64>;
    /// Add one to a counter that the table deletes after `expires` (Unix seconds), and return it.
    async fn tally(&self, pk: &str, sk: &str, expires: u64) -> Result<u64>;
}

pub struct Row {
    pub value: String,
    pub expires: u64,
}

#[async_trait::async_trait]
pub trait Sockets: Send + Sync {
    /// Send to one connection; false if it is gone.
    async fn send(&self, connection: &str, body: &str) -> Result<bool>;
    async fn close(&self, connection: &str) -> Result<()>;
}

/// What a share link lets a viewer follow, and until when (Unix seconds).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Share {
    pub ws: Uuid,
    pub link: Uuid,
    pub expires: u64,
}

impl Share {
    fn parse(s: &str) -> Option<Self> {
        let mut parts = s.split(' ');
        Some(Share {
            ws: parts.next()?.parse().ok()?,
            link: parts.next()?.parse().ok()?,
            expires: parts.next()?.parse().ok()?,
        })
    }
}

impl std::fmt::Display for Share {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} {} {}", self.ws, self.link, self.expires)
    }
}

#[derive(Clone)]
pub struct Live {
    pub store: Arc<dyn Store>,
    pub sockets: Arc<dyn Sockets>,
    /// Where browsers connect (`wss://...`).
    pub url: Arc<str>,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// DynamoDB deletes expired rows late, so check.
fn fresh(row: Option<Row>) -> Option<String> {
    row.filter(|r| r.expires > now()).map(|r| r.value)
}

async fn removed(store: &dyn Store, link: Uuid) -> Result<bool> {
    Ok(store.get(&format!("s#{link}"), "x").await?.is_some())
}

impl Live {
    /// A one-time pass for one connection to `ws`.
    pub async fn ticket(&self, ws: Uuid) -> Result<String> {
        self.pass(ws.to_string()).await
    }

    /// The same for someone looking through a share link.
    pub async fn share_ticket(&self, share: Share) -> Result<String> {
        self.pass(share.to_string()).await
    }

    async fn pass(&self, to: String) -> Result<String> {
        let t = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        self.store
            .put(&format!("t#{t}"), "t", &to, now() + TICKET_S)
            .await?;
        Ok(t)
    }

    /// How many changes `ws` has seen.
    pub async fn version(&self, ws: Uuid) -> Result<u64> {
        self.store.counter(&format!("w#{ws}"), "v").await
    }

    /// The workspace remembered for an account.
    pub async fn workspace(&self, sub: &str) -> Result<Option<Uuid>> {
        let row = self.store.get(&format!("u#{sub}"), "w").await?;
        Ok(fresh(row).and_then(|v| v.parse().ok()))
    }

    pub async fn remember(&self, sub: &str, ws: Uuid) -> Result<()> {
        self.store
            .put(&format!("u#{sub}"), "w", &ws.to_string(), now() + ACCOUNT_S)
            .await
    }

    /// What a share link opens, by its token's hash, if it was used lately and still works.
    pub async fn share(&self, hash: &str) -> Result<Option<Share>> {
        let row = self.store.get(&format!("s#{hash}"), "s").await?;
        let Some(s) = fresh(row).and_then(|v| Share::parse(&v)) else {
            return Ok(None);
        };
        let works = s.expires > now() && !removed(&*self.store, s.link).await?;
        Ok(works.then_some(s))
    }

    /// Remember a link the database just vouched for.
    pub async fn remember_share(&self, hash: &str, share: Share) -> Result<()> {
        let until = share.expires.min(now() + ACCOUNT_S);
        self.store
            .put(&format!("s#{hash}"), "s", &share.to_string(), until)
            .await
    }

    /// A share link was removed: forget it and disconnect who is looking. The mark goes first and outlives every
    /// remembered copy, so neither a tab that is connecting nor a request that is remembering the link can slip past.
    pub async fn unshare(&self, ws: Uuid, link: Uuid) -> Result<()> {
        self.store
            .put(&format!("s#{link}"), "x", "", now() + 2 * ACCOUNT_S)
            .await?;
        let pk = format!("w#{ws}");
        for k in self.store.keys(&pk, "s#").await? {
            if viewer(&k).is_some_and(|(_, l, _)| l == link.to_string()) {
                self.part(&pk, &k).await;
            }
        }
        Ok(())
    }

    /// Forget a link whose row is about to go with its workspace.
    pub async fn forget_share(&self, hash: &str) -> Result<()> {
        self.store.take(&format!("s#{hash}"), "s").await?;
        Ok(())
    }

    /// An account is being deleted: until its sign-in runs out, it gets no new workspace.
    pub async fn close_account(&self, sub: &str) -> Result<()> {
        self.store
            .put(&format!("u#{sub}"), "x", "", now() + CLOSED_S)
            .await
    }

    /// It couldn't be deleted after all.
    pub async fn reopen_account(&self, sub: &str) -> Result<()> {
        self.store.take(&format!("u#{sub}"), "x").await?;
        Ok(())
    }

    pub async fn is_closed(&self, sub: &str) -> Result<bool> {
        let row = self.store.get(&format!("u#{sub}"), "x").await?;
        Ok(fresh(row).is_some())
    }

    /// Forget which workspace an account had.
    pub async fn forget_account(&self, sub: &str) -> Result<()> {
        self.store.take(&format!("u#{sub}"), "w").await?;
        Ok(())
    }

    /// The workspace is gone: tell its open tabs, which then find that out, disconnect everyone, and delete every row it
    /// has here, also those that notifications and GitHub keep.
    pub async fn close_workspace(&self, ws: Uuid, from: Option<&str>) -> Result<()> {
        self.changed(ws, from).await;
        let pk = format!("w#{ws}");
        for k in self.store.keys(&pk, "s#").await? {
            self.part(&pk, &k).await;
        }
        for k in self.store.keys(&pk, "c#").await? {
            if let Err(e) = self.sockets.close(k.trim_start_matches("c#")).await {
                tracing::warn!(error = %e, "tab not disconnected");
            }
        }
        for prefix in ["c#", "s#", "p#", "g#", "v"] {
            for k in self.store.keys(&pk, prefix).await? {
                self.store.take(&pk, &k).await?;
            }
        }
        Ok(())
    }

    /// Disconnect a viewer.
    async fn part(&self, pk: &str, k: &str) {
        let _ = self.store.take(pk, k).await;
        if let Some((_, _, connection)) = viewer(k)
            && let Err(e) = self.sockets.close(connection).await
        {
            tracing::warn!(error = %e, "viewer not disconnected");
        }
    }

    /// Tell every open tab of `ws` that something changed. `from` is the tab
    /// that did it, if one did. Never fails: the change is already saved, and a
    /// tab that misses this one catches up from the version.
    pub async fn changed(&self, ws: Uuid, from: Option<&str>) {
        match tokio::time::timeout(PATIENCE, self.announce(ws, from)).await {
            Ok(Ok(())) => {}
            Ok(Err(e)) => tracing::warn!(error = %e, "live update not sent"),
            Err(_) => tracing::warn!("live update timed out"),
        }
    }

    async fn announce(&self, ws: Uuid, from: Option<&str>) -> Result<()> {
        let pk = format!("w#{ws}");
        // The version first: a tab that connects now reads it once it is
        // connected, so it either reads this change or is in the list below.
        let v = self.store.bump(&pk, "v").await?;
        self.send(&pk, &json!({ "v": v, "from": from }).to_string())
            .await?;
        self.tell_viewers(&pk, &json!({ "v": v }).to_string()).await
    }

    /// Viewers come after the owner's own tabs, and don't learn which tab it was.
    async fn tell_viewers(&self, pk: &str, body: &str) -> Result<()> {
        let keys = self.store.keys(pk, "s#").await?;
        join_all(keys.iter().map(async |k| {
            let Some((until, _, connection)) = viewer(k) else {
                return;
            };
            if until <= now() {
                return self.part(pk, k).await;
            }
            match self.sockets.send(connection, body).await {
                Ok(true) => {}
                Ok(false) => {
                    let _ = self.store.take(pk, k).await;
                }
                Err(e) => tracing::warn!(error = %e, "one viewer not told"),
            }
        }))
        .await;
        Ok(())
    }

    /// Tell every open tab of `ws` that GitHub has news. Nothing here changed
    /// yet: a tab asks the API to read it, and then this version goes up.
    pub async fn github(&self, ws: Uuid) -> Result<()> {
        let body = json!({ "github": true }).to_string();
        tokio::time::timeout(PATIENCE, self.send(&format!("w#{ws}"), &body))
            .await
            .map_err(|_| Error("timed out".into()))?
    }

    async fn send(&self, pk: &str, body: &str) -> Result<()> {
        let keys = self.store.keys(pk, "c#").await?;
        join_all(keys.iter().map(async |k| {
            match self.sockets.send(k.trim_start_matches("c#"), body).await {
                Ok(true) => {}
                Ok(false) => {
                    let _ = self.store.take(pk, k).await;
                }
                Err(e) => tracing::warn!(error = %e, "one tab not told"),
            }
        }))
        .await;
        Ok(())
    }
}

/// The parts of a viewer's sort key: until when, the link, the connection.
fn viewer(k: &str) -> Option<(u64, &str, &str)> {
    let mut parts = k.strip_prefix("s#")?.splitn(3, '#');
    Some((parts.next()?.parse().ok()?, parts.next()?, parts.next()?))
}

/// Let a new connection in if its ticket is good.
pub async fn connect(store: &dyn Store, ticket: &str, connection: &str) -> Result<bool> {
    let Some(to) = fresh(store.take(&format!("t#{ticket}"), "t").await?) else {
        return Ok(false);
    };
    if let Some(share) = Share::parse(&to) {
        return view(store, share, connection).await;
    }
    let Ok(ws) = to.parse::<Uuid>() else {
        return Ok(false);
    };
    store
        .put(
            &format!("w#{ws}"),
            &format!("c#{connection}"),
            "",
            now() + CONNECTION_S,
        )
        .await?;
    Ok(true)
}

async fn view(store: &dyn Store, share: Share, connection: &str) -> Result<bool> {
    let pk = format!("w#{}", share.ws);
    let until = share.expires.min(now() + CONNECTION_S);
    if until <= now() || store.keys(&pk, "s#").await?.len() >= VIEWERS {
        return Ok(false);
    }
    let sk = format!("s#{until}#{}#{connection}", share.link);
    store.put(&pk, &sk, "", until).await?;
    // After the row is there: a removal from here on finds it.
    if removed(store, share.link).await? {
        store.take(&pk, &sk).await?;
        return Ok(false);
    }
    Ok(true)
}
