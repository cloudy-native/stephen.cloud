# Fields

A task can hold its own dates and numbers, such as `{"Uploaded": "2026-12-20", "Stayed to watch %": 41.5}`, so that lists sort by them.

- **Where.** `issues.fields`, one JSON object by name (`0035_fields.sql`). A JSON number is a number, and text is always a date
  as `YYYY-MM-DD`, so the value says its own type and both sort as they are. There is no list of fields a project has: the names
  in use are read from its tasks, for the app's suggestions and sort menu and for `checkin`.
- **Writing merges.** A patch names the fields to change, and `null` removes one. The rest stay, so two sessions that each record
  one number on a task don't undo each other. `merge_fields` in Postgres does it inside the `UPDATE`, for the app and MCP alike, and
  `mergeFields` in [fields.ts](../../web/src/data/fields.ts) does the same for the optimistic update and the offline demo.
  Removals go first, so an undo can take out a new spelling and put back the old one.
- **Names** match in any case and take the latest spelling. The unit goes in the name.
- **Limits.** 20 fields on a task, names of 1 to 50 characters, numbers below 1e15. `merge_fields` refuses anything else as a 400
  that says what to send.
- **Sorting.** In the browser ([sort.ts](../../web/src/data/sort.ts)), where tasks without the field come last in both directions.
  Over MCP, `search` with `sortBy` leaves them out and sorts in SQL. If one name holds both types, each type sorts on its own.
- **Like any other edit**, a change is in the [history](history.md), reaches open tabs over the [WebSocket](live-updates.md),
  and comes back with a deleted task. Fields are also in the export, as columns in the CSV, and on [shared pages](sharing.md).
