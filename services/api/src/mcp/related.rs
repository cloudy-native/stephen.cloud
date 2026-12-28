//! A preferred sequence, independent of hard prerequisites.
use super::*;

pub fn fast_follow_tool() -> Value {
    tool(
        "fast_follow",
        "Fast follow",
        "Suggest doing task after another ticket in the same project. Does not block, start or change ownership. Use on: false to remove.",
        json!({"task": task_arg(), "after":s("Earlier task key"),"on":{"type":"boolean"}}),
        &["task", "after"],
        false,
    )
}

pub async fn fast_follow(app: &App, call: &Call, a: &Value) -> db::Result<Value> {
    let task = task_of(app, call, a).await?;
    let after = pivot::resolve_issue(&app.db, call.ctx, need(a, "after")?).await?;
    let on = match a.get("on") {
        None => true,
        Some(Value::Bool(v)) => *v,
        _ => return Err(Error::BadRequest("on must be a boolean".into())),
    };
    pivot::set_fast_follow(&app.db, call.ctx, after, task, on).await?;
    Ok(json!({"ok":true}))
}
