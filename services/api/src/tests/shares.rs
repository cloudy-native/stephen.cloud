//! Share links: what a stranger with one can read, and that it is nothing more.
use super::*;
use ::live::{Live, connect, fixtures::Sent};

struct Shared {
    c: Client,
    live: Live,
    sent: Arc<Sent>,
    project: String,
    url: String,
}

async fn setup() -> Option<Shared> {
    let mut c = signed_in().await?;
    let url = std::env::var("PIVOT_TEST_PG").unwrap();
    let (live, sent) = ::live::fixtures::live();
    c.app = router(App {
        live: Some(live.clone()),
        ..base(&url)
    });
    let (_, snap) = c.call("GET", "/api/snapshot", None).await;
    let project = by_key(&snap["projects"], "TIDE")["id"]
        .as_str()
        .unwrap()
        .to_owned();
    Some(Shared {
        c,
        live,
        sent,
        project,
        url,
    })
}

impl Shared {
    async fn link(&self, body: Value) -> Value {
        let path = format!("/api/projects/{}/shares", self.project);
        let (s, v) = self.c.call("POST", &path, Some(body)).await;
        assert_eq!(s, StatusCode::CREATED, "{v}");
        v
    }

    async fn sql(&self, sql: &str, id: &str) {
        Db(Arc::new(Pg::new(&self.url)))
            .query(sql, &[("id", db::p(id))])
            .await
            .unwrap();
    }
}

fn secret(link: &Value) -> &str {
    link["token"].as_str().unwrap()
}

/// As a stranger: no sign-in, only the link's token.
pub(super) async fn look(
    app: &Router,
    method: &str,
    path: &str,
    token: &str,
) -> (StatusCode, Value) {
    let req = Request::builder()
        .method(method)
        .uri(path)
        .header("authorization", format!("Bearer {token}"))
        .body(Body::empty())
        .unwrap();
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    if path.starts_with("/api/shared/") {
        assert_eq!(res.headers()["cache-control"], "no-store");
        assert_eq!(res.headers()["x-robots-tag"], "noindex");
    }
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap_or_default())
}

const PATHS: [&str; 4] = [
    "/api/shared/project",
    "/api/shared/ticket",
    "/api/shared/version",
    "/api/shared/history/00000000-0000-0000-0000-000000000000",
];

