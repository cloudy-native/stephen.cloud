//! Outputs worth finding again.
use super::*;

#[tokio::test]
async fn agents_edit_a_recorded_artifact() {
    let Some((c, token, sid)) = mcp_client().await else {
        return;
    };
    let made = call!(c, token, sid, "artifact", { "project": "TIDE", "name": "Draft build", "location": "/tmp/a.zip",
        "kind": "build", "description": "First", "expiresAt": "2027-02-01T00:00:00Z" });
    let a = call!(c, token, sid, "artifact_update", { "project": "TIDE", "artifact": "draft BUILD", "name": "Build 2",
        "status": "final", "milestone": "2.0.0" });
    assert_eq!(
        (&a["id"], &a["name"], &a["status"]),
        (&made["id"], &json!("Build 2"), &json!("final"))
    );
    assert!(a["milestoneId"].is_string(), "{a}");
    // What was left out stays.
    for k in ["location", "kind", "description", "expiresAt"] {
        assert_eq!(a[k], made[k], "{k}");
    }
    let a = call!(c, token, sid, "artifact_update", { "project": "TIDE", "artifact": made["id"], "description": "",
        "milestone": "", "expiresAt": "" });
    assert_eq!(a["description"], "");
    assert!(
        a["milestoneId"].is_null() && a["expiresAt"].is_null(),
        "{a}"
    );

    // Two with one name: only an id says which.
    call!(c, token, sid, "artifact", { "project": "TIDE", "name": "Build 2", "location": "/tmp/b.zip" });
    for (bad, why) in [
        (
            json!({ "project": "TIDE", "artifact": "Build 2", "name": "x" }),
            "several",
        ),
        (
            json!({ "project": "TIDE", "artifact": "Nothing", "name": "x" }),
            "no artifact",
        ),
        (
            json!({ "project": "TIDE", "artifact": made["id"] }),
            "say what to change",
        ),
        // Another project's artifact.
        (
            json!({ "project": "BOOK", "artifact": made["id"], "name": "x" }),
            "no artifact",
        ),
    ] {
        let (err, m) = tool(&c.app, &token, &sid, "artifact_update", bad.clone()).await;
        assert!(err && m.as_str().unwrap().contains(why), "{bad}: {m}");
    }
}
