# Planning related work in Stephen

Design proposal for Home, Today, MCP and agent skills. The [current app design](../design/app.md) describes shipped behavior.

## 1. Plan my day checks related work automatically

A person asks an existing agent to plan their day. The agent checks related tickets before proposing priorities. No new command, setup screen, model subscription or GitHub connection is required for this check. Stephen supplies evidence and enforces ownership. The connected agent makes the recommendation. The person approves the plan and any changes to scope.

### What the person sees

Example with fictional keys. Home keeps the current Today list. Expand a suggestion to see its evidence, owner and separate acceptance checks. The agent presents the same choices in chat.

> **Must — APP-42 Fix release signing**  
> **Same PR?** APP-45 can add the missing error message. Both tickets cite failed run 318 and the same regression test covers both.  
> **Fast follow?** APP-51 needs a new logging library. Keep it out of the release fix and revisit it after merge.

Choose **Same PR**, **Fast follow** or **Keep separate** per pair. Leave an unanswered suggestion out of the saved plan. Keep separate dismisses the pair for this planning session. If a suggestion affects the scope of an existing ticket, show that change separately before saving. A plain approval of Today never authorizes a claim, a merge or a status change.

A shared PR needs a coherent change and compatible reviews. A shared run alone is evidence to inspect. If scope or test requirements differ, prefer a fast follow. If evidence is weak, omit the suggestion. A genuine prerequisite stays a blocker. A fast follow records a preferred sequence without blocking independent work.

### How the pieces fit

1. [PIVO-221](https://pivot.stephen.cloud/t/PIVO-221) — **MCP reads.** Extend whats_next and the read form of plan_day with up to three related tasks per item. Batch lookups within the caller's accessible project. Prefer a shared PR, exact build run or direct dependency. Collapse repeated evidence by task key. Return key, title, reason, evidence link when available, status and current claim. Exclude the source itself and closed tasks. Keep the original ranking and blocked count. A related result confers no eligibility to start.
2. [PIVO-222](https://pivot.stephen.cloud/t/PIVO-222) — **Planning skill.** Read carry-overs, standup and ready work as in [Plan my day](../../skills/stephen-plan-day/SKILL.md). Check Needs you items too. On an older server use get and scoped search, then inspect the evidence. An empty result means no match. On timeout, keep the plan usable and say “I couldn’t check all related tickets.” Do not guess. Keep at most three Must and three Stretch items. Save the full agreed list once.
3. [PIVO-223](https://pivot.stephen.cloud/t/PIVO-223) — **Persistent decisions.** Use existing PR links and distinguish fixes from references. Until a PR exists, record approved intent in the work log. Add a removable, directed fast-follow link between two distinct tasks in the same project. Reject self-links and unauthorized writes. Retrying a write must not duplicate a link. Retain individual evidence and verification for each ticket.
4. [PIVO-224](https://pivot.stephen.cloud/t/PIVO-224) — **Handoff.** At check-in show approved relationships. Before starting, re-read claims and use the existing start guard per ticket. If another agent has claimed a ticket, show the owner and leave it alone. On wrap-up link the actual PR, record outstanding checks and name the next action. If only part of a save succeeds, show which changes remain and retry only those.

Start with PIVO-221. PIVO-223 can proceed independently. PIVO-224 joins the two paths. Test two sessions with the example above, an unrelated ticket, a competing claim and a project without GitHub.

## 2. Home surfaces changes without setup

After PIVO-224, use application rules even when no agent is running. Show one Home entry per affected task with its most urgent reason first. Open the task or milestone directly. Keep reminders distinct from the user's committed Today list.

| Event | Default behavior | User control |
| --- | --- | --- |
| [PIVO-225](https://pivot.stephen.cloud/t/PIVO-225) Open milestone with unfinished work | Show blockers seven days and one day before the local due date. If both thresholds have passed, show only the latest reminder. | Change lead times, snooze or mute by project. Push requires device opt-in. |
| [PIVO-226](https://pivot.stephen.cloud/t/PIVO-226) Linked PR merges or last blocker clears | Show eligible follow-ups on Home and in the next planning pass. Use task completion when there is no PR. | Review or dismiss. Preserve claims and never add work to Today silently. |
| [PIVO-227](https://pivot.stephen.cloud/t/PIVO-227) Doing task goes quiet | After three quiet days show the last next step, or ask for one if missing. | Override the interval per project or snooze. |

Recompute after due-date edits, activity or status changes. Suppress closed work and inactive projects. Deduplicate repeated events by task or milestone, trigger and effective date. Test timezone boundaries, replayed events and snooze expiry. Home remains useful when push is off.

## 3. Review the case for built-in AI

[PIVO-228](https://pivot.stephen.cloud/t/PIVO-228) follows all three operational tickets. Compare planning time with the previous skill, sample missed and dismissed matches, review shared PR delays and count repeated or muted prompts. Use existing history and voluntary feedback before adding telemetry.

For each recurring gap, identify whether better evidence, a rule or a scheduled external agent would solve it. Consider a managed model only for an unmet need such as delivering fresh written analysis without a connected agent. Record the expected benefit, operating cost, privacy implications and fallback. This decision does not authorize an AI build.
