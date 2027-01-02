# Inside the app

You open a task from a notification, change its title and switch to another tab. The first tab still has a request in flight. The second tab already shows your edit. Which title should win when that first request returns?

Follow one example through Stephen. A task called **Release notes** waits for a design task and a build. You need to attach a screenshot, ask someone to review the wording and share progress with a reader. Each step below pairs something you can see with the code that decides what happens next.

- [See how the services fit together](#the-parts) and [how workspaces stay separate](#keeping-workspaces-apart).
- [Open a task from a link](#addresses-in-the-app) to see how Stephen remembers where Back should go.
- [Follow a save](#a-change-from-the-app) to see what happens when two responses arrive out of order.
- [Read the task diagram](#shapes-and-colours) to tell a missing prerequisite from missing evidence.
- [Open a shared project](#a-reader-follows-a-blocker) to see what a reader can discover.

The examples use the browser app under [web/src](../../web/src/main.tsx). The [system overview](../design.md) follows requests beyond the browser into the services.

## The parts

Stephen is one CloudFormation stack in your own AWS account. No server in it runs all the time.

<img src="../images/app-parts.svg" width="600" alt="Diagram: the web app and your agents both reach one Rust program through CloudFront and API Gateway. The program works on the PostgreSQL database, which pauses when idle. After a change it sends open tabs a version number over a WebSocket, and the tab fetches the new state.">

| Part | What it is |
|---|---|
| Web app | SolidJS, served from a private S3 bucket through CloudFront |
| API | One Rust program on AWS Lambda, behind API Gateway |
| Agent access | An MCP server at `/mcp`, in the same Rust program |
| Database | Aurora Serverless PostgreSQL, which pauses when nobody is using it |
| Sign-in | Amazon Cognito, with passwords or passkeys |
| Jira import | A second Rust Lambda, fed by a queue |
| Live updates | A WebSocket that says "something changed", never what; the app then fetches it like anything else |

The browser and MCP share one Rust API and the same task rules. Postgres builds most JSON responses. Stephen has no built-in AI and sends no data to model providers on its own.

On the smallest database, a new task appeared in about 6 milliseconds and saved in about 0.8 seconds in [one measured deployment](../speed.md). A separate live service tracks versions so tabs can check for changes while Aurora sleeps.

## The first screen

The first decision happens before anyone signs in. [main.tsx](../../web/src/main.tsx) checks for `/shared` before it checks for local demo mode. That order matters. A colleague opening a link in a browser already signed in to Stephen should see exactly the project you shared.

<img src="../images/app-entry.svg" width="600" alt="A shared link loads the reader directly. A signed-in workspace loads a snapshot and Today before opening the requested task.">

### Four ways to start

| Entry | First action | Data source |
| --- | --- | --- |
| A share link | Import `Shared` and read the link fragment | The shared project API |
| A local demo | Import `Workspace` without loading sign-in code | IndexedDB in this browser |
| A file’s own address | Check the account, then load only that file | The file API |
| A deployed workspace | Read runtime configuration and check the account | The repository selected at startup |

[boot.tsx](../../web/src/boot.tsx) reads `/config.json` on a deployed site. It configures Cognito and, when the data source is `api`, supplies a function that retrieves an ID token for requests. [App.tsx](../../web/src/App.tsx) checks the current user and listens for sign-in and sign-out. The workspace code loads on demand. A request for agent authorization has its own screen.

The order of imports is significant. [backend.ts](../../web/src/data/backend.ts) starts with the local repository selected. The workspace store creates its repository when its module loads. Selecting the API first lets the same workspace components serve a demo and a live account.

### When someone else signs in

Sign-out clears the saved route and starts a fresh page after attempting to forget the device notification registration. The reload also discards in-memory task details, open panels and undo history. The cleanup runs even if that registration request fails.

```ts
localStorage.removeItem(ROUTE_KEY);
void forget()
  .catch(() => {})
  .then(() => location.reload());
```

## While the database wakes

A quiet database can take time to resume. There are two different observations the browser can make. A clock can tell it that the workspace is slow. A response from the API can tell it to retry.

<img src="../images/app-wake.svg" width="600" alt="A fast response opens the workspace. Two seconds of waiting changes the message. A 503 response starts the retry loop.">

[Workspace.tsx](../../web/src/app/Workspace.tsx) starts a two-second timer for an online load. A slow response brings up the dialog even if the server has yet to send a single byte. The running request continues. A local demo skips the timer.

```ts
const showWake = () => !error() && (waking() || (slowStart() && !db.ready));
```

The `slowStart` branch stops applying when the store becomes ready. The `waking` branch also works later, for example when you save after a long lunch. An error takes precedence over both, so the dialog cannot cover the explanation of a failed load.

### What actually triggers another request

The [HTTP client](../../web/src/data/http.ts) gives a resume retry loop a 60-second budget. It uses the server’s `Retry-After` value in seconds or waits three seconds if the header is absent.

```ts
if (res.status === 503 && Date.now() - started < RESUME_BUDGET_MS) {
  // Aurora is resuming (~15 s): say so and retry.
  if (!waking) opts.onWaking?.((waking = true));
  await sleep(Number(res.headers.get("retry-after") ?? 3) * 1000);
  continue;
}
```

The budget is checked when a response arrives. It does not cancel a pending fetch at 60 seconds. This distinction explains why refreshing can appear to cure a stuck startup. The first request may have already woken the database by the time the second one arrives.

Several calls can be waiting at once. The backend counts them and clears the wake indicator after the last one finishes. Background reads use a quiet repository so a routine refresh does not take over the screen.

### When the page is ready

[store.ts](../../web/src/app/store.ts) reads the snapshot first. The returned version becomes the starting point for live updates. The next read gets Today.

```ts
const s = await repo.load();
seen = s.version ?? null;
const plan = await repo.today();
```

Projects, people, tracks, milestones and tasks arrive as lists. The store indexes them by ID and groups the blocker and build records by task. It sets `ready` after installing the plan. A task drawer can then look up its project and the tasks it waits for without requesting each one separately.

The workspace starts its clock, change listener, notification handler and address handler after loading. Notifications get first use of the address because a notification can arrive as `?task=…`, and normalizing the address can remove that parameter.

## Addresses in the app

A link such as `/t/APP-42` contains a key people can read. The drawer uses an internal ID. The application resolves one to the other after the snapshot arrives. In the deployed app, CloudFront serves the single-page entry point for app routes, so the link also works in a new tab.

### You open an old link

[parsePath in store.ts](../../web/src/app/store.ts) searches current keys first and aliases second. A current key wins even when an imported Jira task has the same alias. Matching ignores case.

```ts
const all = Object.values(db.issues);
const i = all.find((x) => sameKey(x.key, key)) ?? all.find((x) => x.aliases?.some((a) => sameKey(a, key)));
return i ? { route: { view: "project", id: i.projectId, tab: "work" }, open: i.id } : null;
```

A direct task link lands on the project’s Tasks tab. `/p/KEY` opens a project, `/history` opens History, and the GitHub registration and installation callbacks lead to Settings. A bare `/` restores the last viable screen on this device. A missing destination falls back to Home with a message when an explicit address cannot be resolved.

### You press Back

Suppose you open Release notes from Home. The address bar can show the same task URL as a direct link, but this tab knows where you came from. Each history entry carries a `Spot` containing the underlying route and the open task. The path alone cannot record both.

```ts
const state: Spot = { route: shown.route, open: shown.open };
const path = pathOf(state.route, state.open);
```

| Action | Browser history | What Back does |
| --- | --- | --- |
| Open a different task from a list | Push the new address | Return to the list |
| Move through rows with `j` or `k` | Replace the current entry | Skip intermediate rows |
| Open a project and its task in one turn | Write the combined state once | Avoid an extra stop on the project |
| Return to a deleted destination | Validate the saved state, then try the path | Recover to Home if neither resolves |

`writeUrlSoon` queues one microtask to collect changes to the route and the drawer. While the browser restores an entry, `popping` suppresses new history writes. Otherwise Back could put the page you just left straight back into your history.

## Handoffs on Today

When you open Home, a task can be waiting for you without belonging to your plan. The two lists answer different questions. [Home.tsx](../../web/src/app/Home.tsx) groups tasks needing a human by place and selects work awaiting verification from live issues.

```ts
const live = () => liveIssues(issues(), projects());
const needs = () => needsYouByPlace(live());
const stuck = () => stuckTasks(live());
const verify = () => live().filter((i) => i.status === "verify");
```

Today uses the saved plan instead. It divides the items by the slot you chose. The distinction matters when an agent requests a decision halfway through the day. The request appears on Home without silently changing what you committed to do.

```ts
const must = () => db.plan?.items.filter((x) => x.slot === "must") ?? [];
const stretch = () => db.plan?.items.filter((x) => x.slot === "stretch") ?? [];
```

### You answer an agent

Suppose the agent asks which release screenshot to use. Answering moves the task back to Ready and records the question, answer and time together. The agent can pick it up in a later session. The store also reloads the detail of the open task so the answer appears in its notes.

```ts
export function answerStep(id: string, answer: string) {
  const i = db.issues[id];
  if (!i) return;
  return updateIssue(id, { status: "ready", answered: { step: i.needsStep ?? "", answer, at: now() } }, { undo: `Answered ${i.key}` });
}
```

[applyIssue](../../web/src/data/rules.ts) clears the prompt fields when a task leaves Needs you. It clears the active answer when the task leaves Ready. The recorded note preserves what happened after those temporary fields have served their purpose.

### The next session starts

An open Today item can show the last logged next step and up to three saved connections. A pull request counts when it fixes both tasks. A reference to the same pull request does not establish that relationship. A fast follow records the order you agreed on without making one ticket a blocker.

The database uses `task_handoffs` for Today and agent check-in. A suggestion stays in the conversation until someone records the decision. Each task keeps its own claim and evidence. Offline plans may omit the handoff fields. See [agent tools](../agent-tools.md) for the read and write operations.

## A change from the app

Change **Release notes** to **Publish release notes** and leave the field. The new title can appear on Home while the server is still processing the change. The browser already knows which rows read that task.

<img src="../images/app-write.svg" width="600" alt="The browser saves previous fields, updates the row, then sends a patch. A failed save restores those fields. Undo after a successful save sends another edit.">

### The edit reaches the store

The store applies the task rules locally. A drop without a reason or successor can open a dialog. Moving to Done with missing evidence can prompt for confirmation. If the resulting fields match the original values, the function returns without a write.

For a real edit, `updateIssue` keeps the old values of the fields that changed, updates the task and brings Today into line. A title edit should not roll back an unrelated field when it fails.

```ts
const prev = Object.fromEntries(keys.map((k) => [k, plain[k as keyof Issue]])) as Partial<Issue>;
setDb((d) => void Object.assign(d.issues[id], r.next, { updatedAt: now() }));
touch(cur.projectId);
syncPlan(id);
```

The network repository translates the call into a patch. The task key is useful in a toast, while the endpoint uses the internal ID.

```ts
updateIssue: (id, patch) => call<Issue>("PATCH", `/issues/${id}`, patch),
```

API Gateway checks the Cognito token. The API Lambda resolves the workspace from the signed-in identity, and the database transaction runs as `pivot_app` within that workspace. A successful write can then notify connected tabs. [How fast Stephen is](../speed.md) breaks down the time spent along this path.

### The server refuses the save

The store’s `sync` helper increments a write counter and a count of pending saves. Its failure branch runs the supplied rollback and tells the user which operation failed. The pending count falls on both success and failure.

```ts
.then((v) => (noteSaved(), v))
.catch((e) => {
  revert();
  toast(`Couldn't ${what}: ${errText(e)}. Reverted.`, undefined, true);
  return undefined;
})
.finally(() => setPending((n) => n - 1));
```

The error toast and the restored title are two views of the same failure. The rollback restores local values without sending a compensating request.

### You change your mind

Undo is different. After a successful rename, undoing it sends the old values through `updateIssue` again. Redo applies the original patch. Neither records another undo entry.

[history.ts](../../web/src/app/history.ts) keeps separate stacks for completed and undone operations. Before applying an old toast’s action, it checks that the entry still exists. If you have switched projects and the affected row is out of sight, the store can ask before proceeding. A deleted project makes the action unavailable.

## Two tabs and one edit

Imagine a refresh begins while the local write counter is 7. You edit the title, which takes the counter to 8. The save succeeds before the earlier read finishes. If the browser only inspected the number of pending writes, it would see zero and accept stale data.

<img src="../images/app-race.svg" width="600" alt="A read starts at write count seven. An edit raises it to eight and finishes before the read. The changed counter rejects the stale result.">

### Why the store counts twice

[readAll in store.ts](../../web/src/app/store.ts) refuses to start over a pending write. It also remembers how many writes have started in this tab.

```ts
if (pending()) return false;
const before = writes;
const open = openId();
```

After the snapshot, the store reads Today and, when relevant, the open task’s details and the current project’s sessions. Before replacing the displayed data it tests both counters again.

```ts
if (writes !== before || pending()) return false;
```

That guard catches an edit that started **and finished** during the read. The caller can retry. It protects against a stale response in this browser. Resolving competing edits from different people is a separate question.

### A version arrives over the socket

The database version and the browser write counter have different jobs. The version tells the tab whether its view may be behind the server. The counter protects an edit made during a local refresh.

The HTTP client sends a random tab identifier in `x-pivot-tab`. The [live update handler](../../web/src/app/store.ts) uses the origin and the version together.

```ts
if (from === TAB && seen !== null && v === seen + 1) seen = v;
// An old message can arrive late; a check that finds a lower number means the count started over.
else if (from === null ? v !== seen : seen === null || v > seen) void refresh();
```

Suppose this tab has seen version 41.

| Signal | Decision | Reason |
| --- | --- | --- |
| This tab announces 42 | Advance to 42 | Its own edit is already visible |
| This tab announces 44 | Refresh | The gap may contain someone else’s edit |
| Another tab announces 42 | Refresh | The local view lacks that change |
| A delayed event announces 40 | Ignore it | An older event adds nothing |
| A direct version check reports 40 | Refresh | The server’s counter may have restarted |

### The laptop comes back online

[live.ts](../../web/src/data/live.ts) exchanges the authenticated request for a one-time WebSocket ticket. It checks the version when the connection opens to cover the gap between issuing the ticket and registering the socket. A five-minute keepalive sends a ping and checks the version again.

The browser gives a hidden tab a minute before dropping its connection. On return it checks a surviving socket or reconnects. A network change drops the old connection. Failed connection attempts back off up to a minute. See [live updates and notifications](live-updates.md#live-updates) for the server side.

### A new build is available

Refreshing data and reloading the whole page have different consequences. A page reload can lose text that has never reached the store. The explicit refresh action waits for saves and checks for a draft before accepting a new build.

```ts
if (build && !pending() && !hasDraft()) {
  location.reload();
  return true;
}
```

When the reload would interrupt a draft, the app keeps the update notice available and can still refresh workspace data.
## Shapes and colours

Release notes has two prerequisites and two checks. The design task is Done, the build is still running and someone has already attached a screenshot. What belongs on the compact task row?

<img src="../images/app-gates.svg" width="600" alt="The design task and build join before Release notes. The screenshot and review checks branch out and join again before Done.">

### Which gate appears

The row shows one gate at a time. [nextGate](../../web/src/data/gates.ts) combines tasks and builds into prerequisites, then chooses whether to show those prerequisites or the task’s own evidence.

```ts
const waiting = i.status === "later" || i.status === "ready";
if (items.some((x) => x.state !== "in") || (items.length && waiting)) return { to: "start", items };
return i.doneWhen.length ? { to: "close", items: checked(i) } : null;
```

1. **The build is running.** Show the start gate. Adding a screenshot cannot satisfy the build.
2. **The build passes while the task is Ready.** The completed prerequisites stay visible as “Can start”. A task in Later follows the same rule.
3. **Work begins.** Once the prerequisites are met, the task’s checks take the foreground. With the screenshot recorded, the outstanding item is the review.
4. **The reviewer supplies evidence.** The gate can say “Ready for Done”. A person or agent still has to finish the task.
5. **The task closes.** The compact gate disappears. When another task depends on it, a Done or Dropped prerequisite counts as satisfied.

A task without prerequisites can go straight to its own checks. A task with neither prerequisites nor checks needs no diagram. The selector recomputes from the snapshot, so an unmet prerequisite can take precedence again.

### What fits in a row

Four lines fit in a compact gate. Above that limit, completed inputs can share one line. Open the drawer to see the individual items. The first item named in the summary comes from this priority order.

```ts
const URGENT: WaitState[] = ["failed", "you", "now", "not"];
```

Here `you` means a person needs to act, `now` means work is under way, and `not` means the input is still outstanding. The tooltip and the screen-reader description name the gate in words. The drawing itself is hidden from assistive technology.

In the open task, `GateJoin` draws a line from the middle of each row. It measures again when a row changes size (`gate-check.mjs`).

### The same marks in History

The [river](../../web/src/app/River.tsx) traces projects and sessions over time. The [gate](../../web/src/app/Gates.tsx) shows what a single task is waiting for. The drawings share a vocabulary, also used in [GitHub, case by case](../github-cases.md).

| Mark | History river | Task gate |
| --- | --- | --- |
| Solid line | A project’s lane | A satisfied input |
| Dashed line | A project waiting for you | An outstanding input |
| Ring with a filled centre | A running session | Doing or Verify |
| Hollow mark | A session without a wrap-up | Work yet to start or evidence still missing |
| Red cross | — | A failed build |
| Orange with text | A lane waiting for you | A task in Needs you |

Project colours identify the lanes in History. Within a gate, blue means under way and green means satisfied. History keeps its key above the long drawing. The gate legend sits below the drawing.

### Why the Done button can disappear

The shortcut has a smaller job than the gate. [DoneButton.tsx](../../web/src/app/DoneButton.tsx) asks whether the task is open and whether every check has evidence. It stops the click from also opening the row underneath.

```ts
export const readyForDone = (i: Pick<Issue, "doneWhen" | "status">) => isOpen(i.status) && !unmetChecks(i).length;
```

The evidence test trims whitespace. A blank space fails it. An empty checklist passes because there are no outstanding checks. Choosing Done through the status control can instead open a warning when evidence is missing. A project may mute that warning. The quick action, the warning and the gate are separate decisions.

## A reader follows a blocker

You share the project and the reader selects a milestone. Release notes remains on screen, but its design prerequisite belongs to another milestone. Should the reader still be able to open it?

<img src="../images/app-reader.svg" width="600" alt="A milestone filter hides the design task from the list. The release notes drawer still resolves it from the shared project. A task outside the share is unavailable.">

Yes, when the prerequisite is part of the share. [Shared.tsx](../../web/src/app/Shared.tsx) builds the lookup index from the complete set of tasks supplied to this reader.

```ts
const index = createMemo(() => new Map(props.data.tasks.map((t) => [t.key, t])));
const current = () => props.data.tasks.find((t) => t.id === selected());
```

The list and board use a separate derived collection. Changing a filter changes what the reader is browsing without changing which tasks the drawer can resolve.

```ts
const tasks = createMemo(() => props.data.tasks.filter((t) => matches(t, filter(), names())));
const [by, setBy] = createSignal("default");
const groups = createMemo(() => sharedGroups({ ...props.data, tasks: tasks() }, by()));
```

### The reader switches to Board

The list and board share their filter, grouping and order. The menus are the app's own: [FilterBar.tsx](../../web/src/app/FilterBar.tsx) never imports the store, which a shared page lacks. [sort.ts](../../web/src/data/sort.ts) orders tasks within each group, and equal values retain their order.

Project order is the saved rank. In the app, dragging writes a rank only while that order is on. Under another, a drop can change status, track or milestone. Filter and order stay in memory until a reload.

A card is a button with dragging disabled. Pressing Enter opens the same read-only dialog as selecting a list row. The drawer keeps a trail of task IDs for navigation between visible blockers. A task outside the shared response cannot enter that index. The server also checks access on history requests.

### The owner withdraws the link

[watchShared](../../web/src/data/shared.ts) reads the fragment token through the shared API. Project, version, ticket and history reads use GET. The shared page never needs the account’s private workspace snapshot.

Each project read gets a turn number. A late response is useful only while the reader is still active and no newer request has overtaken it.

```ts
const mine = ++turn;
const wanted = () => !stopped && mine === turn;
```

A missing share stops the watcher and switches the page to its unavailable state. Opening another fragment reloads the reader. See [read-only sharing](sharing.md) for the access checks and the fields returned to readers.

## From a pasted screenshot to evidence

A reviewer pastes a screenshot into the Release notes task. The browser has to decide whether the clipboard contains a file the reviewer meant to attach. Copying formatted text can also put a picture of the selection on the clipboard.

[data/files.ts](https://github.com/cloudy-native/stephen.cloud/blob/main/web/src/data/files.ts) gives plain text precedence. A normal paste should leave the words in the editor.

```ts
export function filesIn(data: DataTransfer | null): File[] {
  if (!data || data.types.includes("text/plain")) return [];
  return [...data.files];
}
```

### The file and the note travel separately

1. **Reserve the upload.** The browser sends the task ID and the file’s name, type and size to the API. The response supplies a file record and temporary upload instructions.
2. **Send the bytes.** The browser uses the returned address and headers to upload the file directly to storage. A rejected upload produces an error for that file.
3. **Attach the result.** The note or check uses the successful file records. If one file in a batch fails, the other successful uploads remain available.
4. **Open the evidence.** Stephen requests a temporary read address. The browser can display common raster images inline. Other types download.

```ts
const res = await send(upload.url, { method: "PUT", headers: upload.headers, body: f });
if (!res.ok) throw new Error(`the upload was refused (${res.status})`);
return file;
```

A read address lasts 15 minutes. The client caches its promise for 13 minutes, leaving a margin before expiry. Two components asking for the same file can share the pending request. A rejection evicts that promise so a later attempt can succeed.

That address is temporary and works for anyone who has it, so the app never puts it in the address bar. A picture opens at `/files/<id>/<name>`, a small page of its own. It asks for a sign-in and looks the file up in your workspace on each visit, so [the link you copy](attachments.md#a-files-address) lasts and lets nobody else in.

## Markdown

A screenshot attached to a check is deliberately fetched from storage. An image address in a log copied from a third party has a different origin. Simply opening the task should never contact that third party.

[markdown.ts](../../web/src/data/markdown.ts) uses `marked` to split the text into tokens. The app builds a restricted tree of elements and text nodes. Raw HTML remains visible as text. The image token becomes a link that the reader can choose to open.

```ts
case "link":
  return link(t.href, kids());
case "image":
  return link(t.href, [t.text || t.href]);
```

Every text that people and agents write goes through this one path: a task's description, notes, work log, steps and outcome, and a project's brief, rules, stage note, milestone and place descriptions and session summaries. `Markdown` in [Markdown.tsx](../../web/src/app/Markdown.tsx) shows a text. `MarkdownField` shows one that can be changed: it turns into its source when pressed, and back when left. What is stored, and what agents get over MCP, is always the source. Tooltips and one-line headlines show the plain text.

The link helper permits HTTP, HTTPS and email links. An unsupported scheme leaves the reader with the label. Code and tables wrap to fit the drawer.

The deployed [content security policy](../../infra/lib/constructs/web.ts) adds a second check. It restricts scripts to the app’s own files and allows connections to the app, Cognito, the live socket and the configured file origin. Forms can submit to the app and GitHub for the [GitHub connection](github.md). The theme script runs from [theme.js](../../web/public/theme.js) before first paint, keeping startup compatible with the restriction on inline scripts.

## Rows that line up

Imagine a list where the top task has a **→ Done** button and the next task still needs evidence. If each row sized itself independently, the two status labels could sit in different places. Home uses a single grid for the list and lets every row inherit its columns.

These two rules in [pivot.css](../../web/src/app/pivot.css) give the title the flexible column. The other cells share the space needed by the widest item in their column.

```css
.tlist { display: grid; grid-template-columns: auto minmax(64px, auto) minmax(0, 1fr) repeat(5, auto); }
.tlist li { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: center; border-radius: 6px; }
```

A row without the button still reserves its place. Needs you steps keep their own answer controls. Links and artifacts use the same alignment technique. In a narrow list, the title gets its own line and can wrap to two lines. The full title remains available in the tooltip.

The command bar has a similar problem. Its results align the icon, title, key and status or stage. Commands can put shortcuts in those last columns. On a phone the key and status move below the title.

## Long lists on the Project tab

A project can collect dozens of artifacts and sessions, and the boxes below them would be far down the page. `Few` in [Few.tsx](../../web/src/app/Few.tsx) draws milestones, places, artifacts, agent sessions and share links: the first ten rows, and a button with how many more there are. A milestone or place you just added shows even if it sorts below the tenth, so it doesn't seem to vanish. The task list and the board show everything, since dragging needs every row.

Sessions are split before they are cut, so each group has its own ten. `GET /api/projects/{id}/sessions` gives each one the `state` [History](history.md#by-session) uses. `running` ones are **Active** and come first, also in the query, which returns at most 50. The rest are **Earlier**, including one that went quiet for an hour without wrapping up.

## Button sizes

A desktop button sits close to the text beside it. [app.css](../../web/src/app/app.css) sets the normal height to 29 pixels and the small list button to 24. At widths up to 600 pixels, the touch rules in [pivot.css](../../web/src/app/pivot.css) give controls a 44-pixel target. The sign-in screen keeps buttons as tall as the fields.

On a board, the Done shortcut appears when the pointer or keyboard focus enters the card. A touch user has no hover step, so the shortcut stays visible when the task qualifies.

## Keyboard and focus

Edit one field and press Tab. Leaving the field starts a save just as the browser tries to focus the next control. A response may replace the stored row object during that handoff. If the app used the object itself as the row’s identity, it could remove the very element that should receive focus.

Stephen keys editable rows by ID, or by position for entries such as Done-when checks that lack their own ID. The row can survive while its data changes.

### A dialog opens inside a drawer

[focus.ts](../../web/src/app/focus.ts) keeps an ordered list of open dialogs. Only the most recent one handles Tab. The code checks which controls are currently reachable so hidden or disabled fields drop out of the sequence.

```ts
const all = reachable(dialog);
if (!all.length) return dialog.focus();
```

If there are no reachable controls, focus goes to the dialog itself. Otherwise Tab wraps forward and Shift-Tab wraps backward. Arrow keys move through menus and choices. When a task closes, the app can locate its row again by the navigation ID.

## Adding to a task's links

The **+** beside Links opens a menu. Choose a pull request, another web link, a dependency in either direction or a build when GitHub is connected. Only the selected form opens. Its first field takes focus.

A successful save, Cancel or Escape returns focus to **+**. A failed save leaves the entered values in place. Choosing another task closes the old form. When a new prerequisite moves into **Before it can start**, a toast explains where to find it.

### Why two GitHub addresses behave differently

A GitHub Actions run identifies a particular execution. A workflow page can represent many executions, so the app still needs a branch, tag or commit. [LinkFields](../../web/src/app/IssuePanel.tsx) decides which form to show after checking the task and the GitHub connection.

```ts
if (!isBuild(link) || !isOpen(props.issue.status) || !(await seesBuilds())) return addRef(id, link);
// A workflow runs on something: ask what, in the fields for a build.
if (isWorkflow(link)) return props.onWorkflow(link), false;
const added = await addBuild(id, { workflow: link, ref: "" });
```

On an open task with GitHub connected, a run can become a build prerequisite immediately. A workflow address opens the build form with the address filled in. For a closed task or a workspace without GitHub, the app keeps the address as a link.

## Logo and icons

The small tag in the browser tab and the mark beside the sign-in form come from [logo.ts](../../logo.ts). The amber top and white face frame a dark S. [Logo.tsx](../../web/src/Logo.tsx) draws the mark in the app. The icon generator adds a blue square behind it.

The browser favicon has its corners drawn in. For a home-screen icon the device may crop the image to a circle, so the generator scales the tag down and leaves the outer square intact. Run `bun scripts/icons.ts` after changing the master shape. The [generator](../../scripts/icons.ts) writes the assets that ship with the app and website.

## Secure by design

### Getting in

Aurora sits in a private network with encrypted storage. Using the Data API requires both AWS permission and the database secret.

API Gateway verifies Cognito credentials for account requests. Stephen checks agent tokens, share tokens and GitHub signatures separately. Public endpoints serve the app, health checks and authorization setup.

Settings shows a new agent token once and stores its SHA-256 hash. OAuth clients instead ask for consent and renew hour-long access tokens.

<img src="../images/consent.webp" width="380" alt="Let Claude use your Stephen? A choice between read and write or read only, and an Allow button">

Both methods support read-only access. Stephen rejects writes before running the tool. Revocation takes effect on the next request. Agent credentials cannot call the workspace web API, mint tokens or create shares.

A [share link](#a-reader-follows-a-blocker) grants read access to one project until expiration or revocation. Anyone holding the link can use it. Stephen stores only its hash.

<img src="../images/tokens.webp" alt="Settings: three connected agents, one of them read-only, each with a Revoke button">

### What agents can do

Deletion requires the agent to repeat the key. A project must also be an idea, abandoned or retired.

The database records changes and their authors in the same transaction. The app and agents can read and append history but cannot erase it. It goes only when you [delete your whole account](accounts.md#deleting-an-account), which no agent can do. Deleted tasks leave their text in history. List order and the daily plan are exceptions.

<img src="../images/history.webp" alt="A project's History: each change with its time, who made it, and the value before and after">

The app renders [Markdown](#markdown) as elements and text. Database queries pass user input as parameters.

### What Stephen can reach

- **Jira.** The [import client](../../services/jira/tests/read_only.rs) permits GET on selected Atlassian paths without redirects. Stephen encrypts stored credentials with a key outside the database.
- **GitHub.** The [GitHub app](github.md) reads PRs, checks, builds, releases and alerts. Release permissions cover code, but the client has no code-reading request. Redirects stay on the GitHub API. Signed webhooks prompt a fresh read. Agents never receive PR titles or alert text.
- **Issue imports.** [Tests](../../services/trackers/tests/read_only.rs) restrict GitHub and Linear imports to reads. The one-time tokens are discarded.
- **Push.** Notifications are encrypted for the receiving browser. The sender accepts only supported push services.

### If something is lost

Aurora retains 35 days of backups. A separate bucket keeps nightly exports after stack deletion. Exports list attachments. The files themselves live in another retained bucket with 30 days of recovery after deletion.

## Keeping workspaces apart

Each account gets a workspace. What happens if a query forgets to filter by workspace?

<img src="../images/app-workspaces.svg" width="600" alt="Postgres returns only Ana’s two tasks to her agent even when the query omits the workspace filter.">

1. **Identity.** The API derives the workspace from a sign-in or token. The caller cannot choose it.
2. **Rows.** [Postgres row-level security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) limits each transaction to its workspace. Without one, the app role sees no rows.
3. **Links.** Foreign keys include the workspace, so a task cannot reference another workspace’s project.
4. **Secrets.** A copied Jira token or GitHub key cannot decrypt in another workspace.
5. **Files.** The API checks ownership before issuing a 15-minute address for a private file.

[Postgres integration tests](../../services/api/src/tests/tenancy.rs) use another workspace’s IDs in API routes and MCP tools and check for both data disclosure and unintended writes.

## What this doesn't cover

- **Owner access.** Identity lookups, provisioning, migrations, backups, file cleanup, account deletion and recovery need broader database privileges. The API drops them for workspace transactions. [Tests](../../services/db/tests/tenancy.rs) guard the exceptions. The AWS account owner still controls the data.
- **Shared capacity.** One workspace can slow another. Public deployments can apply workspace quotas, per-IP firewall rules and limits of 60 calls per minute and 2,000 per day per agent token. They also refuse made-up agent tokens without asking the database.
- **Audit status.** No external firm has audited Stephen. [Report a problem](https://github.com/cloudy-native/stephen.cloud/issues).

## Try these interactions

Use a local demo or a disposable project for these experiments. Two signed-in tabs need the API backend to exercise live updates.

| Try this | Watch for | Where to look first |
| --- | --- | --- |
| Open a task from Home, then press Back | One step returns to Home | `writeUrlSoon` and `followAddress` |
| Change a title, then undo | A second edit restores the original title | `updateIssue` and `history.ts` |
| Save in one tab while another reads | The second tab refreshes when its version falls behind | `onVersion` and `readAll` |
| Move an open prerequisite to Done | The waiting task’s start gate changes | `nextGate` |
| Add only spaces as evidence | The quick Done button stays hidden | `unmetChecks` |
| Filter out a blocker in a shared project | The drawer can still follow it within the share | `SharedView` and `sharedBlockers` |

The repository includes browser fixtures. [wake-check.mjs](../../web/scripts/wake-check.mjs) holds the first request open, simulates a resume response and covers fast and failed loads. [reader-check.mjs](../../web/scripts/reader-check.mjs) exercises the list, board, keyboard navigation and update notice at four widths. The first uses a local development server. The second reads the built app.

For the next layer down, follow [live updates](live-updates.md), [workspace isolation](accounts.md) or [the history of a change](history.md).

For a private installation, see the [license](../../LICENSE), [installation guide](../install.md) and [agent setup](../agents.md).
