# Agents

## Related work

The MCP planning reads batch related keys inside a workspace transaction after ranking. Only open same-project matches qualify. A failed lookup preserves the original list. A fast follow is a directed `issue_links` row of kind `fast_follow`, earlier task first. It never counts as a block. The task panel and `get` show both directions, including completed tasks. The existing claim guard still governs starting either task.

## A change from an agent

`POST /mcp` is Streamable HTTP: one JSON-RPC message, one JSON reply, no server stream. The Lambda checks the token before
anything else, and refuses every tool outside `READ_ONLY` (`services/api/src/mcp.rs`) for a read-only one. `initialize` with a
write token opens a session, whose id comes back in `Mcp-Session-Id`; log entries, links and artifacts are tied to it, and so is the [history](history.md#history) of what it changed.

Clients keep that id for as long as they are connected, which can be days. So it names the connection, and
`pivot::live_session` finds the session that is live on it. `checkin` after `wrap_up` starts a new session on the same
connection (`sessions.connection`), so each keeps its own summary, log and links. `DELETE /mcp` ends the live one and never
wipes a summary.

Codex may connect again between two prompts of the same chat, which gives it a new `Mcp-Session-Id`. It also names the chat in
the `_meta` of each tool call: `threadId`, and in newer versions `sessionId`, the thread that a chat's subagents share. For
those calls the chat finds the session, not the connection (`pivot::conversation_session`, `sessions.conversation`,
0034_conversations.sql): its open session, else the open one of this connection that no chat has yet, else its last. So
its claims, log and `wrap_up` stay in one session, and two chats, or a chat and its fork, never share one, even on a shared connection.
The id counts only for the member whose token sent it. The session that each new connection opens stays empty if the chat
already has one. Clients that name no chat go by the connection.

`capture` can set the priority, labels, fields, Done-when checks, links and blockers of a new task in the same call. They are saved in one
transaction, so a bad link or blocker leaves no half-filed task.

Each task and project in a tool's reply gets a `url`, its [address in the app](app.md#addresses-in-the-app). One pass over the
finished reply adds them (`add_urls` in `mcp.rs`), so a new tool has them too. `changes` leaves them out: its entries may be
about tasks that are gone.

`mcp.rs` holds the protocol, the token check and the list of tools. A tool's description and code are together in the file
of its feature, such as `mcp/milestones.rs`.

## Handoffs

Work passes from one session to the next, and between agents and you. These rules live in the database and `db::pivot`, so
the app and every agent get the same answer.

- **Where work stopped.** `checkin` returns the last ended session's summary, and for each Doing task its latest `next`, days
  without activity and linked PRs. A change, note, log entry or link counts as activity (`issues.updated_at`).
- **A step for you** is stored on the task: `needs_step`, `needs_where` and up to 4 `needs_choices`. `normalize_issue()` clears
  them when the task leaves Needs you.
- **Your answer** goes in `answered` and sends the task back to Ready in the same write. It is kept as a note too (a log entry
  if you told an agent). Agents see it in `checkin` and `start`; it clears once work starts.
- **Ready work** has one order everywhere: today's plan, priority, then rank. Tasks with an open blocker are left out and
  counted. The snapshot the app loads lists every such pair (`blocks`), so the list and the board can name an open blocker.
- **Two agents, one task.** `start` claims the task for its session (`issues.claimed_by`, 0017_claims.sql) in the same
  transaction that moves it to Doing, after locking the row, so of two sessions starting it at once exactly one wins. The
  other gets an error naming the holder's agent, device and branch. A claim lapses when its session ends or does nothing
  on the task for an hour (nothing in `changes` for that session and task), because clients often vanish without ending
  their session. `takeOver: true` replaces a live claim, for when the human says so; the work log records whom it was taken
  from. Leaving Doing by any path drops the claim (a trigger), and a person moving a task in the app claims nothing.

- **Two agents, one day plan.** `plan_day` and `wrap_up` change Today under a lock per workspace (`lock_plan` in
  `db/src/pivot/home.rs`), so each write sees the one before it. `add` and `remove` touch only the tasks they name, and
  `planTomorrow` only adds. `items` replaces the day, so it carries the `version` the agent read, a hash of the plan's tasks,
  slots and order. An old version is refused with the current plan, and so is a write with no version that would take
  a task off. The app still saves the whole day as the tab shows it, without a version.

With [GitHub](github.md) connected, `checkin` and `standup` say how each linked PR stands, and a merge moves the task to Verify.
Without it, the agent checks with its own access and proposes Verify.
