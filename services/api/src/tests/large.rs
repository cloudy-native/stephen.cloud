//! Workspaces whose data is more than the Data API returns for one statement (1 MiB, which `db::pg` enforces too).
use super::*;

/// Characters of one to four bytes, and quotes and line breaks, which JSON escapes.
const MIXED: &str = "Plain \"quoted\" \\ é ไทย 🚀\n";

/// `n` tasks in one new project, each with a description of about `chars` characters.
async fn big_project(c: &Client, n: usize, chars: usize) -> (Value, String) {
    let (s, p) = c
        .call("POST", "/api/projects", Some(json!({ "name": "Big" })))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{p}");
    let text = MIXED.repeat(chars / MIXED.chars().count());
    for i in 0..n {
        let body =
            json!({ "projectId": p["id"], "summary": format!("Task {i}"), "description": text });
        let (s, b) = c.call("POST", "/api/issues", Some(body)).await;
        assert_eq!(s, StatusCode::CREATED, "{b}");
    }
    (p["id"].clone(), text)
}

fn all_there(tasks: &Value, n: usize, text: &str) {
    let tasks = tasks.as_array().unwrap();
    assert_eq!(tasks.len(), n);
    for (i, t) in tasks.iter().enumerate() {
        assert_eq!(t["summary"], format!("Task {i}"));
        assert!(t["description"] == text, "task {i} came back changed");
    }
}

#[tokio::test]
async fn a_workspace_over_1_mib_loads_whole() {
    let Some(c) = signed_in_empty().await else {
        return;
    };
    let (_, text) = big_project(&c, 30, 60_000).await;
    let (s, snap) = c.call("GET", "/api/snapshot", None).await;
    assert_eq!(s, StatusCode::OK, "{}", snap["message"]);
    assert!(snap.to_string().len() > 2 * 1024 * 1024);
    all_there(&snap["issues"], 30, &text);
}

#[tokio::test]
async fn a_shared_project_over_1_mib_loads_whole() {
    let Some(c) = signed_in_empty().await else {
        return;
    };
    let (project, text) = big_project(&c, 30, 60_000).await;
    let path = format!("/api/projects/{}/shares", project.as_str().unwrap());
    let (s, link) = c
        .call("POST", &path, Some(json!({ "name": "Reader" })))
        .await;
    assert_eq!(s, StatusCode::CREATED, "{link}");
    let token = link["token"].as_str().unwrap();
    let (s, v) = super::shares::look(&c.app, "GET", "/api/shared/project", token).await;
    assert_eq!(s, StatusCode::OK, "{}", v["message"]);
    all_there(&v["tasks"], 30, &text);
}

/// A browser asks for gzip, and the Lambda sends it as base64, which has to stay under the 6 MB it may return.
#[tokio::test]
async fn a_snapshot_is_zipped_for_a_browser() {
    let Some(c) = signed_in().await else { return };
    let (_, plain) = c.call("GET", "/api/snapshot", None).await;
    let req = Request::get("/api/snapshot")
        .header("accept-encoding", "gzip, deflate, br")
        .extension(c.who.clone().unwrap())
        .body(Body::empty())
        .unwrap();
    let res = c.app.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers()["content-encoding"], "gzip");
    let body = lambda_http::IntoResponse::into_response(res)
        .await
        .into_body();
    let lambda_http::Body::Binary(zipped) = body else {
        panic!("sent as text")
    };
    assert!(zipped.starts_with(&[0x1f, 0x8b]));
    assert!(zipped.len() * 2 < plain.to_string().len());
}
