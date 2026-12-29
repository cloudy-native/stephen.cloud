//! Tools for the day: what's next, today's plan, the standup.
use super::*;

pub fn whats_next_tool() -> Value {
    tool(
        "whats_next",
        "What's next",
        "Ready tasks, ranked: today's plan first, then high priority, then those whose milestone is late or due within 7 days, then rank. Each names its open milestone and when that is due. One project or all active ones. Tasks blocked by another task or a build are left out; blocked counts them. Check related tickets and their evidence before proposing shared work.",
        json!({ "project": project_arg(), "limit": { "type": "integer", "minimum": 1, "maximum": 50 } }),
        &[],
        true,
    )
}

pub async fn whats_next(app: &App, call: &Call, a: &Value) -> db::Result<Value> {
    let db = &app.db;
    let ctx = call.ctx;
    let project = match arg(a, "project") {
        Some(p) => Some(pivot::resolve_project(db, ctx, p).await?),
        None => None,
    };
    let limit = a["limit"].as_i64().unwrap_or(10);
    let list = pivot::whats_next(db, ctx, project, limit).await?;
    Ok(with_related(app, call, list).await)
}

pub fn plan_day_tool() -> Value {
    tool(
        "plan_day",
        "Plan the day",
        "Read today’s Must and Stretch with carry-overs, related tickets and saved handoffs, or change the plan. To change single tasks use add and remove: they leave the rest alone. To replace or reorder the whole plan send items with the version you read; if the plan changed since, nothing is saved and the error has the current plan. removed in the reply lists what a write took off.",
        json!({
            "day": s("YYYY-MM-DD; default today in the human's time zone"),
            "add": plan_items("Tasks to put last on the plan, or to move to another slot"),
            "remove": { "type": "array", "items": s("Task key"), "description": "Tasks to take off the plan" },
            "items": plan_items("The whole plan in order; it replaces what is there"),
            "version": s("With items: the version from your last read of this day. Needed when items leaves out a planned task"),
        }),
        &[],
        false,
    )
}

pub async fn plan_day(app: &App, call: &Call, a: &Value) -> db::Result<Value> {
    let db = &app.db;
    let ctx = call.ctx;
    let day = arg(a, "day");
    let list = |name: &str| a.get(name).and_then(Value::as_array);
    let (items, add, remove) = (list("items"), list("add"), list("remove"));
    if let Some(items) = items {
        if add.is_some() || remove.is_some() {
            return Err(Error::BadRequest(
                "send items for the whole plan, or add and remove for single tasks, not both"
                    .into(),
            ));
        }
        let items = resolve_plan(app, call, items).await?;
        return pivot::replace_day_plan(db, ctx, day, &items, arg(a, "version")).await;
    }
    if add.is_none() && remove.is_none() {
        return Ok(with_related(app, call, pivot::day_plan(db, ctx, day).await?).await);
    }
    let add = resolve_plan(app, call, add.map_or(&[], Vec::as_slice)).await?;
    let mut gone = Vec::new();
    for key in remove.into_iter().flatten() {
        let key = key
            .as_str()
            .ok_or_else(|| Error::BadRequest("remove takes task keys".into()))?;
        gone.push(pivot::resolve_issue(db, ctx, key).await?);
    }
    pivot::change_day_plan(db, ctx, day, &add, &gone, true).await
}

fn plan_items(description: &str) -> Value {
    json!({ "type": "array", "description": description, "items": { "type": "object", "properties": {
        "task": s("Task key"), "slot": { "type": "string", "enum": ["must", "stretch"] } }, "required": ["task"] } })
}

pub fn standup_tool() -> Value {
    tool(
        "standup",
        "Standup",
        "The daily standup: how the human likes to work, what needs them, today's plan, the Doing tasks with their quiet days and PRs, active projects (checkin has their briefs), their open milestones with progress, and a recommendation for each milestone that is late, due within a week or finished but still open, and each project idle past its own window or due to wake. With GitHub connected, prStatus says how each PR stands (state, checks, unresolved review threads) and reviews lists open PRs that wait for the human.",
        json!({ "day": s("YYYY-MM-DD") }),
        &[],
        true,
    )
}

pub async fn standup(app: &App, call: &Call, a: &Value) -> db::Result<Value> {
    let db = &app.db;
    let ctx = call.ctx;
    crate::github::catch_up(app, ctx.ws).await;
    let mut s = pivot::standup(db, ctx, arg(a, "day")).await?;
    s["human"] = repo::how_i_work(db, ctx).await?;
    Ok(s)
}

pub async fn resolve_plan(app: &App, call: &Call, items: &[Value]) -> db::Result<Value> {
    let mut out = Vec::new();
    for it in items {
        let key = it["task"]
            .as_str()
            .ok_or_else(|| Error::BadRequest("each item needs a task".into()))?;
        let id = pivot::resolve_issue(&app.db, call.ctx, key).await?;
        let mut item = json!({ "issueId": id });
        if let Some(slot) = it["slot"].as_str() {
            item["slot"] = json!(slot);
        }
        out.push(item);
    }
    Ok(Value::Array(out))
}

pub async fn tomorrow(app: &App, call: &Call) -> db::Result<String> {
    let today = pivot::day_plan(&app.db, call.ctx, None).await?;
    let day = today["day"].as_str().unwrap_or("");
    let d = day
        .split('-')
        .map(|x| x.parse::<i64>().unwrap_or(0))
        .collect::<Vec<_>>();
    if d.len() != 3 {
        return Err(Error::Other("bad day".into()));
    }
    Ok(next_day(d[0], d[1], d[2]))
}

/// The calendar day after y-m-d (proleptic Gregorian).
pub fn next_day(y: i64, m: i64, d: i64) -> String {
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let days = [
        31,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    let (mut y, mut m, mut d) = (y, m, d + 1);
    if d > days[(m - 1) as usize] {
        d = 1;
        m += 1;
        if m > 12 {
            m = 1;
            y += 1;
        }
    }
    format!("{y:04}-{m:02}-{d:02}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn next_days() {
        assert_eq!(next_day(2026, 12, 31), "2027-01-01");
        assert_eq!(next_day(2028, 2, 28), "2028-02-29");
        assert_eq!(next_day(2026, 2, 28), "2026-03-01");
    }
}

async fn with_related(app: &App, call: &Call, mut list: Value) -> Value {
    let keys: Vec<_> = list["items"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|i| i["key"].as_str())
        .collect();
    if keys.is_empty() {
        return list;
    }
    let found = tokio::time::timeout(
        std::time::Duration::from_secs(3),
        pivot::related(&app.db, call.ctx, &keys),
    )
    .await;
    match found {
        Ok(Ok(mut map)) => {
            for item in list["items"].as_array_mut().into_iter().flatten() {
                let key = item["key"].as_str().unwrap_or("");
                let related = map
                    .as_object_mut()
                    .and_then(|m| m.remove(key))
                    .unwrap_or_else(|| json!([]));
                item["related"] = related;
            }
        }
        _ => {
            tracing::warn!("related ticket lookup incomplete");
            list["relatedIncomplete"] = json!(true);
        }
    }
    list
}
