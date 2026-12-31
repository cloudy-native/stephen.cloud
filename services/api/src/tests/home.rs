//! Today, the standup and what is next.
use super::*;

#[tokio::test]
async fn today_carries_over() {
    let Some(c) = signed_in().await else { return };
    let (_, snap) = c.call("GET", "/api/snapshot", None).await;
    let ready: Vec<_> = snap["issues"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|i| i["status"] == "ready")
        .take(2)
        .map(|i| i["id"].clone())
        .collect();
    let (s, plan) = c
        .call(
            "PUT",
            "/api/today",
            Some(json!({ "day": "2031-03-01", "items": [
                { "issueId": ready[0], "slot": "must" }, { "issueId": ready[1], "slot": "stretch" }] })),
        )
        .await;
    assert_eq!(s, StatusCode::OK, "{plan}");
    assert_eq!(plan["items"].as_array().unwrap().len(), 2);
    // The next day starts with both, carried once.
    let (_, next) = c.call("GET", "/api/today?day=2031-03-02", None).await;
    assert_eq!(next["items"].as_array().unwrap().len(), 2, "{next}");
    assert_eq!(next["items"][0]["carried"], 1);
    // A day already planned is left alone.
    let (_, again) = c.call("GET", "/api/today?day=2031-03-02", None).await;
    assert_eq!(again["items"][0]["carried"], 1);

    let (s, _) = c
        .call(
            "PATCH",
            "/api/me",
            Some(json!({ "timeZone": "Asia/Bangkok" })),
        )
        .await;
    assert_eq!(s, StatusCode::OK);
    let (_, snap) = c.call("GET", "/api/snapshot", None).await;
    assert_eq!(snap["users"][0]["timeZone"], "Asia/Bangkok");
}

#[tokio::test]
async fn mcp_hides_shelved_projects_from_the_standup() {
    let Some((c, token, sid)) = mcp_client().await else {
        return;
    };
    let call = |name: &'static str, args: Value| {
        let (app, token, sid) = (c.app.clone(), token.clone(), sid.clone());
        async move { tool(&app, &token, &sid, name, args).await }
    };
    let (_, tide) = call("search", json!({ "project": "TIDE", "status": ["ready"] })).await;
    let (_, book) = call("search", json!({ "project": "BOOK", "status": ["ready"] })).await;
    let (t, b) = (
        keys(&tide["items"])[0].clone(),
        keys(&book["items"])[0].clone(),
    );
    let (_, plan) = call("plan_day", json!({})).await;
    let (err, r) = call(
        "plan_day",
        json!({ "items": [{ "task": t }, { "task": b }], "version": plan["version"] }),
    )
    .await;
    assert!(!err, "{r}");

    let (_, st) = call("standup", json!({})).await;
    assert!(
        st["needsYou"]
            .as_array()
            .unwrap()
            .iter()
            .any(|x| x["key"].as_str().unwrap().starts_with("TIDE-"))
    );
    assert!(keys(&st["today"]["items"]).contains(&t), "{st}");

    let (err, r) = call(
        "project_stage",
        json!({ "project": "TIDE", "stage": "abandoned", "note": "lost interest" }),
    )
    .await;
    assert!(!err, "{r}");
    let (_, st) = call("standup", json!({})).await;
    for list in [&st["needsYou"], &st["verify"], &st["today"]["items"]] {
        assert!(!keys(list).iter().any(|k| k.starts_with("TIDE-")), "{list}");
    }
    assert_eq!(keys(&st["today"]["items"]), vec![b.clone()]);
    // The needs-you resource reads the same list.
    let (_, _, r) = mcp(
        &c.app,
        &token,
        Some(&sid),
        json!({ "jsonrpc": "2.0", "id": 9,
        "method": "resources/read", "params": { "uri": "stephen://needs-you" } }),
    )
    .await;
    assert!(
        !r["result"]["contents"][0]["text"]
            .as_str()
            .unwrap()
            .contains("TIDE-"),
        "{r}"
    );
    // Reviving it brings them back.
    call(
        "project_stage",
        json!({ "project": "TIDE", "stage": "building" }),
    )
    .await;
    let (_, st) = call("standup", json!({})).await;
    assert!(keys(&st["today"]["items"]).contains(&t));
}