#[tokio::test]
async fn a_link_shows_its_project_and_nothing_private() {
    let Some(x) = setup().await else { return };
    let hush = format!("hush{}", Uuid::new_v4().simple());
    let (c, p) = (&x.c, &x.project);
    let ok = async |method: &str, path: String, body: Value| {
        let (s, v) = c.call(method, &path, Some(body)).await;
        assert!(s.is_success(), "{method} {path}: {v}");
        v
    };
    // Private things, in every place that isn't shown.
    ok(
        "PATCH",
        format!("/api/projects/{p}"),
        json!({ "brief": hush, "rules": hush }),
    )
    .await;
    ok("PATCH", "/api/me".into(), json!({ "priorities": hush })).await;
    ok("POST", "/api/places".into(),
        json!({ "projectId": p, "kind": "local", "location": format!("/{hush}"), "description": hush })).await;
    ok(
        "POST",
        "/api/artifacts".into(),
        json!({ "projectId": p, "name": hush, "location": hush }),
    )
    .await;
    let task = async |project: &str, summary: &str| {
        let body = json!({ "projectId": project, "summary": summary });
        let v = ok("POST", "/api/issues".into(), body).await;
        v["id"].as_str().unwrap().to_owned()
    };
    let shown = task(p, "Shown to everyone").await;
    ok(
        "PATCH",
        format!("/api/issues/{shown}"),
        json!({ "status": "needs_you", "needsWhere": hush, "description": "Read me",
            "doneWhen": [{ "text": "It works", "evidence": "https://example.com/run" }] }),
    )
    .await;
    x.sql(
        &format!("UPDATE issues SET needs_step = '{hush}' WHERE id = CAST(:id AS uuid)"),
        &shown,
    )
    .await;
    ok(
        "POST",
        format!("/api/issues/{shown}/comments"),
        json!({ "body": hush }),
    )
    .await;
    for url in ["https://example.com/pr", &format!("file:///{hush}")] {
        ok(
            "POST",
            format!("/api/issues/{shown}/refs"),
            json!({ "url": url, "title": "PR" }),
        )
        .await;
    }
    // Another project, and a task of it that blocks this one.
    let other = ok(
        "POST",
        "/api/projects".into(),
        json!({ "name": hush, "key": "HUSH" }),
    )
    .await;
    let blocker = task(other["id"].as_str().unwrap(), &hush).await;
    // A task about a security alert, which blocks this one too.
    let alert = task(p, &hush).await;
    x.sql(
        "INSERT INTO github_alerts (workspace_id, repo, kind, number, what, state, url, issue_id)
         SELECT workspace_id, 'o/r', 'secret', 1, '1', 'open', 'https://github.com/o/r', id FROM issues WHERE id = CAST(:id AS uuid)",
        &alert,
    )
    .await;
    let first = task(p, "Comes first").await;
    for from in [&blocker, &alert, &first] {
        let (s, _) = c
            .call("PUT", &format!("/api/issues/{from}/blocks/{shown}"), None)
            .await;
        assert!(s.is_success());
    }

    let link = x.link(json!({ "name": "Anna", "days": 30 })).await;
    let (s, v) = look(&c.app, "GET", PATHS[0], secret(&link)).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    let text = v.to_string();
    assert!(!text.contains(&hush) && !text.contains("HUSH"), "{text}");
    assert!(!text.contains("example.com\",\"name"), "{text}");

    let history = async |id: &str| {
        look(
            &c.app,
            "GET",
            &format!("/api/shared/history/{id}"),
            secret(&link),
        )
        .await
    };
    let (status, events) = history(&shown).await;
    assert_eq!(status, StatusCode::OK, "{events}");
    assert_eq!(events[0]["fields"][1]["value"], "needs_you");
    assert_eq!(events[1]["action"], "created");
    for hidden in [&hush[..], "needsWhere", "Read me", "memberId", "agent"] {
        assert!(!events.to_string().contains(hidden), "{events}");
    }
    for hidden in [&blocker, &alert] {
        assert_eq!(history(hidden).await.0, StatusCode::NOT_FOUND);
    }

    // Exactly these fields: a new one is a decision.
    let fields = |v: &Value| v.as_object().unwrap().keys().cloned().collect::<Vec<_>>();
    assert_eq!(
        fields(&v),
        ["milestones", "project", "tasks", "tracks", "version"]
    );
    assert_eq!(
        fields(&v["project"]),
        ["color", "key", "name", "short", "stage"]
    );
    let tasks = v["tasks"].as_array().unwrap();
    let t = tasks.iter().find(|t| t["id"] == *shown).unwrap();
    assert_eq!(
        fields(t),
        [
            "blockedBy",
            "createdAt",
            "description",
            "doneWhen",
            "fields",
            "id",
            "key",
            "labels",
            "links",
            "milestoneId",
            "priority",
            "resolution",
            "status",
            "summary",
            "trackId",
            "type",
            "updatedAt"
        ]
    );
    let first = tasks.iter().find(|t| t["id"] == *first).unwrap();
    assert_eq!(t["blockedBy"], json!([first["key"]]));
    assert_eq!(
        t["links"],
        json!([{ "url": "https://example.com/pr", "title": "PR" }])
    );
    assert_eq!(t["doneWhen"][0]["evidence"], "https://example.com/run");
    assert!(tasks.iter().all(|t| t["id"] != *alert));
}

