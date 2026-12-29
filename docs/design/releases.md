# Versions and releases

`VERSION` holds the current version. The API reports it (`/info`, `/api/health` and MCP's `serverInfo`) and the app shows it in
Settings; the versions in `Cargo.toml` and the `package.json` files mean nothing. `CHANGELOG.md` holds the notes, and the
website turns it into `/releases/`.

Every day at 16:00 UTC a GitHub workflow (`release.yml`) runs `scripts/release.ts`:

1. It finds the pull requests merged since `VERSION` last changed and takes the bullets under **Release notes** in each
   description, as they read at that moment. "None" adds nothing. Without the section, the title stands in.
2. With no notes there is no release. If every note starts with "Fix" the patch number goes up, otherwise the minor one.
   A major version is started by hand: Actions, release, Run workflow.
3. It commits `CHANGELOG.md` and `VERSION` straight to `main`, then tags `v1.2.3` and makes a GitHub release.

4. It starts the workflow that deploys the website, from the new tag.

The app isn't deployed by a release. It changes when its owner next runs `bun run deploy`.

## What is deployed

`GET /info` on the app's address answers anyone, without a sign-in and without waking the database:

```json
{ "version": "1.10.0", "date": "2026-12-29T14:24:49Z", "commit": "<full hash>" }
```

The version is built into the API. The commit and its date are read from git at the deploy (`infra/lib/build.ts`) and given to the API
Lambda. `date` is when the commit was made, not when it was deployed. `-dirty` after the hash means the checkout had changes that
weren't committed. Both are null for a stack deployed from a copy without git. A version has many commits on `main` after it, so
compare the hash to see whether a pull request is in: `git merge-base --is-ancestor <merge commit> <hash>`.

## The website's workflow

`website.yml` builds and checks the website, then replaces the files on stephen.cloud. It runs after a release, or by hand from
`main` or a release tag. Running it on an older tag brings the site of that release back.

- **Files only.** The bucket, CloudFront, certificate, DNS and security headers are the stack's, and change with
  `bun run deploy:website` on the owner's computer.
- **No AWS keys in GitHub.** The job shows AWS a token that GitHub signs for it, and AWS lets it take one role
  (`DeployRole` in `site-stack.ts`). The role trusts a single job: this repository, by its number, in the environment `website`, which
  only `main` and `v*` tags may use.
- **The role can't do more.** It may write to the website's bucket, tell CloudFront to fetch it again, and read that one
  stack's outputs. It can't change a stack or reach the app.
- **Two jobs.** The one that runs the packages' code can't sign in to AWS. It hands the built site over as an artifact, kept 30 days.
- **Off until it is set up.** `bun run website:ci` limits the environment and sets the repository variable
  `WEBSITE_DEPLOY_ROLE`. Without the variable the workflow is skipped, as in a fork.

Rejected: running `cdk deploy` in the workflow. The roles CDK deploys with can change any stack in the account.
