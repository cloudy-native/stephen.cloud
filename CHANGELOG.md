# Release notes

What changed in each version of Pivot, newest first. Published at [pivot.dinsor.org/releases](https://pivot.dinsor.org/releases/).
New versions are added by [scripts/release.ts](scripts/release.ts) from the "Release notes" section of merged pull requests.

## 1.14.0 (2027-01-01)

- Filter a shared project by label, and copy the address to send someone straight to their tasks.
- Sort tasks by when they were made or last changed, or by priority, status or title, in a project's list and board and in Tasks.
- Filter tasks by type and track, and find the ones without a track, milestone or label.
- Shared projects have the same filters and sorting as the app.

## 1.13.0 (2026-12-31)

- Agents can set a task's labels, when they add it or later.
- Agents can move a task to another project.
- Fix agents not being able to clear a task's description.
- Agents can rename a track, describe it, close it or mark which track replaces it.
- Agents can change a recorded artifact: its name, location, status, milestone and more.
- Agents can search tasks by label and priority.
- Agents see the labels a project already uses when they check in.

## 1.12.0 (2026-12-30)

- The home page and the first docs page show what to type in your agent through the day.

## 1.11.0 (2026-12-29)

- Delete your account and all its data in Settings.
- The privacy page says what Stephen stores, who can read it, and how long backups keep a copy after you delete your account.
- Files on tasks open at a short address that never expires, so you can copy it into a note or a pull request. Only someone signed in to your workspace can open it.
- Agents can give you that address for any file.
- Open /info on your app's address to see which version, date and commit it runs.
- Fix slow responses for people and agents in Asia, the Middle East and Africa by answering from servers closer to them.

## 1.10.0 (2026-12-29)

- Agents can attach screenshots and other files to their work log or as evidence, and open the ones you attached.
- Attach pictures and files to a task's notes: pick them, paste a screenshot, or drop them in.
- Use a picture or file as evidence for a Done-when check.
- Free workspaces hold 100 MB of files, up to 10 MB each.
- Fix missing wake-up feedback when the workspace takes more than two seconds to load.
- Fix Codex being refused its own task on the next prompt of the same chat.
- Fix agents removing each other's tasks from the day's plan when they save an older copy of it.
- Agents can add or remove single tasks on the day's plan without resending all of it.
- Wrapping up a session adds to tomorrow's plan instead of replacing it.

## 1.9.0 (2026-12-29)

- Shared boards fit the screen without sideways scrolling and use the same compact controls as the project workspace.
- Shared tickets show project, track, milestone, due date, type, priority, labels and timestamps in labeled rows.
- Agents can see open tickets that share a pull request, an exact build run or a dependency when planning your day.
- Show how Stephen guides a day across AI projects
- Restore related-work planning, fast follows and handoffs to main
- Show the same app update notice on shared read-only pages
- Fix missing planning results when Stephen connects late in Codex by adding an optional recovery helper.

## 1.8.0 (2026-12-27)

- Share a project with a link: anyone who has it can read the project without an account, and follow along live.
- Give a share link an end date, or remove it at any time to stop it at once.
- Readers can open ticket details and see when public fields changed without exposing private notes, actors or old text.
- Readers can filter and group tickets, follow blockers and see progress diagrams.
- Readers can sort tickets by priority, status, title or latest update and restore the default order.
- Readers can switch between list and board, open cards in the read-only drawer and keep their filters and ordering.

## 1.7.0 (2026-12-26)

- The GitHub use cases in the docs now show which of your tasks wait, and what frees them, beside the steps.
- The video on the home page shows the app as it looks now, with the drawings of what a task waits for, the GitHub steps and the history.
- The key to the shapes in History is now at the top, above the sessions.
- Fix messy search results: every result has the same height, and keys and statuses line up.

## 1.6.0 (2026-12-26)

- Add a pull request to a task from the + beside its links.
- Paste the address of a GitHub Actions run as a link, and the task waits for that build.
- Buttons are smaller, only a little taller than the text beside them.

## 1.5.0 (2026-12-25)

- The article on how Stephen is built is up to date, with diagrams and screenshots.
- Fix the board showing lanes with nothing in them while you filter.
- On a phone, board lanes now show only the statuses that have a task.
- The source code now lives at github.com/cloudy-native/stephen.cloud. Links to the old address still work.
- Fix pull requests that stayed open in Needs you after their GitHub repository was renamed. Links on your tasks now follow the new name.
- Fix news about all pull requests stopping when one repository had been renamed.
- The website's About page now says who makes Stephen.
- Watch a two-minute film about a day with Stephen on the website's home page.
- The website now points you to running your own private instance today, and says that hosted sign-ups are coming soon.
- Fix the install guide and settings file, which still used the old product name: settings now start with `STEPHEN_`, such as `STEPHEN_REGION`. Your old `PIVOT_` settings keep working.
- Fix the folder name in the steps for trying Stephen without AWS.
- New installs are named Stephen in your AWS account. If your stack is named Pivot, add `STEPHEN_STACK=Pivot` to `infra/.env` before you update.
- The license now says plainly that hosting Stephen as a service for others, free or paid, needs written consent first. Running it for yourself or your own team or organization is still free.
- Deploying your own Stephen now asks before it changes the address of a running one, because that breaks its passkeys.
- You can set your AWS account number, and deploys stop if you are signed in to a different account.
- Opening sign-ups to everyone is no longer an option for your own Stephen; invite people instead.
- Pull requests in your name with unresolved review comments show under Needs you, with how many there are.
- A task's links say how many review comments on each pull request are unresolved, and agents see the number too.
- Settings says when your GitHub app was made without a permission Stephen now asks for, and Reconnect makes a new one without losing your links.
- Make a task wait for a GitHub Actions build. It stays blocked until the build passes, comes to Needs you if it fails, and links to the files the build made.
- Publish a release on GitHub and the milestone it is named after closes, with the release listed under it. If tasks are still open, the standup asks where they go.
- Security alerts from GitHub become tasks: one for each package to update, code scanning finding or leaked secret. They close by themselves when GitHub says the problem is fixed.
- See at a glance what a task waits for and how close it is, drawn as lines that meet at what opens next, in lists, on the board and in the task.
- History has a drawn key for its shapes.
- Fix Connect GitHub and Reconnect, which did nothing.
- When something goes wrong with GitHub in Settings, the reason stays on the page.
- Fix waiting for a build in a project with several GitHub repositories, or one that was renamed: choose the repository in the form, and a renamed one counts once.
- The docs are split into shorter pages, with a new one for fixing problems.
- Seven use cases show, step by step, who does what between you, your agents, GitHub and Stephen.
- Fix task links, artifacts and the lists on Home so that everything lines up in columns. Point at a cut title to read all of it.
- A task's Links section now shows only its links; press the + beside it to add a link, a blocking task or a build to wait for.
- Move a task without checks to Done in one click, from Home, the board or the open task.
- The button that finishes a task now says → Done instead of Close.

## 1.4.0 (2026-12-24)

- Fix notifications: they can be turned on now, and pressing one opens its task.
- Fix Done-when checks on a phone: each check reads normally, with its evidence underneath.
- Fix the large empty gap in a task that needs you.
- Fix buttons that ran off the screen on Shelf and Ideas on a phone.
- Buttons, menus and fields are easier to tap on a phone, and typing in a field no longer zooms the page.
- On a phone, a task's close button stays on screen while you scroll.
- Long evidence shows in full instead of being cut off.
- In History, the link that opens a task is now above its changes, so you don't scroll past them to reach it.
- Pivot has a new logo, in the app, on the website, in browser tabs and on your home screen.
- In History, press a task's number to open it.
- History updates while you watch: new sessions and changes drop in, and a running session glows when its agent does something more.
- Running sessions in History show how long they have been going, minute by minute.
- Fix live updates getting lost when one request failed.
- An open tab tells you when a new version of Pivot is ready, with a button to reload.
- Settings and the first steps on Home show a newly connected agent or GitHub right away.
- "Since yesterday" on Home points out new sessions and keeps counting how long running ones have been going.
- Fix "2h ago" and "today" standing still in a tab left open.
- Pull down to refresh when you open Pivot from your phone's home screen.
- Refresh from the menu under your name, or from the command bar.
- When you connect GitHub, tasks in Doing whose pull requests had already merged move to Verify too.
- Agents now get a link to every task and project, so they can point you straight to it.
- Open an artifact straight from its task, or copy where it is if it isn't on the web.
- The task list and the board now show when a task is blocked, and by which one.
- Descriptions, notes, work logs and steps now show their Markdown: bold, lists, code, tables and links.
- Fix very long names, labels and checks being accepted: every text field now has a length limit.
- Deploy a hosted trial with `PIVOT_PLAN=free`: each workspace gets quotas and each agent token a call limit, and Pivot says how to make room when one is reached.
- Fix the command bar listing commands before matching tasks, and repeating its headings.
- Fix Escape saving half-typed evidence, places and labels.
- Fix Tab leaving an open dialog, and losing your place when one closes.
- Fix the selected task not showing on Home, and `j` getting stuck there. Tab now reaches every task, and Enter opens it.
- A small command line tool, `pivot`, lets CI and agents without MCP see what's next, start tasks, log work and close them with evidence.
- Import a GitHub repository's or a Linear team's issues as tasks. Pivot only reads from them, and importing again adds just the new ones.
- Pivot's pages now tell the browser to run only Pivot's own code, so text from agents can never run as a script.
- Fix deploys ignoring a misspelled setting in `infra/.env`: they now stop and name it.
- Rename a milestone, change its date and say what done looks like, right in the Project tab.
- Agents can change and close milestones, and say so when a new name makes a new milestone.
- Fix the weekly review, which couldn't move a milestone's date.
- See the milestone a project is heading for above its tasks: its date, how much is done and what waits for you. Press it to see only its tasks.
- Group the task list and the board by milestone, and drag tasks between milestones.
- Milestone labels show their date, and turn red when it has passed.
- Home shows the milestones coming up across your projects, with how far each one is.
- The standup speaks up when a milestone is late, due within a week with open work, or finished but still open.
- Closing a milestone asks where its open tasks go, and one Undo puts everything back.
- See what came out of a milestone: its builds, docs and other artifacts are listed under it.
- History marks the day a milestone was reached, and how early or late it was.
- Agents see how far each milestone is when they check in, and pick up tasks for one that is late or due within a week sooner. Your Today plan and high priority still come first.
- Agents can list the tasks in a milestone.
- A new skill, `pivot-milestone`: ask your agent to plan a version or launch, say whether you'll make the date, or close it.
- The guide explains how to use milestones, and the demo projects show them.
- The docs have up-to-date screenshots, and 16 new ones, including Pivot on a phone.
- A new docs page explains every word Pivot uses, with pictures.
- The docs show every agent skill with an example conversation and a picture.
- The guide has short clips that show how answering, closing, dragging, finding and live updates work.
- Fix milestone labels overlapping the priority on board cards in a narrow window.
- The website is now light on every device, instead of following the device's dark setting.
- See how Pivot compares with Linear, GitHub Issues, Jira, Beads and others on the website, with sources and when to pick something else.
- Pivot is now called Stephen, with a new logo and a new website at stephen.cloud.
- The agent skills are now named `stephen-…`: install them again and remove the old `pivot-…` ones.
- The command line is now `stephen`, and still reads your old `PIVOT_` settings.
- History now marks changes the app made by itself as "Stephen (automatic)".
- New accounts are closed by default, so only people you invite can get into your Stephen; set `PIVOT_SIGNUPS=open` to let anyone sign up.
- Invite someone by email with `bun run ops invite`; they choose their own password the first time they sign in.
- Fix Tab in a task's evidence boxes: it goes to the next box instead of jumping to the title.
- Fix the status and priority pickers, which could apply a different choice than the one you had tabbed to.
- Fix lost keyboard focus after closing a task, answering, or reordering Today.
- Press Enter on an open task to move into its panel, and use the arrow keys in menus, stages and badge colours.
- Press ⌘⌫ (Ctrl Backspace) in an empty evidence box to remove its check.
- The website shows how fast Stephen is with real screenshots and measured times, and says how they were measured.

## 1.3.0 (2026-12-23)

- Ask your agent what each session did since Monday, or since you last looked, and it answers from one question, sessions that never wrapped up included.
- Your agents can narrow the history to one agent, to you, or to one kind of change, such as deletes or builds.
- The standup says how long each thing has waited for you.
- Check in, and your agent opens with where the last session stopped.
- Home shows the step an agent needs from you. Answer with one click, or write a reply, and the next session sees it.
- Agents can offer choices when they need a decision.
- Home lists tasks stuck in Doing for 3 days, and the standup offers to verify the ones whose pull requests have merged.
- Agents are no longer handed blocked tasks, and hear when another agent is already on a task.
- Search finds words in notes and work logs, and says how many tasks match.
- Fix a second wrap-up replacing the first session's summary.
- History shows what your agents did across all projects as a river: a lane for each project, a capsule for each session, and a dashed line while something waits for you.
- History starts with a sentence about what happened since you last looked; press a part of it to see only those sessions.
- You can choose the size of your database when you deploy: nano, small or large. Smaller ones switch off sooner and cost less.
- Get a notification when an agent needs you, on every computer or phone you choose, even with Pivot closed. Turn it on in Settings.
- Mute notifications for a project in its Project tab.
- Remove the old working name everywhere
- Every task and screen now has its own address, so you can link to it, bookmark it, reload it, and use Back and Forward.
- Pivot now fits a phone: tasks open full screen and lists show each title and status in full.
- Fix the task status missing from lists on narrow windows.
- Two agents can no longer start the same task: the second one is told which agent has it and must ask you before taking it over.
- Connect GitHub in Settings to see on each task whether its pull requests are open, merged or failing their checks. Pivot only reads and can't change anything on GitHub.
- A pull request with a task's key in its title or branch now links itself to that task.
- A task moves to Verify by itself when its last open pull request merges.
- Needs you now lists the pull requests waiting for you to review or merge.
- Close a task in one click, from Home or its panel, once every Done-when check has evidence.
- Filter a project's tasks by status, priority, milestone and label, in the list and on the board.
- See tasks from every project on one screen with Tasks in the sidebar, starting with what is in Doing.
- Labels now show in lists and on cards, and search finds tasks by label.
- Home now shows what your agents did since yesterday: each session, the tasks it touched and what it cost.
- See what your agent sessions cost, by project and week, under Cost in History.

## 1.2.0 (2026-12-23)

- History shows what changed, when, and which person or agent did it, for a task, a project or everything.
- Ask your agent "what changed on this project since Monday?" It answers with the new `changes` tool and the `pivot-whats-changed` skill.
- Export one project or your whole workspace as JSON, or tasks and history as CSV.
- The website has a new home page and these release notes. Settings shows the version you're running.

## 1.1.0 (2026-12-22)

- Connect claude.ai by adding Pivot's address as a connector and signing in. No token to paste.
- Agents' changes appear in open tabs within seconds. New tasks splash in, moved ones fly to their new place.
- Choose a Light, Dark or System theme in Settings.
- Everyone who signs up gets their own private workspace. It starts empty, with demo projects if you want them.
- Agents can set a new task's priority, links and blockers in one `capture` call.
- Dropping a task asks why. Undoing a delete brings back its notes, links and work log.
- Undo asks before it changes a project that isn't on screen.
- Deploy is one stack with one command, on your own domain if you like.
- The website opened at pivot.dinsor.org, with docs, skills to install and a blog.

## 1.0.0 (2026-12-21)

- The first version called Pivot: a tracker for one person's AI-agent projects.
- Projects run from Spark to Shipped, or get paused, abandoned or retired. Tracks, milestones, tasks and bugs sit inside them.
- Agents work through MCP: they check in, start tasks, log what they did, and hand you the steps they can't do.
- Done asks for evidence. Each task can list checks that need proof before it closes.
- Home shows today's plan, what needs you and what's waiting to be verified.
- 12 agent skills cover routines such as the standup, planning the day and wrapping up.
- Import from Jira, which only reads. Update an earlier import or start fresh, and give tasks their project's key.
- Backups go back 35 days, and a nightly export can be restored.