#[tokio::test]
async fn ready_work_is_free_to_start_and_in_one_order() {
    let Some((c, token, sid)) = mcp_client().await else {
        return;
    };
    let p = call!(c, token, sid, "capture", { "text": "Order", "kind": "spark" })["spark"]["key"]
        .clone();
    call!(c, token, sid, "project_stage", { "project": p, "stage": "building" });
    let low = call!(c, token, sid, "capture", { "project": p, "text": "Plain" })["key"].clone();
    let urgent = call!(c, token, sid, "capture", { "project": p, "text": "Urgent", "priority": "high" })["key"].clone();
    call!(c, token, sid, "capture", { "project": p, "text": "Newest, waits", "priority": "highest", "blockedBy": [low] });
    let top =
        call!(c, token, sid, "capture", { "project": p, "text": "Top of the list" })["key"].clone();
    let want = [&urgent, &top, &low].map(|k| k.as_str().unwrap().to_owned());

    let n = call!(c, token, sid, "whats_next", { "project": p });
    assert_eq!(keys(&n["items"]), want);
    assert_eq!(n["blocked"], 1);
    let b = call!(c, token, sid, "checkin", { "project": p });
    assert_eq!(keys(&b["next"]), want);
    assert_eq!(b["blocked"], 1);
    // The blocker is done: the task is free.
    call!(c, token, sid, "done", { "task": low });
    let n = call!(c, token, sid, "whats_next", { "project": p });
    assert_eq!(
        (n["items"].as_array().unwrap().len(), &n["blocked"]),
        (3, &json!(0))
    );
    // Checking in to a paused project still shows its work; the list across projects doesn't.
    call!(c, token, sid, "project_stage", { "project": p, "stage": "paused", "note": "later" });
    assert_eq!(
        call!(c, token, sid, "checkin", { "project": p })["next"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    assert_eq!(
        call!(c, token, sid, "whats_next", { "project": p })["items"],
        json!([])
    );
}

#[tokio::test]
async fn standup_stays_small_and_search_says_what_it_left_out() {
    let Some((c, token, sid)) = mcp_client().await else {
        return;
    };
    let long = "Long brief. ".repeat(500);
    call!(c, token, sid, "project_update", { "project": "TIDE", "brief": long, "rules": long });
    let st = call!(c, token, sid, "standup", {});
    assert!(!st.to_string().contains("Long brief"));
    let tide = by_key(&st["projects"], "TIDE");
    assert!(
        tide["open"].as_i64().unwrap() > 0 && tide["nextMilestone"]["name"] == "2.0.0",
        "{tide}"
    );
    // The app's own Home still gets them.
    let (_, h) = c.call("GET", "/api/home", None).await;
    assert!(h.to_string().contains("Long brief"));

    let s = call!(c, token, sid, "search", { "project": "TIDE", "limit": 3 });
    assert_eq!(s["items"].as_array().unwrap().len(), 3);
    assert_eq!(s["total"], 17, "{s}");
    let key = call!(c, token, sid, "capture", { "project": "TIDE", "text": "Faster start" })["key"]
        .clone();
    call!(c, token, sid, "log", { "task": key, "found": "Lazy loading the wavetables did not help" });
    let s = call!(c, token, sid, "search", { "text": "faster WAVETABLES" });
    assert_eq!(
        (keys(&s["items"]), &s["total"]),
        (vec![key.as_str().unwrap().to_owned()], &json!(1))
    );
    let id = call!(c, token, sid, "get", { "task": key })["id"].clone();
    let path = format!("/api/issues/{}", id.as_str().unwrap());
    let (status, _) = c
        .call("PATCH", &path, Some(json!({ "labels": ["Audio"] })))
        .await;
    assert!(status.is_success());
    let s = call!(c, token, sid, "search", { "text": "faster audio" });
    assert_eq!(s["total"], 1, "a label is searched too: {s}");
    // Exact, in any case, where words also match text.
    let s = call!(c, token, sid, "search", { "label": "audio", "project": "TIDE" });
    assert_eq!(keys(&s["items"]), [key.as_str().unwrap()]);
    assert_eq!(s["items"][0]["labels"], json!(["Audio"]));
    let s = call!(c, token, sid, "search", { "label": "aud" });
    assert_eq!(s["total"], 0, "{s}");
    call!(c, token, sid, "update", { "task": key, "priority": "lowest" });
    let s = call!(c, token, sid, "search", { "label": "Audio", "priority": "lowest" });
    assert_eq!(s["total"], 1, "{s}");
    let s = call!(c, token, sid, "search", { "label": "Audio", "priority": "high" });
    assert_eq!(s["total"], 0, "{s}");
    // Check-in lists the labels in use, the most used first.
    let one = call!(c, token, sid, "capture", { "project": "BOOK", "text": "One", "labels": ["zz-print", "aa-rare"] });
    call!(c, token, sid, "capture", { "project": "BOOK", "text": "Two", "labels": ["zz-print"] });
    assert_eq!(one["labels"], json!(["zz-print", "aa-rare"]));
    let b = call!(c, token, sid, "checkin", { "project": "BOOK" });
    let at = |l: &str| b["labels"].as_array().unwrap().iter().position(|x| x == l);
    assert!(at("zz-print").unwrap() < at("aa-rare").unwrap(), "{b}");
    assert_eq!(at("Audio"), None);

    let s = call!(c, token, sid, "search", { "text": "zebra wavetables" });
    assert_eq!((&s["items"], &s["total"]), (&json!([]), &json!(0)));
}

#[tokio::test]
async fn related_work_is_project_local_ranked_and_readable() {
    let Some((c, t, s)) = mcp_client().await else {
        return;
    };
    let pr = "https://github.com/acme/app/pull/987";
    let a = call!(c,t,s,"capture",{"project":"TIDE","text":"Sign","links":[pr]});
    let b = call!(c,t,s,"capture",{"project":"TIDE","text":"Explain","links":[pr],"blockedBy":[a["key"]]});
    call!(c,t,s,"capture",{"project":"BOOK","text":"Other project","links":[pr]});
    call!(c,t,s,"capture",{"project":"TIDE","text":"Unrelated"});
    call!(c,t,s,"start",{"task":b["key"]});
    let (_, ro) = c
        .call(
            "POST",
            "/api/tokens",
            Some(json!({"name":"viewer","scope":"read"})),
        )
        .await;
    let read = ro["token"].as_str().unwrap();
    let next = call!(c,read,s,"whats_next",{"project":"TIDE","limit":50});
    let first = next["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["key"] == a["key"])
        .unwrap();
    assert_eq!(
        keys(&first["related"]),
        [b["key"].as_str().unwrap()],
        "{first}"
    );
    assert_eq!(first["related"][0]["evidence"].as_array().unwrap().len(), 2);
    assert_eq!(first["related"][0]["claim"]["agent"], "test 1");
    for n in 0..4 {
        call!(c,t,s,"capture",{"project":"TIDE","text":format!("match {n}"),"links":[pr]});
    }
    let version = call!(c, t, s, "plan_day", {})["version"].clone();
    call!(c,t,s,"plan_day",{"items":[{"task":a["key"]}],"version":version});
    let plan = call!(c, t, s, "plan_day", {});
    let matches = &plan["items"][0]["related"];
    assert_eq!(matches.as_array().unwrap().len(), 3);
    assert_eq!(matches[0]["key"], b["key"]);
}

#[tokio::test]
async fn agents_dont_wipe_each_others_plan() {
    let Some((c, t, s)) = mcp_client().await else {
        return;
    };
    let mut k = Vec::new();
    for n in 0..4 {
        k.push(
            call!(c, t, s, "capture", { "project": "TIDE", "text": format!("Plan {n}") })["key"]
                .clone(),
        );
    }
    let day = "2033-03-01";
    // Start from an empty day, whatever carried over.
    let read = call!(c, t, s, "plan_day", { "day": day });
    let carried = keys(&read["items"]);
    let one = call!(c, t, s, "plan_day", { "day": day, "items": [{ "task": k[0] }], "version": read["version"] });
    assert_eq!(one["removed"], json!(carried));
    // Another agent adds a task to the plan both have read.
    let two = call!(c, t, s, "plan_day", { "day": day, "version": one["version"],
        "items": [{ "task": k[0] }, { "task": k[1] }] });
    assert_ne!(one["version"], two["version"]);

    // A write from the older view is refused, with the plan as it is now.
    for old in [one["version"].clone(), Value::Null] {
        let (err, v) = tool(
            &c.app,
            &t,
            &s,
            "plan_day",
            json!({ "day": day, "version": old, "items": [{ "task": k[0] }, { "task": k[2] }] }),
        )
        .await;
        assert!(err, "{v}");
        let why = v.to_string();
        assert!(why.contains(k[1].as_str().unwrap()), "{why}");
        assert!(why.contains(two["version"].as_str().unwrap()), "{why}");
    }
    let now = call!(c, t, s, "plan_day", { "day": day });
    assert_eq!(now["version"], two["version"]);

    // Without a version, a list that keeps every task can add and reorder.
    let three = call!(c, t, s, "plan_day", { "day": day,
        "items": [{ "task": k[1] }, { "task": k[0] }, { "task": k[2] }] });
    assert_eq!(json!(keys(&three["items"])), json!([k[1], k[0], k[2]]));

    // Single tasks: the rest stays, and the reply says what went.
    let v = call!(c, t, s, "plan_day", { "day": day, "remove": [k[0]],
        "add": [{ "task": k[3] }, { "task": k[2], "slot": "stretch" }] });
    assert_eq!(json!(keys(&v["items"])), json!([k[1], k[3], k[2]]));
    assert_eq!(v["removed"], json!([k[0]]));
    // Adding a planned task with no slot leaves it where it is.
    let again = call!(c, t, s, "plan_day", { "day": day, "add": [{ "task": k[2] }] });
    assert_eq!(again["version"], v["version"]);

    let (err, v) = tool(
        &c.app,
        &t,
        &s,
        "plan_day",
        json!({ "day": day, "items": [], "add": [{ "task": k[0] }] }),
    )
    .await;
    assert!(err, "{v}");
}

#[tokio::test]
async fn plans_written_at_once_all_count() {
    let Some((c, t, s)) = mcp_client().await else {
        return;
    };
    let mut k = Vec::new();
    for n in 0..4 {
        k.push(
            call!(c, t, s, "capture", { "project": "TIDE", "text": format!("At once {n}") })["key"]
                .clone(),
        );
    }
    let day = "2033-04-01";
    let add = |key: Value| {
        let (app, t, s) = (c.app.clone(), t.clone(), s.clone());
        async move {
            tool(
                &app,
                &t,
                &s,
                "plan_day",
                json!({ "day": day, "add": [{ "task": key }] }),
            )
            .await
        }
    };
    let done = tokio::join!(
        add(k[0].clone()),
        add(k[1].clone()),
        add(k[2].clone()),
        add(k[3].clone())
    );
    for (err, v) in [done.0, done.1, done.2, done.3] {
        assert!(!err, "{v}");
    }
    let plan = keys(&call!(c, t, s, "plan_day", { "day": day })["items"]);
    for key in &k {
        assert!(plan.iter().any(|p| p == key.as_str().unwrap()), "{plan:?}");
    }
}

#[tokio::test]
async fn wrapping_up_adds_to_tomorrow() {
    let Some((c, t, s)) = mcp_client().await else {
        return;
    };
    let a = call!(c, t, s, "capture", { "project": "TIDE", "text": "First agent" })["key"].clone();
    let b = call!(c, t, s, "capture", { "project": "TIDE", "text": "Second agent" })["key"].clone();
    call!(c, t, s, "checkin", { "project": "TIDE" });
    call!(c, t, s, "wrap_up", { "summary": "one", "planTomorrow": [{ "task": a }] });
    call!(c, t, s, "checkin", { "project": "TIDE" });
    let v = call!(c, t, s, "wrap_up", { "summary": "two", "planTomorrow": [{ "task": b, "slot": "stretch" }] });
    let plan = keys(&v["tomorrow"]["items"]);
    for key in [&a, &b] {
        assert!(plan.iter().any(|p| p == key.as_str().unwrap()), "{plan:?}");
    }
}
