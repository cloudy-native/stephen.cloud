# The Project tab

The **Project** tab shows what a project is for and everything that belongs to it, from its brief to its agent sessions.

## Text

Every text that people and agents write goes through [one safe path](app.md#markdown): a task's description, notes, work log, steps and outcome, and a project's brief, rules, stage note, milestone and place descriptions and session summaries. `Markdown` in [Markdown.tsx](../../web/src/app/Markdown.tsx) shows a text. `MarkdownField` shows one that can be changed: it turns into its source when pressed, and back when left. What is stored, and what agents get over MCP, is always the source. Tooltips and one-line headlines show the plain text.

## Long lists

A project can collect dozens of artifacts and sessions, and the boxes below them would be far down the page. `Few` in [Few.tsx](../../web/src/app/Few.tsx) draws milestones, places, artifacts, agent sessions and share links: the first ten rows, and a button with how many more there are. A milestone or place you just added shows even if it sorts below the tenth, so it doesn't seem to vanish. The task list and the board show everything, since dragging needs every row.

Sessions are split before they are cut, so each group has its own ten. `GET /api/projects/{id}/sessions` gives each one the `state` [History](history.md#by-session) uses. `running` ones are **Active** and come first, also in the query, which returns at most 50. The rest are **Earlier**, including one that went quiet for an hour without wrapping up.
