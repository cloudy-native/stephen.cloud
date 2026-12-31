//! Tools for outputs worth finding again.
use super::*;

pub fn artifact_tool() -> Value {
    tool(
        "artifact",
        "Record artifact",
        "Record an output worth finding again: a build, release, doc, video, image, site, dataset or model.",
        json!({
            "task": task_arg(),
            "project": project_arg(),
            "name": s("Name"),
            "kind": { "type": "string", "enum": ["build", "release", "doc", "video", "image", "site", "dataset", "model", "other"] },
            "location": s("Path or URL"),
            "description": s("One line"),
            "status": { "type": "string", "enum": ["draft", "final", "published", "superseded"] },
            "milestone": s("Milestone name; its task's milestone when left out"),
            "expiresAt": s("ISO time, e.g. when CI artifacts are deleted"),
        }),
        &["name", "location"],
        false,
    )
}

pub async fn artifact(app: &App, call: &Call, a: &Value) -> db::Result<Value> {
    let db = &app.db;
    let ctx = call.ctx;
    let mut b = json!({ "name": need(a, "name")?, "location": need(a, "location")?,
                "kind": arg(a, "kind").unwrap_or("other"), "description": arg(a, "description").unwrap_or(""),
                "status": arg(a, "status").unwrap_or("draft"), "sessionId": call.session });
    let project = if let Some(t) = arg(a, "task") {
        let id = pivot::resolve_issue(db, ctx, t).await?;
        b["issueId"] = json!(id);
        let t = pivot::issue_detail(db, ctx, id).await?;
        // It came out of the milestone its task is in, unless told otherwise.
        b["milestoneId"] = t["milestoneId"].clone();
        t["projectId"]
            .as_str()
            .and_then(|s| s.parse::<Uuid>().ok())
            .ok_or(Error::NotFound)?
    } else if arg(a, "project").is_some() {
        project_of(app, call, a).await?
    } else {
        return Err(Error::BadRequest(
            "give the task or project it belongs to".into(),
        ));
    };
    b["projectId"] = json!(project);
    if let Some(m) = arg(a, "milestone") {
        b["milestoneId"] = json!(pivot::resolve_milestone(db, ctx, project, m).await?.0);
    }
    if let Some(e) = arg(a, "expiresAt") {
        b["expiresAt"] = json!(e);
    }
    pivot::create_artifact(db, ctx, &b).await
}

pub fn artifact_update_tool() -> Value {
    tool(
        "artifact_update",
        "Update artifact",
        "Change a recorded artifact: its name, location, kind, description, status, milestone or expiry. Only the fields given change.",
        json!({
            "project": project_arg(),
            "artifact": s("Artifact id or its name now"),
            "name": s("New name"),
            "kind": { "type": "string", "enum": ["build", "release", "doc", "video", "image", "site", "dataset", "model", "other"] },
            "location": s("Path or URL"),
            "description": s("One line; empty to clear"),
            "status": { "type": "string", "enum": ["draft", "final", "published", "superseded"] },
            "milestone": s("Milestone name (created if new); empty to clear"),
            "expiresAt": s("ISO time; empty to clear"),
        }),
        &["project", "artifact"],
        false,
    )
}

pub async fn artifact_update(app: &App, call: &Call, a: &Value) -> db::Result<Value> {
    let db = &app.db;
    let ctx = call.ctx;
    let project = project_of(app, call, a).await?;
    let id = pivot::resolve_artifact(db, ctx, project, need(a, "artifact")?).await?;
    let mut p = Map::new();
    for k in ["name", "kind", "location", "status"] {
        if let Some(v) = arg(a, k) {
            p.insert(k.into(), json!(v));
        }
    }
    let text = |k: &str| a.get(k).and_then(Value::as_str).map(str::trim);
    if let Some(d) = text("description") {
        p.insert("description".into(), json!(d));
    }
    if let Some(e) = text("expiresAt") {
        let v = if e.is_empty() { Value::Null } else { json!(e) };
        p.insert("expiresAt".into(), v);
    }
    let milestone = text("milestone");
    if p.is_empty() && milestone.is_none() {
        return Err(Error::BadRequest(
            "say what to change: name, kind, location, description, status, milestone or expiresAt"
                .into(),
        ));
    }
    let mut new_milestone = None;
    if let Some(m) = milestone {
        let v = if m.is_empty() {
            Value::Null
        } else {
            let (mid, made) = pivot::resolve_milestone(db, ctx, project, m).await?;
            new_milestone = made.then_some(m);
            json!(mid)
        };
        p.insert("milestoneId".into(), v);
    }
    let saved = pivot::update_artifact(db, ctx, id, &Value::Object(p)).await?;
    Ok(noting_milestone(saved, new_milestone))
}

pub fn artifact_remove_tool() -> Value {
    destructive(
        "artifact_remove",
        "Remove artifact",
        "Forget a recorded artifact (the file itself is not touched).",
        json!({ "project": project_arg(), "artifact": s("Artifact id or name") }),
        &["project", "artifact"],
    )
}

pub async fn artifact_remove(app: &App, call: &Call, a: &Value) -> db::Result<Value> {
    let db = &app.db;
    let ctx = call.ctx;
    let id = project_of(app, call, a).await?;
    pivot::remove_artifact(db, ctx, id, need(a, "artifact")?).await?;
    Ok(json!({ "ok": true }))
}
