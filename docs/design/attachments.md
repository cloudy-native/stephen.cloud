# Files on tasks

A file hangs on a note, or on a Done-when check as evidence. For what people see and do, see
[Attach pictures and files](../tasks.md#attach-pictures-and-files).

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API Lambda
  participant P as Aurora
  participant S as S3
  B->>A: POST /api/issues/{id}/files (name, type, size)
  A->>P: a row, if the plan has room
  A-->>B: an address to send it to, for 15 minutes
  B->>S: PUT the bytes
  B->>A: the note with the file's id, or the check
  Note over B,S: Later, to show it
  B->>A: GET /api/files/{id}
  A-->>B: an address to read it at, for 15 minutes
  B->>S: GET the bytes
```

## Where a file is

- **The bytes** are in a private S3 bucket of their own, under `<workspace>/<file>`. They never pass through a Lambda, so
  the 512 KB limit on requests stays. The bucket's address is in the app's Content-Security-Policy, for pictures and uploads.
- **The row** in `attachments` (`0033_attachments.sql`) has its name, type and size, the task and the note.
- **On a check**, the check's own `files` list holds the ids. The check still counts as met by its words, everywhere that
  asks, so a check that gets a file and has no words gets the file's name.
- **A note that is only files** says "Attached" and their names, so history and agents can read it too.

## A file's address

`/files/<id>/<name>` is a page of the app (`FilePage.tsx`). It is what a picture opens, what *Copy link* copies, and what agents get
as `page`. The id finds the file; the name is there for people, and the page puts the right one back.

The page signs in like the rest of the app, asks `GET /api/files/{id}`, and shows the picture from the signed address, or a button that
downloads anything else. So the address bar never has a signature, a bucket name or an end date, and every opening checks the
workspace again. CloudFront serves the app for all of `/files/`, since a name with a dot would otherwise be looked up as one of the site's own files.

Why not the alternatives:

- **A redirect from the API** ends on the signed address, in full view. The browser also has no sign-in to send with a plain link:
  the app keeps its token in the page, not in a cookie.
- **Bytes through the API** would meet Lambda's 6 MB limit and be paid for twice.
- **CloudFront with signed cookies** in front of the bucket gives clean addresses for the bytes too, but needs a key pair to look after, a second
  host so files stay off the app's own, and cookies that say which workspace.

The signed address is still what the picture itself loads from, so *Copy image address* gives that one.

## Who can read one

- The API looks the file up in the caller's workspace, under row-level security, before it signs anything. The key in the bucket
  is made from that workspace's id, not from what the caller sent.
- **A signed address is the permission.** Whoever has it can use it until it runs out, 15 minutes later. One for sending
  is good for that key, type and exact size: S3 refuses anything else.
- **Only PNG, JPEG, GIF, WebP and AVIF open in the browser.** Everything else downloads, HTML and SVG included, and all of it comes
  from S3's address, never the app's, so a file can't run script as Stephen.
- **A [share link](sharing.md) shows no files**, and the check's `files` list is left out of what it reads. A file's name does
  show if it is the evidence.
- Files are not scanned for viruses.

## Agents

`attach` signs the same upload address, and `open_file` the same download address, under the token's workspace. A read-only token can
open files but not attach. `log` and `verify` then take the ids, and refuse one that is another task's or already on a note. The bytes
don't go through MCP, which would put them in the agent's context and in a Lambda. Nothing checks that they arrived: an agent that skips the
upload leaves a file that doesn't open.

## Limits

`enforce_file_quota` refuses the row, so before anything is sent. The numbers are in `plan_limit()`.

| | `own` | `free` |
| --- | --- | --- |
| One file | 100 MB | 10 MB |
| A workspace | no limit | 100 MB and 500 files |

Every row counts, used or not. If only files in use counted, someone could add and remove in turn and store any amount for a
day. Uploads of one workspace are counted one at a time, so that several at once can't all take the last room. A note can have 20 files.

## Removing

Taking a file off a note or a check only unlinks it, so undo works. The space comes back with the nightly sweep
(`{"action": "sweep"}` of the ops Lambda, at the time of the nightly export so that Aurora wakes once):

1. It deletes the rows of files that no note or check uses, a day after their upload. That covers uploads nobody saved, too. A deleted
   task's files stay for the 30 days it can come back, and count until then.
2. It lists the bucket and deletes what has no row. So files follow their rows whatever removed them, a deleted project or [account](accounts.md#deleting-an-account) included,
   and nothing else has to remember to.

S3 keeps deleted files for 30 more days as old versions. That is for restoring the database to an earlier day: the rows come back, and
their files can be brought back by hand. The nightly export holds the rows, not the files.

[History](history.md) records a file taken off a note or put back. A new file is part of its note's entry, and evidence of its check's.

## Not there

The offline demo has no files, because it has nowhere to keep them. Exports list files by name and don't contain them.
