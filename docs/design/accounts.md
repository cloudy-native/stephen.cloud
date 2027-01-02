# Accounts

## Sign-in and tokens

| Who | Sends | Checked by | Reaches |
| --- | --- | --- | --- |
| The web app | Cognito ID token | API Gateway | `/api` |
| An agent with a token | `pvt_…`, made in Settings | the API Lambda | `/mcp` |
| An app that signs in, such as claude.ai | `pvto_…`, from OAuth | the API Lambda | `/mcp` |
| A tab opening the WebSocket, a viewer's too | one-time ticket | the connect Lambda | live updates |
| Someone with a [share link](sharing.md) | `pvs_…`, from the link | the API Lambda | `GET /api/shared/…`: one project |
| GitHub, with news | a signature made with the webhook secret | the API Lambda | `/hooks/github` |

Stephen is its own OAuth 2.1 server for `/mcp` (`services/api/src/oauth.rs`), because Cognito has no dynamic client
registration and claude.ai needs it. People still sign in with Cognito, on [the hosted app](hosted.md) also [with Google](#sign-in-with-google).

1. The client finds the endpoints under `/.well-known/` and registers at `/oauth/register`. Nothing is stored: the client id
   is the registration itself, encoded.
2. It opens `/oauth/authorize`, a page of the web app. The person signs in, sees the address they will be sent to, and picks
   Read and write or Read only.
3. The client trades the one-time code (5 minutes, PKCE S256) at `/oauth/token` for an access token (1 hour) and a refresh
   token (lapses after 90 days without use).
4. Each refresh replaces both. The old pair works for another 60 seconds, for lost replies. Using a code twice, or an old
   refresh token after that, ends the connection.

A connection is a row in `api_tokens`, like a personal token, in the workspace of whoever pressed Allow. It is listed and
revoked in the same place. Only SHA-256 hashes of tokens are stored.

## Who can make an account

`STEPHEN_SIGNUPS` decides. The default, whatever the plan, is `closed`. Only [the hosted app](hosted.md) sets `open`, which
`app.sh` refuses without `STEPHEN_PLAN=free`.

The browser signs up with Cognito directly, not through the API, so the switch is in Cognito: closed, the user pool has
`AllowAdminCreateUserOnly` and refuses `SignUp` from any client. That is the only way in from outside, except for [Google](#sign-in-with-google) on the
hosted app, where a Lambda refuses new accounts while sign-ups are closed. Passkeys are added
to an account that is signed in, codes by email only confirm an address or reset a password, and OAuth sign-in for agents
starts from a signed-in person. `/config.json` carries the setting too, but only so that the sign-up screen can say that new
accounts are closed.

`bun run ops invite <email>` makes an account either way, with AWS credentials (`AdminCreateUser`). Cognito mails a
temporary password ([from which address](hosted.md#mail)), and the first sign-in asks for a new one. The address counts as verified, because the password was sent
there, so an invited person can also take over a [released](../../README.md#commands) workspace.

Closing changes nothing for accounts that exist, workspaces included. An account that signed up while it was open and hasn't
entered its code yet can still do so.

## Sign in with Google

Only [the hosted app](hosted.md#google) has it. `/config.json` then names Cognito's own address and the providers, and the sign-in
and sign-up screens show **Continue with Google** (`web/src/auth/google.ts`, `web/src/boot.tsx`).

1. The app remembers the page it is on, in this tab, and goes to Cognito's `/oauth2/authorize`, which passes on to Google. It
   asks for the email address and nothing else, and has Google ask which account to use.
2. Google sends the person back to Cognito, and Cognito to `/oauth/callback`, a page of the app, with a one-time code.
3. Amplify trades the code for the usual tokens (PKCE S256). From here on, the API can't tell the account from another: the same
   ID token, the same `sub`, a workspace of its own.
4. The app goes on to the page it remembered. So an agent's sign-in that started at `/oauth/authorize` ends there.

Signing out goes through Cognito's `/logout` and back by `/oauth/signed-out`, because Cognito keeps a session of its own.

Cognito has no passwords, passkeys or authenticator codes for these accounts, so **Settings → Security** says that Google looks after
them.

### One address, one account

Nothing links accounts silently: it would let whoever controls one way in reach a workspace made with the other. Before
Cognito makes an account, it asks a Lambda (`services/signup`), which refuses it with an error. The app knows the refusals by
their words and shows its own text, never what is in the address bar.

| The new account | Is refused if |
| --- | --- |
| From Google | Google hasn't verified the address; the address has an account; or sign-ups are closed |
| By email or by invitation | the address has an account with Google; or it has capitals, because this user pool would take Ann@ and ann@ for two people. The app writes addresses in small letters by itself |

A sign-up by email that nobody finished with its code doesn't count as an account, or anyone could keep a stranger out with
their address. A new account from Google replaces it.

If the Lambda fails, no account is made. Signing in to an account that exists doesn't use it. It looks addresses up in Cognito, whose
list can lag by a moment, so two sign-ups for one address at the same instant could both pass. Each would have its own workspace.

## Passkeys

A passkey belongs to a domain (the relying party), and browsers offer it only there and at addresses below it. That is the app's
own address, so changing the address strands them. [The hosted app](hosted.md#settings) uses the parent, `stephen.cloud`, instead.

## Workspaces

Every account gets its own workspace on its first call. It starts empty. Home offers the demo projects, which
`projects.demo` marks so that they can be removed together; nothing adds them unasked.

The workspace always comes from who is calling. Row-level security confines each transaction to it, and foreign keys between
tenant tables include it. [Workspaces and tenancy](../../README.md#workspaces-and-tenancy) in the README has the full list and
the tests that hold it.

## Deleting an account

**Settings → Delete account** asks for the account's email address, typed, and calls `DELETE /api/account`
(`services/api/src/account.rs`). Only a signed-in person can: agents have no tool for it. The API takes the account from the ID
token, never from the request, and goes in this order:

1. **It closes the account** with a mark in the live-updates table (`u#<sub>` / `x`, for 2 hours). An ID token works for up to an
   hour after its sign-in is gone, and without the mark the next call of any open tab would make a new, empty workspace.
   A closed account gets 410 `account_deleted`.
2. **The rows only its data can name** go from that table: the GitHub webhook's and the share links'.
3. **The workspace goes from Postgres**, with every row in it. That includes the history, which nothing else can delete, so this
   runs as the owner role (`services/db/src/account.rs`). It leaves no history entry, because there is no history left.
4. **Open tabs are told and disconnected**, and the workspace's other rows go from the table: connections, devices,
   GitHub's marks and the version. A tab that gets the 410 signs itself out (`web/src/auth/deleted.ts`).
5. **The Cognito user** goes last (`AdminDeleteUser`, the one Cognito call the API may make). Someone from Google still finds
   Stephen listed in their Google account, and can remove it there. If a step fails, the account opens
   again and the person can try again; every step can be done twice.

What stays for a while:

| What | How long |
| --- | --- |
| Files on tasks | unreachable at once, except at an address signed in the last 15 minutes. The [nightly sweep](attachments.md#removing) deletes them within two days, and S3 their old versions 30 days later |
| Aurora's backups | 35 days |
| Nightly exports | on `free` 35 days and 7 more as old versions; on `own` 365 and 30 |
| An agent token's call counts, under a hash | 2 days |

**Restoring a backup brings deleted accounts back**, without their sign-ins. Whoever restores one deletes those workspaces again.

The test (`services/api/src/tests/account.rs`) fills a workspace with something of every kind, deletes the account, and looks for
what is left in every table that has a `workspace_id`, so a new table is covered too. It also checks that another
workspace is unchanged. The files' removal from S3 and the call to Cognito are not covered by it.

[The privacy page](https://stephen.cloud/privacy/) says this for people (`website/src/pages/privacy.astro`). Change it when a line
here changes.

## Limits

A stack that strangers can sign up to (`STEPHEN_SIGNUPS=open`) needs limits that hold without the operator watching. They come in layers, cheapest
first, so that traffic without an account never reaches the database and one workspace can't keep it scaled up.

- **A firewall, on a Free stack.** AWS WAF limits what each IP address can ask of CloudFront and of Cognito, and the API refuses
  calls that go around CloudFront ([how](hosted.md#firewall)). An alarm goes off when an address gets close to a limit.
- **Request size.** The API refuses a body over 512 KB (`MAX_BODY` in `services/api/src/main.rs`).
- **Tokens are checked before they are looked up.** `/mcp` and `/oauth/token` refuse anything that isn't the right prefix and
  64 hex digits, so junk can't wake Aurora. On a Free stack a made-up token of the right shape can't either: the last 32
  digits are an HMAC of the rest, made with a key only the API has (`services/db/src/token_key.rs`,
  [more](hosted.md#agent-tokens)). On your own stack all 64 are random, and a made-up one costs a lookup.
- **Text has a length cap.** Every text field people or agents write has a CHECK constraint (0020_limits adds the ones that
  were missing: project, milestone, profile and workspace names, labels, Done-when checks, place paths; 0035_fields adds [fields](fields.md)). A violation
  comes back as 400 naming the field.
- **Plans.** `workspaces.plan` is `own` (no quotas) or `free`. A new workspace takes the column's default, which the ops
  Lambda sets from `STEPHEN_PLAN` on each deploy. On `free`, `enforce_quota` triggers refuse a row past the plan's limit
  (`plan_limit()`): 3 active projects (demo, Spark and Shelf projects don't count), 300 tasks besides the demo ones, 200
  notes and log entries a task, 50 links a task, 20 places, 200 artifacts, 100 tracks and milestones a project, 3 agent
  connections, and 100 MB of [files](attachments.md#limits), 10 MB each. The refusal is SQLSTATE 53400, which the API returns as 403 with a message that says what to do.
- **A Free stack** (`STEPHEN_PLAN=free`) also counts each token's agent calls in the DynamoDB table, before any query: 60 a
  minute and 2,000 a day, then 429 with `Retry-After`. It leaves out the Jira import and GitHub (the one-time
  import of GitHub or Linear issues stays, and stops at the 300-task quota), allows 3 notification
  devices, holds the API Lambda to 20 at once (once the [account's limit](hosted.md#two-stacks-side-by-side) allows it), and keeps nightly exports 35 days.
