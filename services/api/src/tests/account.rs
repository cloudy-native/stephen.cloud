//! Deleting an account: nothing of it is left anywhere, nothing of anyone else's goes, and it can be tried again.
use super::*;
use ::live::{Live, connect, fixtures::Memory, fixtures::Sent};
use std::sync::atomic::{AtomicBool, Ordering};
use tenancy::{attack, dump};

/// Deletes nothing, and remembers whom it was asked to.
#[derive(Default)]
struct Pool {
    deleted: Mutex<Vec<String>>,
    broken: AtomicBool,
}

#[async_trait::async_trait]
impl crate::account::SignIns for Pool {
    async fn delete(&self, username: &str) -> Result<(), Error> {
        if self.broken.load(Ordering::Relaxed) {
            return Err(Error::Other("out of order".into()));
        }
        self.deleted.lock().unwrap().push(username.into());
        Ok(())
    }
}

struct World {
    pool: Arc<Pool>,
    table: Arc<Memory>,
    sent: Arc<Sent>,
    live: Live,
}

impl World {
    fn new() -> Self {
        let (table, sent) = (Arc::new(Memory::default()), Arc::new(Sent::default()));
        let live = Live {
            store: table.clone(),
            sockets: sent.clone(),
            url: "wss://live.example.com/live".into(),
        };
        World {
            pool: Default::default(),
            table,
            sent,
            live,
        }
    }

    /// Another Lambda of the same stack, with a memory of its own.
    fn lambda(&self) -> Router {
        router(App {
            live: Some(self.live.clone()),
            sign_ins: Some(self.pool.clone()),
            ..base(&std::env::var("PIVOT_TEST_PG").unwrap())
        })
    }

    async fn put(&self, pk: String, sk: &str) {
        let store = &self.live.store;
        store.put(&pk, sk, "", u64::MAX).await.unwrap();
    }
}

fn claim_of(c: &Client, name: &str) -> String {
    let Some(RequestContext::ApiGatewayV2(rc)) = &c.who else {
        panic!("not signed in")
    };
    rc.authorizer.as_ref().unwrap().jwt.as_ref().unwrap().claims[name].clone()
}

async fn delete(c: &Client) -> (StatusCode, Value) {
    let body = json!({ "confirm": claim_of(c, "email").to_uppercase() });
    c.call("DELETE", "/api/account", Some(body)).await
}

async fn count(db: &Db, sql: &str, v: &str) -> String {
    db.query(sql, &[("v", db::p(v))]).await.unwrap().unwrap()
}

