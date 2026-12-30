# The hosted app

Stephen has two kinds of stack, built from the same code: your own, and the hosted app that strangers sign up to. Running the
second for people outside your own team or organization, even at no charge, needs the author's written consent
([license](../../LICENSE)). So the [README](../../README.md#deploy-to-aws) and the [install guide](../install.md) describe the
first alone, and this page is for whoever runs the hosted one.

It is deployed at app.stephen.cloud, with sign-ups closed.

## Settings

Two settings in `infra/.env` make a stack the hosted app, a third gives it a sender of its own, a fourth says who hears about
its firewall, and a fifth adds Google. They, and the passkey setting below, are left out of `.env.example`.

| Setting | What |
| --- | --- |
| `STEPHEN_PLAN` | `own` (the default): no limits. `free`: [limits](accounts.md#limits) for each workspace and agent token, no Jira import or GitHub, a [firewall](#firewall), nightly exports kept 35 days. Needs `STEPHEN_REGION=us-east-1` |
| `STEPHEN_SIGNUPS` | `closed` (the default): [only invited people](accounts.md#who-can-make-an-account). `open`: anyone who can open the address makes an account with an email address, a password and an emailed code |
| `STEPHEN_MAIL_FROM` | Unset or `none` (the default): Cognito mails codes and invitations itself, from an Amazon address, about 50 a day. An address, such as `hello@stephen.cloud`: they come from it [through Amazon SES](#mail). Set it before opening sign-ups |
| `STEPHEN_ALARM_EMAIL` | Unset or `none` (the default): the [firewall's alarms](#alarms) show in CloudWatch only. An address: they are also mailed there, once its owner clicks the link in the mail AWS sends after the deploy |
| `STEPHEN_GOOGLE_SECRET` | Unset or `none` (the default): people sign in with a password or passkey. The name of a secret in Secrets Manager: also [with Google](#google) |

Another says which domain passkeys belong to. `STEPHEN_PASSKEY_DOMAIN` is `STEPHEN_DOMAIN` or a parent of it. Left out, it is the
app's own address, as on your own stack. The hosted app sets `stephen.cloud`, because a passkey made for `app.stephen.cloud` alone
could never be used at another address under `stephen.cloud`. Set it before sign-ups open: changing it later stops every passkey made
so far. It isn't yet tried on real Cognito. Browsers let any site under `stephen.cloud` ask for these passkeys, so host nothing there that others control.

To close sign-ups again, set `closed` and deploy. Accounts that exist keep working, and so does a sign-up that was waiting for
its code: delete accounts that are still *Unconfirmed* in the Cognito console if you don't want them.

People can [delete their account](accounts.md#deleting-an-account) themselves. After restoring a backup, delete the workspaces of
those who did so since it was made.

## Two stacks side by side

Give each stack a clone of its own and an AWS account of its own. Each clone's `infra/.env` names its account, so the same
commands work in both and neither reaches the other's stack. For the hosted one:

```bash
AWS_PROFILE=stephen-hosted
STEPHEN_ACCOUNT=111122223333
STEPHEN_REGION=us-east-1
STEPHEN_STACK=Stephen-hosted
STEPHEN_DOMAIN=app.stephen.cloud
STEPHEN_PASSKEY_DOMAIN=stephen.cloud
STEPHEN_DB_SIZE=nano
STEPHEN_PLAN=free
STEPHEN_SIGNUPS=closed
```

One clone with two settings files would be riskier. Bun reads `infra/.env` by itself, so a setting missing from the second file
would be filled in from the first.

The domain needs a public zone in the hosted account: a zone for `app.stephen.cloud` there, and an NS record for it in the
`stephen.cloud` zone.

A `free` stack reserves 20 concurrent Lambda runs for its API, and AWS keeps up to 100 of the account's limit unreserved. A new
AWS account may allow only 10 in total. Below 120 the deploy leaves the reservation out while sign-ups are closed, and refuses
to open them. Ask AWS for the usual 1,000 early, because it can take days, and deploy again once it is granted:

```bash
aws service-quotas request-service-quota-increase --region us-east-1 \
  --service-code lambda --quota-code L-B99A9384 --desired-value 1000
```

A workspace keeps the plan it was made with. One made while the stack was `own` has no limits after it becomes `free`.

## What `bun run deploy` checks

`infra/scripts/app.sh` stops before it builds anything if:

- the AWS account isn't `STEPHEN_ACCOUNT` (the ops, bootstrap and website commands check this too);
- `STEPHEN_SIGNUPS` is `open` and the plan isn't `free`, or the account's Lambda limit is below 120;
- the plan is `free` and the region isn't us-east-1, the only place CloudFront's firewall can be made;
- the plan is `free` and the checkout isn't a release tag, or has local changes. A stack whose name ends in `-test` is exempt, so
  `STEPHEN_PLAN=free STEPHEN_REGION=us-east-1 bun run deploy:test` tries the Free plan on a branch;
- `STEPHEN_MAIL_FROM` is set, and SES hasn't verified its domain or still has the account in its sandbox;
- `STEPHEN_GOOGLE_SECRET` is set, and the plan isn't `free`, `STEPHEN_DOMAIN` isn't set, or the secret lacks a part (`bun run diff`
  checks this too);
- the address, passkey domain or plan differs from the live stack's, until you type the stack's name. A new passkey domain breaks
  passkeys, and so does a new address unless both are under the same `STEPHEN_PASSKEY_DOMAIN`. `free`
  deletes nightly exports older than 35 days.

## Mail

With `STEPHEN_MAIL_FROM`, the user pool sends through SES in the stack's own account and region
(`infra/lib/constructs/auth.ts`). What follows the @ must be a domain that SES has verified there, with its DKIM records in
that domain's DNS. The stack doesn't make this identity, because the domain can belong to more than one stack and its DNS zone
can be in another account.

A new account is in SES's sandbox, where mail reaches only verified addresses. Ask for production access in the SES console
first, and add the setting once AWS grants it. Then deploy, run `bun run ops invite <email>`, and check who the mail is from.
To go back to Cognito's own sender, remove the setting and deploy.

## Google

With `STEPHEN_GOOGLE_SECRET`, the sign-in screens have a **Continue with Google** button
([how it works](accounts.md#sign-in-with-google)). It isn't yet tried on real Cognito or with Google. To set it up:

1. In the Google Cloud console, open [Google Auth Platform](https://console.cloud.google.com/auth/overview) and pick the project
   beside the logo. **Get started** asks for the app name (`Stephen`), a support email and the audience (**External**).
2. On **Branding**, fill in the home page (`https://stephen.cloud`), the privacy policy link (`https://stephen.cloud/privacy/`) and
   the authorized domain (`stephen.cloud`). On **Data Access**, add only the scopes `openid` and `.../auth/userinfo.email`.
3. On **Clients**, choose **Create client** and the application type **Web application**. Only then does the form show
   **Authorized redirect URIs**: add `https://auth.app.stephen.cloud/oauth2/idpresponse`. Leave **Authorized JavaScript origins**
   empty. Create it, and download the JSON at once: Google shows the secret only this time.
4. On **Audience**, choose **Publish app**. Until then only the test users you list can sign in. Google may show a domain instead of
   Stephen's name until **Verify branding** on the Branding page has passed.
5. Put the client's id and secret in Secrets Manager, in the hosted account and in us-east-1, then delete the download:

   ```bash
   jq -c '.web | {client_id, client_secret}' ~/Downloads/client_secret_*.json |
     aws secretsmanager create-secret --region us-east-1 --name stephen/google --secret-string file:///dev/stdin
   ```

6. Add `STEPHEN_GOOGLE_SECRET=stephen/google` to `infra/.env` and deploy. The first time, Cognito's new address can take an hour.

To replace the client's secret, use `put-secret-value` and deploy again: `app.sh` passes the new version's id to CloudFormation,
which wouldn't notice the change otherwise.

The setting adds these to the stack, and a second certificate to the certificate stack:

| What | Why |
| --- | --- |
| Cognito's own address, `auth.` before `STEPHEN_DOMAIN`, with its DNS records | People go to Google and come back through it. The app's Content-Security-Policy allows it |
| Google as an identity provider, and the code flow with PKCE on the browser's client | Only Google is on for that flow, so Cognito's own page has no password form |
| A Lambda that Cognito asks before each new account (`services/signup`) | It holds the [rules](accounts.md#one-address-one-account) |

Taking the setting out again removes the button and shuts out everyone who signs in with Google. Their workspaces stay. It also
removes the Lambda, so the same address could then get a second account by email.

## Firewall

A `free` stack has two AWS WAF web ACLs (`infra/lib/constructs/firewall.ts`), which limit what one IP address can ask for in
5 minutes. The second is there because browsers call Cognito directly, not through CloudFront.

| Where | Rule | What | Limit |
| --- | --- | --- | --- |
| CloudFront | `oauth` | `/oauth/register` and `/oauth/token` | 100 |
| CloudFront | `mcp` | `/mcp` | 2,000 |
| CloudFront | `api` | `/api/*`, `/info`, `/.well-known/*` and `/hooks/*` | 2,000 |
| CloudFront | `claude` | Everything from [Anthropic's addresses](https://platform.claude.com/docs/en/api/ip-addresses), which every claude.ai user shares. The three rules above leave them out | 10,000 |
| Cognito | `codes` | Sign-up, sending a code again and a forgotten password: each sends an email | 20 |
| Cognito | `cognito` | Every call, and every request to Cognito's own address for [Google](#google) | 300 |

**While sign-ups are closed the rules only count.** Before opening them, compare real use with the limits: in the AWS console,
open WAF & Shield, then the web ACL `<stack>-web` (global) or `<stack>-accounts` (us-east-1). A rule that counted anything
would have blocked it. With `STEPHEN_SIGNUPS=open` the rules block, with a 429 that says to try again in a few minutes.

**No way around it.** API Gateway's own address can't have a firewall. So CloudFront adds a secret header to each call
(`x-stephen-edge`, made in Secrets Manager), and the API Lambda answers 403 without it, before it looks at anything else
(`services/api/src/edge.rs`). The deploy updates the Lambda only after CloudFront sends the header everywhere. Such calls still
use up some of the API's shared request limit.

The firewall costs about $22 a month with its alarms, plus $0.60 for each million requests. From 2027-02-01 AWS charges for what
it protects instead of for rules, which makes it about $15 ([pricing](https://aws.amazon.com/waf/pricing/)). It doesn't stop an attack from many addresses, or a slow one.

### Alarms

Each of the six limits has a CloudWatch alarm, `<stack>-web-<rule>` or `<stack>-accounts-<rule>`, in us-east-1. It goes off when
one IP address passes 80% of the limit in 5 minutes, whether the rules count or block, and goes back to OK after 5 minutes
without that.

A rate rule counts nothing until an address passes its limit, so its own metric can't warn of one that is close. Each rule
therefore has a twin named `<rule>-near`, with 80% of its limit, that only ever counts. The alarm watches the twin, and the
twins run first, so a limit that blocks doesn't hide requests from them.

The alarms publish to an SNS topic (the stack's `AlarmTopic` output). `STEPHEN_ALARM_EMAIL` subscribes an address to it. The mail
names the rule and its limit, but not the address that passed it: find that in the web ACL's sampled requests, which AWS keeps
for 3 hours.

To see that they exist after a deploy:

```bash
aws cloudwatch describe-alarms --region us-east-1 --alarm-name-prefix stephen-hosted- \
  --query "MetricAlarms[].[AlarmName,StateValue]" --output table
```

The alarms haven't gone off on real AWS yet: the tests check only what the stack would create.

## Agent tokens

One made-up token every few minutes would keep Aurora awake, and the firewall can't see a trickle. So a `free` stack signs the
tokens, codes and refresh tokens it makes, and the API refuses any other without a query or a count in DynamoDB. The key is made in
Secrets Manager ($0.40 a month) and reaches the API as `PIVOT_TOKEN_KEY`; without it a `free` API doesn't start.

Tokens made before the stack had the key, or with another key, stop working: make a new token in Settings, or sign in again from the
app. So don't replace the key without need. Your own stack has no key, and its tokens keep working.

## Releases

Deploy your own stack first, from `main`. Once it has run a release without trouble, give the hosted clone the same one:

```bash
git fetch --tags && git checkout v1.5.0
cd infra && bun install --frozen-lockfile && bun run deploy
```

Each stack migrates its own database. A migration can't be taken back by deploying an older release, so fix forward. Your own
stack has no limits, so it doesn't try out changes to them: use a test stack for those.
