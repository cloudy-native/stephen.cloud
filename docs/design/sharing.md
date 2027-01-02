# Share links

A share link lets anyone who has it read one project, without an account. For what people see and do, see
[Share a project](../tasks.md#share-a-project).

```mermaid
sequenceDiagram
  participant O as Owner's tab
  participant V as Viewer's page
  participant A as API Lambda
  participant D as DynamoDB
  participant P as Aurora
  O->>A: POST /api/projects/{id}/shares (signed in)
  A->>P: store the token's hash
  A-->>O: the token, once
  Note over O,V: /shared#pvs_… is passed on
  V->>A: GET /api/shared/project (token)
  A->>D: known lately?
  A->>P: if not, look the hash up, then read the project
  V->>A: GET /api/shared/ticket, then the WebSocket
  O->>A: DELETE /api/shares/{id}
  A->>D: mark it removed, disconnect its viewers
  A->>P: delete the row
```

## The link

- **The token** is `pvs_` and 64 hex digits, 244 of its bits random. Only its SHA-256 hash is stored (`share_links`), so a link is
  shown once and can't be looked up again.
- **It stands after the `#`** of the address. Browsers don't send that part to anyone, so it isn't in CloudFront's or anyone
  else's logs, and a site that the page links to doesn't get it. The page sends it in the `Authorization` header.
- **A label filter** follows the token: `#pvs_…&label=web`. It stands after the `#` too, so label names stay out of logs, and the page
  sends only the token. Choosing a label rewrites the address in place. It filters in the browser and limits nothing: the
  link still opens the whole project. The other filters and the order aren't kept. The menus are [the app's own](app.md#the-reader-switches-to-board).
- **It ends** at its date (1 to 365 days, or none), when the owner removes it, or with its project. Removing deletes the row.
  A merged project's links end too: they don't move to the project it went into.
- **History** has an entry for each link made and removed, with its name and who did it. Opening a link leaves none.
- **Agents can't make one.** There is no MCP tool for it, because a link makes private work public.
- A project can have 20 links at once, ended ones included.

## Reading only

- **API Gateway** lets `GET /api/shared/*` through without a sign-in, and no other method. Everything else under `/api` still
  needs a Cognito token, which a link's isn't, and `/mcp` refuses it by its shape.
- **The Lambda** has four routes there (`services/api/src/shares.rs`): the project, a ticket for live updates, the version and task history.
  History loads on demand by task ID. The query checks the active link, project and alert exclusion again. Only changes
  in this project to visible task fields appear, with values limited to status, priority and type.
- **The project is read under row-level security**, like any request, and only through a link that still works.
- **Every field is named** in one query (`shared_project` in `services/db/src/pivot/shares.rs`), so a new column stays private
  until someone adds it there. A test holds the list. Left out are the brief and rules, notes, the work log, [files](attachments.md), places,
  artifacts, sessions, costs, people, what a Needs you step asks and where, GitHub's status and builds, links that aren't web
  addresses, blocks from other projects, and every task about a [security alert](alerts.md).
- **A large project is read in pieces**, [as the workspace is](../design.md#the-parts), so its size doesn't stop a link from opening.
- **Text is shown as in the app**: Markdown from elements alone, and a picture is a link, so reading a task fetches nothing from
  elsewhere.
- **Search engines** are told `noindex`, by the page and by a header on the answers. Answers are never cached (`no-store`).

The page (`web/src/app/Shared.tsx`) is the web app's own build at `/shared`, but loads neither the sign-in nor the workspace.

## Live updates

As for [the owner's tabs](live-updates.md), with these differences:

- **A waiting page never wakes the database.** The live-updates table remembers what a token opens for up to 7 days
  (`s#<hash>`), so tickets and version checks don't need Aurora. Opening a link or a change being shown does.
- **Viewers hear the version number alone**, not which tab made the change, and nothing about GitHub. The number counts the
  whole workspace's changes, so a viewer can tell that something changed somewhere, but not what.
- **Removing a link** first leaves a mark in that table that outlives anything it remembers, then disconnects the link's viewers,
  then deletes the row. A connection checks the mark after it is noted, so one that opens at that moment is caught either way.
  If the table can't be reached, the link isn't removed and the owner is told.
- **A link that reaches its date** is refused from then on. Its open connections are closed instead of told at the next change.
- **100 viewers** per workspace hear at once. A page beyond that asks for the version each time it tries to connect, at most
  about once a minute.
- **Many viewers of one link** share one read: each Lambda keeps what a link showed for 60 seconds, for the same version.

Unknown tokens of the right shape do reach the database, as on `/mcp`; a hosted stack's [firewall](hosted.md#firewall)
limits how many one IP address can try.
