//! Files on notes and as evidence: what a client gets to upload and open, whose they are, and the plan's limits.
use super::*;
use crate::attachments::Files;
use aws_sdk_s3::config::{BehaviorVersion, Credentials, Region};

/// A bucket that addresses can be signed for, and nothing else.
pub(super) fn bucket() -> Option<Files> {
    let conf = aws_sdk_s3::Config::builder()
        .behavior_version(BehaviorVersion::latest())
        .region(Region::new("eu-west-1"))
        .credentials_provider(Credentials::for_tests())
        .build();
    Some(Files {
        s3: aws_sdk_s3::Client::from_conf(conf),
        bucket: "files".into(),
    })
}

/// A client and one of its tasks.
async fn setup() -> Option<(Client, String)> {
    let mut c = signed_in_empty().await?;
    c.app = router(App {
        files: bucket(),
        ..base(&std::env::var("PIVOT_TEST_PG").unwrap())
    });
    let (_, p) = c
        .call("POST", "/api/projects", Some(json!({ "name": "Files" })))
        .await;
    let task = new_task(&c, &p).await;
    Some((c, task))
}

async fn new_task(c: &Client, project: &Value) -> String {
    let body = json!({ "projectId": project["id"], "summary": "Has files", "doneWhen": [{ "text": "Looks right", "evidence": null }] });
    let (s, t) = c.call("POST", "/api/issues", Some(body)).await;
    assert_eq!(s, StatusCode::CREATED, "{t}");
    t["id"].as_str().unwrap().to_owned()
}

async fn upload(c: &Client, task: &str, name: &str, size: i64) -> (StatusCode, Value) {
    let body = json!({ "name": name, "type": "image/png", "size": size });
    c.call("POST", &format!("/api/issues/{task}/files"), Some(body))
        .await
}

async fn uploaded(c: &Client, task: &str, name: &str) -> String {
    let (s, v) = upload(c, task, name, 1000).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");
    v["file"]["id"].as_str().unwrap().to_owned()
}

async fn detail(c: &Client, task: &str) -> Value {
    c.call("GET", &format!("/api/issues/{task}/detail"), None)
        .await
        .1
}

async fn sql(sql: &str, id: &str) -> Option<String> {
    let url = std::env::var("PIVOT_TEST_PG").unwrap();
    Db(Arc::new(Pg::new(&url)))
        .query(sql, &[("id", db::p(id))])
        .await
        .unwrap()
}

async fn exists(id: &str) -> bool {
    sql(
        "SELECT CAST(count(*) AS text) FROM attachments WHERE id = CAST(:id AS uuid)",
        id,
    )
    .await
    .as_deref()
        == Some("1")
}

