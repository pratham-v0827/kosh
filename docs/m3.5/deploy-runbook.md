# Deploy and rollback runbook (M3.5 Phase 5)

How Kosh gets to production, how to undo a bad release, and what to watch. Everything here uses
free tiers: GitHub Actions on a public repository, Vercel Hobby, Firebase Spark.

## 1. What deploys what

| Piece                        | Deployed by                                                 | Trigger                                      |
| ---------------------------- | ----------------------------------------------------------- | -------------------------------------------- |
| Web app and API (`apps/web`) | Vercel's Git integration                                    | every push to `main` (previews for branches) |
| Firestore rules and indexes  | `.github/workflows/deploy-firebase.yml`, after `test:rules` | a push to `main` that changes `firebase/**`  |
| Daily job                    | Vercel cron (`apps/web/vercel.json`)                        | once a day                                   |

Nothing reaches `main` without a pull request and the required checks (`verify`, `dependency
audit`, `analyze (javascript-typescript)`, `CodeQL`, `e2e`).

## 2. Rules and code must be compatible both ways

The app and the rules go live within a minute or two of each other, in either order. A rules
change must therefore work with **both** the code that is live before it and the code after it.
M3.5 learned this the hard way: rules that require a username profile were deployed by hand
while production still ran M3 code that never creates one, so a new Google user saw "Missing or
insufficient permissions".

When a change cannot be made compatible both ways, ship it in two releases: first the code that
works with old and new rules, then the rules.

## 3. One-time setup (each step needs the owner's yes)

1. A deploy-only service account in the Firebase project, with **Firebase Rules Admin**
   (`roles/firebaserules.admin`) and **Cloud Datastore Index Admin** (`roles/datastore.indexAdmin`)
   and nothing else. Download its JSON key once.
2. GitHub → Settings → Environments → `production`: a required reviewer (the owner), deployments
   from `main` only, the secret `FIREBASE_DEPLOY_SERVICE_ACCOUNT` (the key) and the variable
   `FIREBASE_PROJECT_ID`. Then delete the downloaded key file.
3. The repository variable `KOSH_DEPLOY_RULES=true` turns the workflow on. Until then its job is
   skipped, so it neither fails nor creates the environment.
4. Rotate the key yearly, or at once if it may have leaked: create a new key, replace the secret,
   delete the old key in the Google Cloud console (IAM → Service accounts → Keys).

The Admin SDK key used by the app (`FIREBASE_SERVICE_ACCOUNT_JSON_BASE64` on Vercel) is NOT used
for deploys.

## 4. Rollback

**App (Vercel).** Dashboard → Deployments → the previous production deployment → Instant
Rollback, or `vercel rollback <deployment-url>`. It switches routing in seconds without a
rebuild. On Hobby only the production deployment immediately before the current one can be
restored; to go further back, revert the commit on `main` (a pull request) and let Vercel
deploy it. After a rollback Vercel stops promoting new pushes automatically until a deployment
is promoted again.

**Rules.** Revert the rules commit on `main` through a pull request; the workflow deploys the
previous rules after their tests pass. In an emergency the Firebase console (Firestore → Rules)
keeps the rules history and can publish an earlier version; then bring `main` back in line.

**Data.** Firestore on Spark has no point-in-time recovery. Ledger changes are append-only
(transactions are voided, not deleted), so most bad writes can be undone by the app's own undo
and void paths.

## 5. What to watch

| Signal                         | Where                                               | Healthy                    |
| ------------------------------ | --------------------------------------------------- | -------------------------- |
| `/api/health`                  | any browser, or an uptime checker                   | 200 `ok`                   |
| Function errors                | Vercel → Logs (or `vercel logs -e production`)      | no 5xx bursts              |
| Firestore reads, writes, quota | Firebase console → Firestore → Usage                | well under 50k / 20k a day |
| Per-user read budget hits      | Vercel logs: 429 `READ_DAILY_LIMIT` (SEC-018)       | rare                       |
| Daily job                      | Vercel → Cron Jobs, and `metrics/daily_*` documents | one run a day              |

**Quota exhausted** (health 503, `RESOURCE_EXHAUSTED` in logs): Spark pauses Firestore until the
daily reset, about midnight US Pacific time (13:30 IST). Nothing is billed and nothing can make it
come back sooner on the free plan. Find the cause in the logs before the reset; if one account
caused it, lower `KOSH_DAILY_READ_BUDGET` on Vercel and redeploy.

## Sources (checked 2026-12-05)

- Vercel Instant Rollback, Hobby limited to the previous production deployment:
  [docs](https://vercel.com/docs/instant-rollback),
  [CLI](https://vercel.com/docs/cli/rollback),
  [rolling back a production deployment](https://vercel.com/docs/deployments/rollback-production-deployment).
  The note that automatic promotion stops after a rollback is from the same docs as of M3, not
  re-checked today: unverified.
- GitHub environments with required reviewers are available on public repositories on every
  plan: [deployments and environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments).
- Firebase Rules Admin role: [IAM reference](https://docs.cloud.google.com/iam/docs/roles-permissions/firebaserules);
  `firebase deploy --only firestore:rules`: [Manage and deploy rules](https://firebase.google.com/docs/rules/manage-deploy).
  That Index Admin is enough for `firestore:indexes` is from community reports: unverified until
  the first deploy.
