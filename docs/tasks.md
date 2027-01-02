# Projects and tasks

How to find your way through the tasks of a project, see what one is waiting for, and finish it with evidence.

## See the tasks of a project

<img src="images/tasks.webp" alt="The task list of a project, grouped by track">

Above the tasks is the **milestone** the project is heading for: the open one due first. It shows the date, how much is
done, in progress, waiting for you and still to do, and which one comes next. Press it to see only its tasks; press again for
all of them. A date that has passed turns red. Each task shows its own milestone and date.

Tasks are grouped by **track**, an optional line of work, or choose **By milestone**. Drag a row to reorder it or move it to another group. *Later*
sits at the bottom; tick **Show later, done and dropped** for the rest.

Narrow the list with the menus on top: status, type, priority, track, milestone and label. Tracks, milestones and labels appear
once a task has one, and each can also show the tasks without. Type labels in a task's panel, separated by commas.

The last menu sorts the tasks in each group: by when they were made or last changed, newest or oldest first, or by priority,
status, title, or one of the tasks' [own dates and numbers](#give-a-task-its-own-dates-and-numbers). **Project order** is your own order, the one you drag tasks into. While another order is on, dragging moves a
task to another group but doesn't change its place.

The board has the same menus, without status, since that's its columns. A project keeps its filter and order on both until you
reload the app.

## Use the board

<img src="images/board.webp" alt="The board with one lane per track">

**Board** shows a project's tasks by status, with lanes by track or milestone if you like. Drag a card to change its status, or
between lanes to change its track or milestone. Later and dropped tasks don't appear here. With a filter on, only lanes with a
matching task show. On a phone, lanes also leave out the statuses that have no task.

<a class="clip" href="images/clip-board.mp4">
<img src="images/clip-board.webp" alt="Clip: a card dragged from Ready to Doing">
</a>

## See every project at once

**Tasks** in the sidebar (`g t`) shows every project at once, with the same menus. It starts with what is in Doing.
Projects on the Shelf are left out.

<img src="images/alltasks.webp" alt="The Tasks screen with the open tasks of every project">

## Add a task

**Create** at the top, or `c`, adds a task or bug from anywhere:

<img src="images/create.webp" width="520" alt="The New task dialog with a bug filled in">

## Open a task

<img src="images/task.webp" alt="A task open beside the list, with Done-when checks and fields">

The milestone shows its date and progress, and **Show its tasks** lists the rest of it.

The panel holds the status (and the step and *where*, when it needs you), **Done when** checks with their evidence, links to PRs and
commits, what blocks what, the artifacts it made, and the activity: your notes and each agent's *did / found / next* log.
Press the **+** beside **Links** to add a pull request, another link such as a commit or doc, or to say what the task waits for.
Paste the address of a GitHub Actions run there and the task waits for that build, if GitHub is connected.
Press an artifact with a web address to open it, or copy its path. `j` and `k` move to the next task with the panel open.

Descriptions, notes, work logs and steps show their Markdown: bold, lists, code, tables and links. Press a description to edit
it. HTML shows as the text it is, and a picture shows as a link.

Every task has its own address, such as `/t/TIDE-12`, and so does every screen (`/p/TIDE/board`, `/history`). Paste one
into a message or a PR, bookmark it, or reload: Stephen opens the same place, after sign-in if needed. Back and Forward move
between screens and the tasks you opened. An old Jira key in the address still finds its task.

## Give a task its own dates and numbers

Some facts are worth comparing between tasks: the day a video was uploaded, or how many viewers stayed to watch. Press
**+ Date or number** in a task's panel, name it, and give it a date or a number. Put the unit in the name: *Stayed to watch %*.
Names the project already uses are suggested.

The list and the board can then sort by it, such as *Uploaded, newest first*. Each task shows its value while they do, and tasks
without one come last. Empty the field to remove it. A task holds up to 20, and your agents can set them too.

## See what a task waits for

A task that waits for something shows it as a small drawing, in the list and on the board, with a dot and a line for each thing:

- **Lines into an arrow** are the tasks and [builds](github-cases.md#a-task-waits-for-a-build) it waits for. The arrow fills when it can start.
- **Lines that split and meet at a ring** are its own [Done-when checks](#finish-work-with-evidence). The ring fills when it is
  ready for Done.
- **A dashed line** isn't in yet, and a **solid green** one is. A **blue dot with a ring** is under way. An **orange** one needs
  you, and a **red cross** failed.

The words beside it name only what is in the way, such as TIDE-3. Open the task to see all of it, line by line. Set what waits
for what in a task's panel, with the **+** beside **Links**: **Blocked by a task**, **Blocks a task** or **Wait for a build**.

<img src="images/blocked.webp" alt="A task list: lines from what TIDE-6 waits for join at an arrow, one with a red cross, and TIDE-4 waits for ci.yml">

<img src="images/waits.webp" width="460" alt="TIDE-6 open: before it can start, two tasks, a failed build and a passed one, each with a line to the arrow">

## Finish work with evidence

<img src="images/evidence.webp" alt="Dialog: mark TIDE-1 Done without evidence for 2 checks?">

**→ Done** finishes a task in one click, from Home, from the open task, or from its card on the board (point at the card to see the button). A task without
Done-when checks has the button all along. One with checks gets it once each has evidence: a link, a test run, a note.
Setting the status to Done without evidence works too, but Stephen asks first. *Don't ask again* applies to that project; turn it back on in its **Project** tab.

Evidence for the last check, then **→ Done**:

<a class="clip" href="images/clip-evidence.mp4">
<img src="images/clip-evidence.webp" alt="Clip: evidence typed for the last check, then the task moved to Done with one click">
</a>

Dropping a task asks why, or which task replaces it. Deleting is for mistakes: undo (⌘Z) brings the task back whole,
with its notes, work log, links, blocks and place on Today. Stephen keeps a deleted task for 30 days for this, and its
[history](history.md) for good.

## Attach pictures and files

A note can carry files, and so can a check: a screenshot is often the best evidence there is.

- **On a note**: press the paperclip beside *Add a note*, paste a screenshot, or drop files there. Add words if you like, then
  save the note.
- **As evidence**: press the paperclip beside the check, or paste into its evidence box. The check then counts as having evidence.

Pictures show in place, and open larger on a page of their own when you press them. Other files download. **×** takes a file off, and undo puts it back.

Every file has an address you can copy and paste into a note, a pull request or a chat: right-click it and copy the link. It
doesn't expire, and it asks for your sign-in, so nobody else can open the file with it.

Agents can do both too: [attach a file](agent-tools.md#files) to their work log or as evidence, and open the ones you attached.

A file can be up to 100 MB. On the Free plan it is 10 MB, and 100 MB for all of them; files you remove make room within a day, and those
of a deleted task after 30 days. People with a [share link](#share-a-project) don't see files.

## Tell agents what they need to know

<img src="images/project.webp" alt="The Project tab with badge, brief, rules and milestones">

The **Project** tab holds the brief (what and why) and rules ("never push tags without asking") that every agent session
reads first. Below are milestones, where you change a name, a date or what done looks like in place, and mark one done or
dropped. Then **places** (where the work lives, which is how an agent finds the project), artifacts and past agent sessions.
[Milestones](milestones.md) says how to use them.

The brief, the rules and what done looks like for a milestone show their [Markdown](#open-a-task), as do the notes on places,
session summaries and the reason a project is paused. Press a text, or **Edit**, to change it.

Each list shows its first ten, and **more…** shows the rest. Agent sessions come in two groups: **Active** for agents at work
now, then **Earlier** for the rest, whenever they started. A session that has been quiet for an hour counts as earlier, also if
it never wrapped up.

## Share a project

**Share**, on the **Project** tab, makes a link that lets anyone who has it read the project, without an account. They can't
change anything, and the page updates while they watch.

Readers have the same menus above the tasks as [you do](#see-the-tasks-of-a-project), to filter and to sort. What they choose only
affects their own view.

1. Say who it's for and how long it should work: 7, 30 or 90 days, or until you remove it.
2. Copy the link. It is shown only once, because Stephen keeps no copy. If you lose it, make another.
3. **Remove** ends a link at once, also for someone who has the page open.

| They see | They don't see |
| --- | --- |
| The project's name and stage, tracks and milestones | The brief and rules, which are written for agents |
| Every task: title, description, status, priority, labels, its own dates and numbers | Notes, the work log and attached files |
| Done-when checks with their evidence, and why a task was dropped | What a **Needs you** step asks: the task only says *Waiting* |
| Links on a task, such as pull requests | Places, artifacts, sessions, costs and private history |
| Which tasks of this project it waits for | Your other projects, and tasks about security alerts |

Choose **Board** to see shared tasks in status columns. Select a card to read its details. Cards cannot be dragged or edited. On narrow screens, statuses stack vertically. Switch back to **Tasks** without losing your filters or sort order.

Use **Group by** to put all matching tasks under their track or milestone, including finished tasks. Tasks without one appear last.

Filters work together, on the list and the board. Choose **Clear filters** to see everything again.
The label you choose is kept in the page's address, so you can copy the address and send someone straight to their work.
It only picks what is shown first: whoever has the link can still see the whole project.

Open a task in the read-only drawer to see its details and history. The drawer lists project, track, milestone and its due date, type, priority, labels, the task's own dates and numbers, and when it was made and last changed. History shows when public fields changed, including status and priority changes. It omits names and earlier text.

The diagrams beside tasks show what is blocking them or how many checks still need evidence. Open the drawer to follow each line.

Select a task under **Blocked by** to read it even if your filters hide it. **Back** returns to the previous task.

Read through descriptions, evidence and links before you share: whatever is written there is shown as it is. Whoever has the
link can pass it on, so make one for each person, and you can remove one without the others. A project can have 20.
Search engines are asked not to list the page.

## Work the way you like

**Settings → How you work** holds what's true for every project: your priorities, your work style ("small PRs, ask before
touching CI") and an optional persona. Agents get all three from `checkin` and `standup`.

<img src="images/workstyle.webp" width="560" alt="Settings: persona, priorities and work style">
