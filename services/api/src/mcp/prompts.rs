//! Prompts: ready-made requests a client can offer.
use super::*;

pub fn prompts() -> Vec<Value> {
    vec![
        json!({ "name": "standup", "title": "Daily standup",
            "description": "Review what needs me, today's plan, and recommend keep, pause or abandon for idle projects" }),
        json!({ "name": "plan-my-day", "title": "Plan my day",
            "description": "Propose Must and Stretch items for today after checking related tickets, ready work and carry-overs" }),
        json!({ "name": "wrap-up", "title": "Wrap up",
            "description": "Log the session, record artifacts, and propose tomorrow's plan" }),
        json!({ "name": "triage-ideas", "title": "Triage ideas",
            "description": "Go through Spark projects: explore, fold into a project, or bin" }),
        json!({ "name": "revive-project", "title": "Revive a project",
            "description": "Catch up on a paused or abandoned project before reviving it",
            "arguments": [{ "name": "project", "description": "Project key or name", "required": true }] }),
    ]
}

pub fn prompt_get(params: &Value) -> db::Result<Value> {
    let name = params["name"].as_str().unwrap_or("");
    let text = match name {
        "standup" => "Run my daily standup. Call `standup`, then tell me in a few lines: what needs me (the step, grouped by where), today's Must items (say which were carried and for how long), Doing tasks quiet for 3 days or more, PRs that wait for me (`reviews`, saying which have failed checks), Doing tasks whose linked PRs have all merged (from `prStatus`, else check with your GitHub access; propose Verify), each milestone in the recommendations (what is left, and whether to move its date, cut scope or close it), and for each project in them, how long it has been idle against its window, and whether you recommend keep going, pause or abandon and why. Ask me to confirm before changing any project's stage or milestone.".to_owned(),
        "plan-my-day" => {
            // Keep the built-in MCP prompt in step with the installed skill.
            let skill = include_str!("../../../../skills/stephen-plan-day/SKILL.md");
            let (_, instructions) = skill.split_once("\n---\n").expect("skill front matter");
            format!("Plan my day.\n{}", instructions.trim())
        }
        "wrap-up" => "Wrap up this session. For each task you touched: `log` what you did, found and what is next; `link` PRs and commits; check saved handoffs, link a shared PR on each approved fixing task with fixes true and use fixes false for context only. Keep fast follows separate and record remaining checks per ticket. Record outputs with `artifact`; hand anything only I can do to `needs_you` with where it happens. Then call `wrap_up` with a two-line summary, the session cost if you know it, and a proposed plan for tomorrow.".to_owned(),
        "triage-ideas" => "Triage my ideas. Call `projects` with stage spark and ask me about each one: start exploring (`project_stage` exploring), fold into another project (`merge_projects`), or let it go (`project_stage` abandoned with a one-line reason).".to_owned(),
        "revive-project" => {
            let p = params["arguments"]["project"].as_str().unwrap_or("the project");
            format!("I want to revive {p}. Read its brief (`checkin` with project set), its open tasks (`search`) and recent artifacts, then give me a catch-up: what it is, where it stopped and why, what is still open, and the first three tasks to pick up. Ask before moving it back to Building with `project_stage`.")
        }
        _ => return Err(Error::BadRequest(format!("unknown prompt {name}"))),
    };
    Ok(json!({ "messages": [{ "role": "user", "content": { "type": "text", "text": text } }] }))
}

#[test]
fn planning_prompt_checks_before_ranking_and_waits_for_approval() {
    let reply = prompt_get(&json!({"name":"plan-my-day"})).unwrap();
    let text = reply["messages"][0]["content"]["text"].as_str().unwrap();
    assert!(text.starts_with("Plan my day."));
    assert!(text.find("Check related work").unwrap() < text.find("## 4. Propose").unwrap());
    for rule in [
        "older server",
        "relatedIncomplete",
        "Same PR",
        "Fast follow",
        "blocked or claimed",
        "3 Must and 3 Stretch",
        "When the human agrees",
        "full `items` list",
    ] {
        assert!(text.contains(rule), "{rule}");
    }
}