#[tokio::test]
async fn nothing_is_left_and_others_keep_theirs() {
    // A workspace with something of every kind in it, and a second one.
    let Some(mut x) = attack().await else { return };
    let w = World::new();
    x.a.app = w.lambda();
    x.b.app = x.a.app.clone();
    let (sub, email) = (claim_of(&x.a, "sub"), claim_of(&x.a, "email"));
    let ws: Uuid = x.a_ws.parse().unwrap();
    let url = std::env::var("PIVOT_TEST_PG").unwrap();
    let b_ws = tenancy::a_workspace(&url, &x.own_project).await;
    for (table, rows) in dump(&x.db, &x.a_ws).await.as_object().unwrap() {
        // Kinds that nothing makes any more, or that only GitHub fills.
        if !["sprints", "github_prs", "github_links", "github_alerts"].contains(&table.as_str()) {
            assert!(!rows.is_null(), "nothing in {table} to delete");
        }
    }

    // An agent, a share link that was opened, two tabs, a device, a webhook.
    let (_, t) =
        x.a.call("POST", "/api/tokens", Some(json!({ "name": "agent" })))
            .await;
    let token = t["token"].as_str().unwrap();
    let project = dump(&x.db, &x.a_ws).await["projects"][0]["id"].clone();
    let shares = format!("/api/projects/{}/shares", project.as_str().unwrap());
    let (_, link) =
        x.a.call("POST", &shares, Some(json!({ "name": "Reader" })))
            .await;
    let link = link["token"].as_str().unwrap();
    let look = async || shares::look(&x.a.app, "GET", "/api/shared/project", link).await;
    assert_eq!(look().await.0, StatusCode::OK);
    for (c, connection) in [(&x.a, "a-tab"), (&x.b, "b-tab")] {
        let (s, t) = c.call("POST", "/api/live", None).await;
        assert_eq!(s, StatusCode::OK, "{t}");
        let ticket = t["ticket"].as_str().unwrap();
        assert!(connect(&*w.table, ticket, connection).await.unwrap());
    }
    w.put(format!("w#{ws}"), "p#device").await;
    w.put(format!("w#{ws}"), "g#builds").await;
    let hook = count(
        &x.db,
        "SELECT CAST(hook AS text) FROM github_connections WHERE workspace_id = CAST(:v AS uuid)",
        &x.a_ws,
    )
    .await;
    w.put(format!("g#{hook}"), "h").await;

    let theirs = dump(&x.db, &b_ws.to_string()).await;
    let (s, v) = delete(&x.a).await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");

    for (table, rows) in dump(&x.db, &x.a_ws).await.as_object().unwrap() {
        assert!(rows.is_null(), "left in {table}: {rows}");
    }
    for (sql, v) in [
        (
            "SELECT CAST(count(*) AS text) FROM workspaces WHERE id = CAST(:v AS uuid)",
            &x.a_ws,
        ),
        (
            "SELECT CAST(count(*) AS text) FROM workspaces WHERE owner_sub = :v",
            &sub,
        ),
        (
            "SELECT CAST(count(*) AS text) FROM members WHERE email = :v",
            &email,
        ),
    ] {
        assert_eq!(count(&x.db, sql, v).await, "0", "{sql}");
    }
    assert_eq!(*w.pool.deleted.lock().unwrap(), [sub.clone()]);
    // Of the table, only the mark that keeps the last hour of the sign-in out, and B's rows.
    let b_sub = claim_of(&x.b, "sub");
    let left: Vec<_> = w
        .table
        .all()
        .into_iter()
        .filter(|(pk, _)| *pk != format!("w#{b_ws}") && *pk != format!("u#{b_sub}"))
        .collect();
    assert_eq!(left, [(format!("u#{sub}"), "x".to_owned())]);

    // The open tab was told and let go; B's was neither.
    let told: Vec<_> = w
        .sent
        .log
        .lock()
        .unwrap()
        .iter()
        .map(|m| m.0.clone())
        .collect();
    assert_eq!(told, ["a-tab"]);
    let gone = w.sent.gone.lock().unwrap().clone();
    assert_eq!(gone.into_iter().collect::<Vec<_>>(), ["a-tab"]);

    // The token and the link are worth nothing, and the sign-in makes no new workspace.
    let init = json!({ "jsonrpc": "2.0", "id": 0, "method": "ping" });
    assert_eq!(
        mcp(&x.a.app, token, None, init).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(look().await.0, StatusCode::NOT_FOUND);
    for (method, path) in [
        ("GET", "/api/snapshot"),
        ("POST", "/api/live"),
        ("GET", "/api/tokens"),
    ] {
        let (s, v) = x.a.call(method, path, None).await;
        assert_eq!(
            (s, &v["error"]),
            (StatusCode::GONE, &json!("account_deleted")),
            "{path}"
        );
    }
    let sql = "SELECT CAST(count(*) AS text) FROM workspaces WHERE owner_sub = :v";
    assert_eq!(count(&x.db, sql, &sub).await, "0");

    assert_eq!(
        dump(&x.db, &b_ws.to_string()).await,
        theirs,
        "B keeps everything"
    );
    assert_eq!(
        x.b.call("GET", "/api/snapshot", None).await.0,
        StatusCode::OK
    );
}

#[tokio::test]
async fn it_takes_the_accounts_own_address() {
    let Some(mut c) = signed_in().await else {
        return;
    };
    let w = World::new();
    c.app = w.lambda();
    for body in [
        json!({ "confirm": "" }),
        json!({ "confirm": "b@example.com" }),
    ] {
        let (s, v) = c.call("DELETE", "/api/account", Some(body)).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
    }
    assert!(w.pool.deleted.lock().unwrap().is_empty());
    let (s, snap) = c.call("GET", "/api/snapshot", None).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(snap["issues"].as_array().unwrap().len(), SEED_ISSUES);
}

#[tokio::test]
async fn if_the_sign_in_stays_it_can_be_tried_again() {
    let Some(mut c) = signed_in().await else {
        return;
    };
    let w = World::new();
    c.app = w.lambda();
    w.pool.broken.store(true, Ordering::Relaxed);
    assert_eq!(delete(&c).await.0, StatusCode::INTERNAL_SERVER_ERROR);
    // What they had is gone, and the account isn't locked out.
    let (s, snap) = c.call("GET", "/api/snapshot", None).await;
    assert_eq!((s, &snap["issues"]), (StatusCode::OK, &json!([])));
    w.pool.broken.store(false, Ordering::Relaxed);
    assert_eq!(delete(&c).await.0, StatusCode::NO_CONTENT);
    assert_eq!(w.pool.deleted.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn another_lambda_that_remembers_the_account_finds_out() {
    let Some(mut c) = signed_in().await else {
        return;
    };
    let w = World::new();
    c.app = w.lambda();
    let other = Client {
        app: w.lambda(),
        who: c.who.clone(),
    };
    assert_eq!(
        other.call("GET", "/api/snapshot", None).await.0,
        StatusCode::OK
    );
    assert_eq!(delete(&c).await.0, StatusCode::NO_CONTENT);
    for (method, path) in [
        ("POST", "/api/live"),
        ("GET", "/api/snapshot"),
        ("GET", "/api/today"),
    ] {
        assert_eq!(
            other.call(method, path, None).await.0,
            StatusCode::GONE,
            "{path}"
        );
    }
}