#[tokio::test]
async fn a_link_opens_no_other_door() {
    let Some(x) = setup().await else { return };
    let link = x.link(json!({ "name": "Anna" })).await;
    let t = secret(&link);
    for (method, path) in [
        ("GET", "/api/snapshot".to_owned()),
        ("GET", format!("/api/projects/{}/shares", x.project)),
        ("GET", "/api/live".into()),
        ("POST", "/api/live".into()),
        ("POST", "/api/issues".into()),
        ("DELETE", format!("/api/projects/{}", x.project)),
        (
            "DELETE",
            format!("/api/shares/{}", link["id"].as_str().unwrap()),
        ),
    ] {
        let (s, v) = look(&x.c.app, method, &path, t).await;
        assert!(
            [StatusCode::UNAUTHORIZED, StatusCode::UNSUPPORTED_MEDIA_TYPE].contains(&s),
            "{method} {path}: {s} {v}"
        );
    }
    for path in PATHS {
        for method in ["POST", "PUT", "PATCH", "DELETE"] {
            let (s, _) = look(&x.c.app, method, path, t).await;
            assert_eq!(s, StatusCode::METHOD_NOT_ALLOWED, "{method} {path}");
        }
    }
    let list = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" });
    assert_eq!(
        mcp(&x.c.app, t, None, list).await.0,
        StatusCode::UNAUTHORIZED
    );
    // Nor does an agent's token open a shared page.
    let (_, agent) =
        x.c.call("POST", "/api/tokens", Some(json!({ "name": "a" })))
            .await;
    let agent = agent["token"].as_str().unwrap();
    let unknown = format!("pvs_{}", "0".repeat(64));
    for bad in ["", "pvs_", "pvs_xyz", agent, &unknown] {
        for path in PATHS {
            let (s, _) = look(&x.c.app, "GET", path, bad).await;
            assert_eq!(s, StatusCode::NOT_FOUND, "{bad} {path}");
        }
    }
    // Junk isn't worth a query.
    let down = app("postgres://nobody@127.0.0.1:1/none");
    let (s, _) = look(&down, "GET", PATHS[0], agent).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn the_owner_lists_and_removes_links_and_history_says_so() {
    let Some(x) = setup().await else { return };
    let list = format!("/api/projects/{}/shares", x.project);
    let link = x.link(json!({ "name": "Anna", "days": 7 })).await;
    x.link(json!({ "name": "Ben" })).await;
    let (_, v) = x.c.call("GET", &list, None).await;
    assert_eq!(v[0]["name"], "Ben");
    assert_eq!(v[0]["expiresAt"], Value::Null);
    assert_eq!(v[1]["name"], "Anna");
    assert!(v[1]["expiresAt"].is_string());
    assert!(!v.to_string().contains("pvs_"), "shown once: {v}");

    let one = format!("/api/shares/{}", link["id"].as_str().unwrap());
    assert_eq!(
        x.c.call("DELETE", &one, None).await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        x.c.call("DELETE", &one, None).await.0,
        StatusCode::NOT_FOUND
    );
    let path = format!("/api/changes?project={}&limit=3", x.project);
    let (_, h) = x.c.call("GET", &path, None).await;
    let said: Vec<_> = h["changes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| (c["kind"].clone(), c["action"].clone(), c["title"].clone()))
        .collect();
    let entry = |a: &str, t: &str| (json!("share"), json!(a), json!(t));
    assert_eq!(
        said,
        [
            entry("deleted", "Anna"),
            entry("created", "Ben"),
            entry("created", "Anna")
        ]
    );
    assert!(
        !h.to_string().contains("token_hash") && !h.to_string().contains("pvs_"),
        "{h}"
    );

    for bad in [
        json!({}),
        json!({ "name": " " }),
        json!({ "name": "x".repeat(101) }),
        json!({ "name": "x", "days": 0 }),
        json!({ "name": "x", "days": 366 }),
        json!({ "name": "x", "days": "7" }),
        json!({ "name": "x", "token": "mine" }),
    ] {
        let (s, v) = x.c.call("POST", &list, Some(bad.clone())).await;
        assert_eq!(s, StatusCode::BAD_REQUEST, "{bad}: {v}");
    }
    for n in 0..19 {
        x.link(json!({ "name": format!("n{n}") })).await;
    }
    let (s, v) = x.c.call("POST", &list, Some(json!({ "name": "x" }))).await;
    assert_eq!(s, StatusCode::BAD_REQUEST, "{v}");
}

/// Open a viewer's tab the way the browser does.
async fn watch(x: &Shared, token: &str, name: &str) {
    let (s, t) = look(&x.c.app, "GET", "/api/shared/ticket", token).await;
    assert_eq!(s, StatusCode::OK, "{t}");
    let ticket = t["ticket"].as_str().unwrap();
    assert!(connect(&*x.live.store, ticket, name).await.unwrap());
}

fn told(x: &Shared) -> Vec<(String, Value)> {
    std::mem::take(&mut *x.sent.log.lock().unwrap())
}

#[tokio::test]
async fn viewers_follow_along_without_the_database_until_the_link_is_removed() {
    let Some(mut x) = setup().await else { return };
    let link = x.link(json!({ "name": "Anna" })).await;
    let other = x.link(json!({ "name": "Ben" })).await;
    let t = secret(&link);
    watch(&x, t, "anna").await;
    watch(&x, secret(&other), "ben").await;
    let (_, seen) = look(&x.c.app, "GET", PATHS[0], t).await;
    let task = json!({ "projectId": x.project, "summary": "Just now" });
    x.c.call("POST", "/api/issues", Some(task)).await;
    let v = seen["version"].as_u64().unwrap() + 1;
    // The version alone: not which tab, and nothing about GitHub.
    let mut heard = told(&x);
    heard.sort_by(|a, b| a.0.cmp(&b.0));
    assert_eq!(
        heard,
        [
            ("anna".into(), json!({ "v": v })),
            ("ben".into(), json!({ "v": v }))
        ]
    );
    let ws = Db(Arc::new(Pg::new(&x.url)))
        .query(
            "SELECT CAST(workspace_id AS text) FROM projects WHERE id = CAST(:id AS uuid)",
            &[("id", db::p(&x.project))],
        )
        .await
        .unwrap()
        .unwrap()
        .parse()
        .unwrap();
    x.live.github(ws).await.unwrap();
    assert!(told(&x).is_empty());
    let (_, seen) = look(&x.c.app, "GET", PATHS[0], t).await;
    assert!(seen.to_string().contains("Just now"), "not an old copy");

    // What a waiting tab asks never needs the database.
    let awake = x.c.app.clone();
    x.c.app = router(App {
        live: Some(x.live.clone()),
        ..base("postgres://nobody@127.0.0.1:1/none")
    });
    watch(&x, t, "anna-again").await;
    let (s, now) = look(&x.c.app, "GET", PATHS[2], t).await;
    assert_eq!((s, &now["version"]), (StatusCode::OK, &json!(v)));
    x.c.app = awake;

    // A ticket from just before the link is removed is no use after.
    let (_, late) = look(&x.c.app, "GET", PATHS[1], t).await;
    let one = format!("/api/shares/{}", link["id"].as_str().unwrap());
    x.c.call("DELETE", &one, None).await;
    assert!(
        !connect(&*x.live.store, late["ticket"].as_str().unwrap(), "late")
            .await
            .unwrap()
    );
    for path in PATHS {
        assert_eq!(
            look(&x.c.app, "GET", path, t).await.0,
            StatusCode::NOT_FOUND,
            "{path}"
        );
    }
    let gone = x.sent.gone.lock().unwrap().clone();
    assert!(gone.contains("anna") && gone.contains("anna-again") && !gone.contains("ben"));
    told(&x);
    x.c.call("PATCH", "/api/me", Some(json!({ "workStyle": "Solo" })))
        .await;
    let heard: Vec<_> = told(&x).into_iter().map(|(c, _)| c).collect();
    assert_eq!(heard, ["ben"], "the other link still works");
}

#[tokio::test]
async fn an_ended_link_shows_nothing() {
    let Some(x) = setup().await else { return };
    let link = x.link(json!({ "name": "Anna", "days": 1 })).await;
    x.sql(
        "UPDATE share_links SET expires_at = now() + interval '2 seconds' WHERE id = CAST(:id AS uuid)",
        link["id"].as_str().unwrap(),
    )
    .await;
    let t = secret(&link);
    watch(&x, t, "anna").await;
    assert_eq!(look(&x.c.app, "GET", PATHS[0], t).await.0, StatusCode::OK);
    tokio::time::sleep(std::time::Duration::from_secs(3)).await;
    for path in PATHS {
        assert_eq!(
            look(&x.c.app, "GET", path, t).await.0,
            StatusCode::NOT_FOUND,
            "{path}"
        );
    }
    x.c.call("PATCH", "/api/me", Some(json!({ "workStyle": "Solo" })))
        .await;
    assert!(told(&x).is_empty());
    assert!(x.sent.gone.lock().unwrap().contains("anna"));
}

#[tokio::test]
async fn a_link_ends_with_its_project() {
    let Some(x) = setup().await else { return };
    let link = x.link(json!({ "name": "Anna" })).await;
    let t = secret(&link);
    assert_eq!(look(&x.c.app, "GET", PATHS[0], t).await.0, StatusCode::OK);
    let (s, v) =
        x.c.call("DELETE", &format!("/api/projects/{}", x.project), None)
            .await;
    assert_eq!(s, StatusCode::NO_CONTENT, "{v}");
    assert_eq!(
        look(&x.c.app, "GET", PATHS[0], t).await.0,
        StatusCode::NOT_FOUND
    );
}
