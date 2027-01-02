//! A task's own dates and numbers (0035_fields.sql).
use super::*;

#[tokio::test]
async fn agents_set_sort_and_remove_fields() {
    let Some((c, token, sid)) = mcp_client().await else {
        return;
    };
    let call = async |name: &str, args: Value| tool(&c.app, &token, &sid, name, args).await;
    let mut keys = Vec::new();
    for (text, fields) in [
        ("One", json!({ "Stayed %": 9.5, "Uploaded": "2026-12-20" })),
        ("Two", json!({ "Stayed %": 41, "Uploaded": "2026-11-02" })),
        ("Three", json!({ "Stayed %": 100 })),
    ] {
        let (err, t) = call(
            "capture",
            json!({ "project": "TIDE", "text": text, "fields": fields }),
        )
        .await;
        assert!(!err, "{t}");
        assert_eq!(t["fields"], fields);
        keys.push(t["key"].as_str().unwrap().to_owned());
    }
    let sorted = async |args: Value| -> Vec<String> {
        let (err, r) = call("search", args).await;
        assert!(!err, "{r}");
        let items = r["items"].as_array().unwrap();
        assert_eq!(r["total"], items.len());
        items
            .iter()
            .map(|t| t["summary"].as_str().unwrap().to_owned())
            .collect()
    };
    // Numbers by size, not as text; names match in any case; tasks without the field are left out.
    assert_eq!(
        sorted(json!({ "sortBy": "stayed %" })).await,
        ["Three", "Two", "One"]
    );
    assert_eq!(
        sorted(json!({ "sortBy": "Stayed %", "ascending": true })).await,
        ["One", "Two", "Three"]
    );
    assert_eq!(
        sorted(json!({ "sortBy": "Uploaded" })).await,
        ["One", "Two"]
    );

    let (_, b) = call("checkin", json!({ "project": "TIDE" })).await;
    assert_eq!(
        b["fields"],
        json!([{ "name": "Stayed %", "type": "number" }, { "name": "Uploaded", "type": "date" }])
    );

    // Only the ones named change; the new spelling wins.
    let (err, t) = call(
        "update",
        json!({ "task": keys[0], "fields": { "uploaded": "2027-01-01", "Likes": 3 } }),
    )
    .await;
    assert!(!err, "{t}");
    assert_eq!(
        t["fields"],
        json!({ "Stayed %": 9.5, "uploaded": "2027-01-01", "Likes": 3 })
    );
    let (_, t) = call(
        "update",
        json!({ "task": keys[0], "fields": { "UPLOADED": null, "Likes": null } }),
    )
    .await;
    assert_eq!(t["fields"], json!({ "Stayed %": 9.5 }));

    let many: serde_json::Map<String, Value> =
        (0..21).map(|n| (format!("f{n}"), json!(n))).collect();
    for (bad, why) in [
        (json!({ "Uploaded": "last week" }), "must be a number"),
        (json!({ "Uploaded": "2026-02-30" }), "must be a number"),
        (json!({ "Stayed %": "41" }), "must be a number"),
        (json!({ "Stayed %": true }), "must be a number"),
        (json!({ "Big": 1e15 }), "too large"),
        (json!({ " ": 1 }), "1 to 50 characters"),
        (json!({ "x".repeat(51): 1 }), "1 to 50 characters"),
        (json!(many), "at most 20"),
        (json!(["a"]), "must be an object"),
    ] {
        let (err, m) = call("update", json!({ "task": keys[0], "fields": bad })).await;
        assert!(err && m.as_str().unwrap().contains(why), "{bad}: {m}");
    }
    let (err, _) = call(
        "capture",
        json!({ "text": "Idea", "kind": "spark", "fields": { "a": 1 } }),
    )
    .await;
    assert!(err);
}

#[tokio::test]
async fn fields_are_in_the_history_and_survive_a_delete() {
    let Some(c) = signed_in_empty().await else {
        return;
    };
    let (_, p) = c
        .call("POST", "/api/projects", Some(json!({ "name": "Videos" })))
        .await;
    let (s, i) = c
        .call(
            "POST",
            "/api/issues",
            Some(json!({ "projectId": p["id"], "summary": "Ep 1", "fields": { "Likes": 1 } })),
        )
        .await;
    assert_eq!(s, StatusCode::CREATED, "{i}");
    let path = format!("/api/issues/{}", i["id"].as_str().unwrap());
    let (s, saved) = c
        .call(
            "PATCH",
            &path,
            Some(json!({ "fields": { "Uploaded": "2026-12-20" } })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{saved}");
    let all = json!({ "Likes": 1, "Uploaded": "2026-12-20" });
    assert_eq!(saved["fields"], all);
    let (_, h) = c
        .call(
            "GET",
            &format!("/api/changes?issue={}", i["id"].as_str().unwrap()),
            None,
        )
        .await;
    assert_eq!(
        h["changes"][0]["fields"],
        json!([{ "field": "fields", "from": { "Likes": 1 }, "to": all }])
    );
    let (s, _) = c.call("DELETE", &path, None).await;
    assert!(s.is_success());
    let (s, back) = c.call("PUT", &path, Some(saved.clone())).await;
    assert!(s.is_success(), "{back}");
    assert_eq!(back["fields"], all);
}
