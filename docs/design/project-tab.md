# The Project tab

The **Project** tab shows what a project is for and everything that belongs to it, from its brief to its agent sessions.

## Text

Every text that people and agents write goes through [one safe path](app.md#markdown): a task's description, notes, work log, steps and outcome, and a project's brief, rules, stage note, milestone and place descriptions and session summaries. `Markdown` in [Markdown.tsx](../../web/src/app/Markdown.tsx) shows a text. `MarkdownField` shows one that can be changed: it turns into its source when pressed, and back when left. What is stored, and what agents get over MCP, is always the source. Tooltips and one-line headlines show the plain text.