#[tokio::test]
async fn a_note_carries_files_and_they_come_off_and_back() {
    let Some((c, task)) = setup().await else {
        return;
    };
    let (_, v) = upload(&c, &task, "../shot 1.png", 1000).await;
    assert_eq!(v["file"]["name"], "shot 1.png");
    let id = v["file"]["id"].as_str().unwrap();
    let url = v["upload"]["url"].as_str().unwrap();
    assert!(
        url.starts_with("https://files.s3.eu-west-1.amazonaws.com/"),
        "{url}"
    );
    // The size and type are part of the signature, so S3 takes this file and no other.
    let signed = url
        .split('&')
        .find(|p| p.contains("X-Amz-SignedHeaders"))
        .unwrap();
    assert!(
        signed.contains("content-length") && signed.contains("content-type"),
        "{signed}"
    );
    assert_eq!(detail(&c, &task).await["files"], json!([]), "not used yet");

    let path = format!("/api/issues/{task}/comments");
    let (s, note) = c.call("POST", &path, Some(json!({ "files": [id] }))).await;
    assert_eq!(s, StatusCode::CREATED, "{note}");
    assert_eq!(note["body"], "Attached shot 1.png");
    let d = detail(&c, &task).await;
    assert_eq!(d["files"][0]["commentId"], note["id"]);

    // On a note already, so not for another one.
    let (s, _) = c
        .call("POST", &path, Some(json!({ "body": "x", "files": [id] })))
        .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let (s, v) = c.call("GET", &format!("/api/files/{id}"), None).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert!(v["url"].as_str().unwrap().contains("inline"), "{v}");
    // What the file's own page shows.
    assert_eq!(
        (&v["name"], &v["issueId"]),
        (&json!("shot 1.png"), &json!(task))
    );

    let file = format!("/api/files/{id}");
    for (to, shown) in [(json!(null), 0), (note["id"].clone(), 1)] {
        let (s, v) = c
            .call("PATCH", &file, Some(json!({ "commentId": to })))
            .await;
        assert_eq!(s, StatusCode::OK, "{v}");
        assert_eq!(
            detail(&c, &task).await["files"].as_array().unwrap().len(),
            shown
        );
    }
    let (_, h) = c
        .call("GET", &format!("/api/changes?issue={task}"), None)
        .await;
    let seen: Vec<&str> = h["changes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|x| x["kind"] == "file")
        .map(|x| x["action"].as_str().unwrap())
        .collect();
    assert_eq!(seen, ["created", "deleted"], "newest first");
}

#[tokio::test]
async fn only_pictures_open_in_place() {
    let Some((c, task)) = setup().await else {
        return;
    };
    for (kind, how) in [
        ("image/svg+xml", "attachment"),
        ("text/html", "attachment"),
        ("image/webp", "inline"),
    ] {
        let body = json!({ "name": "a", "type": kind, "size": 5 });
        let (_, v) = c
            .call("POST", &format!("/api/issues/{task}/files"), Some(body))
            .await;
        let path = format!("/api/files/{}", v["file"]["id"].as_str().unwrap());
        let (_, v) = c.call("GET", &path, None).await;
        let url = v["url"].as_str().unwrap();
        assert!(
            url.contains(&format!("response-content-disposition={how}")),
            "{kind}: {url}"
        );
    }
}

#[tokio::test]
async fn another_workspace_gets_nothing() {
    let (Some((a, task)), Some((b, theirs))) = (setup().await, setup().await) else {
        return;
    };
    let id = uploaded(&a, &task, "private.png").await;
    let none = StatusCode::NOT_FOUND;
    assert_eq!(
        b.call("GET", &format!("/api/files/{id}"), None).await.0,
        none
    );
    assert_eq!(upload(&b, &task, "x.png", 5).await.0, none);
    let off = Some(json!({ "commentId": null }));
    assert_eq!(
        b.call("PATCH", &format!("/api/files/{id}"), off).await.0,
        none
    );
    let note = Some(json!({ "body": "mine now", "files": [id] }));
    let (s, _) = b
        .call("POST", &format!("/api/issues/{theirs}/comments"), note)
        .await;
    assert_eq!(s, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn a_free_workspace_has_100_mb_and_10_a_file() {
    let Some((c, task)) = setup().await else {
        return;
    };
    const MB: i64 = 1024 * 1024;
    let (s, e) = upload(&c, &task, "big.png", 100 * MB + 1).await;
    assert_eq!(s, StatusCode::FORBIDDEN, "on any plan: {e}");
    assert_eq!(
        upload(&c, &task, "empty.png", 0).await.0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        upload(&c, &task, "a/..", 5).await.0,
        StatusCode::BAD_REQUEST
    );

    sql("UPDATE workspaces SET plan = 'free' WHERE id = (SELECT workspace_id FROM issues WHERE id = CAST(:id AS uuid))", &task).await;
    let (s, e) = upload(&c, &task, "big.png", 10 * MB + 1).await;
    assert_eq!(
        (s, e["message"].as_str()),
        (StatusCode::FORBIDDEN, Some("A file can be up to 10 MB."))
    );
    // Together, as a drop of many files would.
    let many = (0..12).map(|_| upload(&c, &task, "full.png", 10 * MB));
    let got = futures_util::future::join_all(many).await;
    let fit = got
        .iter()
        .filter(|(s, _)| *s == StatusCode::CREATED)
        .count();
    assert_eq!(fit, 10);
    let (_, e) = upload(&c, &task, "one more.png", 1).await;
    assert!(e["message"].as_str().unwrap().contains("100 MB"), "{e}");
}

/// One test, because a sweep covers every workspace.
#[tokio::test]
async fn the_sweep_forgets_what_nothing_uses() {
    let Some((c, task)) = setup().await else {
        return;
    };
    let mut ids = Vec::new();
    for name in ["note", "evidence", "loose", "fresh"] {
        ids.push(uploaded(&c, &task, name).await);
    }
    let [note, evidence, loose, fresh] = &ids[..] else {
        unreachable!()
    };
    let path = format!("/api/issues/{task}");
    c.call(
        "POST",
        &format!("{path}/comments"),
        Some(json!({ "body": "see", "files": [note] })),
    )
    .await;
    let check = json!([{ "text": "Looks right", "evidence": "shot.png", "files": [evidence] }]);
    let (s, v) = c
        .call("PATCH", &path, Some(json!({ "doneWhen": check })))
        .await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        detail(&c, &task).await["files"].as_array().unwrap().len(),
        2
    );

    let age = "UPDATE attachments SET created_at = now() - interval '2 days' WHERE id = CAST(:id AS uuid)";
    for id in [note, evidence, loose] {
        sql(age, id).await;
    }
    let db = Db(Arc::new(Pg::new(std::env::var("PIVOT_TEST_PG").unwrap())));
    let left = async || {
        db::pivot::forget_attachments(&db).await.unwrap();
        let mut left = Vec::new();
        for id in &ids {
            left.push(exists(id).await);
        }
        left
    };
    assert_eq!(left().await, [true, true, false, true]);

    // In the trash, and back out of it with its files.
    c.call("DELETE", &path, None).await;
    assert_eq!(left().await, [true, true, false, true]);
    let (s, v) = c.call("PUT", &path, Some(json!({ "id": task }))).await;
    assert_eq!(s, StatusCode::OK, "{v}");
    assert_eq!(
        detail(&c, &task).await["files"].as_array().unwrap().len(),
        2
    );

    // A deleted project leaves nothing behind.
    let project = detail(&c, &task).await["projectId"]
        .as_str()
        .unwrap()
        .to_owned();
    c.call("DELETE", &format!("/api/projects/{project}"), None)
        .await;
    assert_eq!(left().await, [false, false, false, true]);

    let ws = "0000/";
    let keys = [format!("{ws}{fresh}"), format!("{ws}{loose}")];
    let mut strays = db::pivot::stray_keys(&db, &keys).await.unwrap();
    strays.sort_by_key(|k| *k != keys[0]);
    assert_eq!(strays, keys, "a key is a workspace's and a file's");
}

#[tokio::test]
async fn an_agent_attaches_and_opens_files() {
    let Some((mut c, token, sid)) = mcp_client().await else {
        return;
    };
    c.app = router(App {
        files: bucket(),
        ..base(&std::env::var("PIVOT_TEST_PG").unwrap())
    });
    let call = |name: &'static str, args: Value| {
        let (app, token, sid) = (c.app.clone(), token.clone(), sid.clone());
        async move { tool(&app, &token, &sid, name, args).await }
    };
    let (err, t) = call(
        "capture",
        json!({ "text": "Has files", "project": "TIDE", "doneWhen": ["Looks right", "Sounds right"] }),
    )
    .await;
    assert!(!err, "{t}");
    let task = t["key"].clone();
    let shot = json!({ "task": task, "name": "shot.png", "type": "image/png", "size": 1000 });
    let mut ids = Vec::new();
    for _ in 0..3 {
        let (err, v) = call("attach", shot.clone()).await;
        assert!(!err, "{v}");
        assert!(
            v["upload"]["url"]
                .as_str()
                .unwrap()
                .contains("X-Amz-Signature"),
            "{v}"
        );
        assert_eq!(v["upload"]["headers"]["content-type"], "image/png");
        ids.push(v["file"]["id"].clone());
    }
    let mut none = shot.clone();
    none["size"] = json!(0);
    assert!(call("attach", none).await.0);

    let (err, logged) = call("log", json!({ "task": task, "files": [ids[0]] })).await;
    assert!(!err, "{logged}");
    // Words can come with files, or be left to them. One bad check changes nothing.
    let evidence = json!([{ "check": "1", "files": [ids[1]] },
        { "check": "2", "evidence": "listened to it", "files": [ids[2]] }]);
    for bad in [
        json!([ids[0]]),
        json!(["nope"]),
        json!([Uuid::new_v4()]),
        json!("x"),
    ] {
        let one = json!({ "task": task, "evidence": [{ "check": "1", "files": bad }] });
        let (err, v) = call("verify", one).await;
        assert!(err, "{bad}: {v}");
    }
    let done = json!({ "task": task, "evidence": evidence, "close": true });
    let (err, v) = call("verify", done).await;
    assert!(!err, "{v}");

    let (_, d) = call("get", json!({ "task": task })).await;
    assert_eq!(d["status"], "done");
    assert_eq!(
        d["doneWhen"],
        json!([{ "text": "Looks right", "evidence": "shot.png", "files": [ids[1]] },
            { "text": "Sounds right", "evidence": "listened to it", "files": [ids[2]] }])
    );
    assert_eq!(d["files"].as_array().unwrap().len(), 3);
    let on_log = d["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["id"] == ids[0]);
    assert_eq!(on_log.unwrap()["commentId"], logged["logged"]);

    // Looking needs no more than a read-only token; attaching does.
    let viewer = Some(json!({ "name": "viewer", "scope": "read" }));
    let (_, ro) = c.call("POST", "/api/tokens", viewer).await;
    let ro = ro["token"].as_str().unwrap();
    let (err, v) = tool(&c.app, ro, &sid, "open_file", json!({ "file": ids[0] })).await;
    assert!(!err, "{v}");
    assert_eq!(v["name"], "shot.png");
    let page = v["page"].as_str().unwrap();
    assert!(
        page.ends_with(&format!("/files/{}/shot.png", ids[0].as_str().unwrap())),
        "{page}"
    );
    assert!(
        v["url"].as_str().unwrap().contains("X-Amz-Signature"),
        "{v}"
    );
    let (err, v) = tool(&c.app, ro, &sid, "attach", shot).await;
    assert!(err && v.as_str().unwrap().contains("read-only"), "{v}");
}
