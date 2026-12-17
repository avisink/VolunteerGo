# VolunteerAPI

The REST API for VolunteerGo and the system of record. It's built with Node.js and Express, uses PostgreSQL through Prisma, and authenticates users with Firebase ID tokens. VolunteerUI calls it for all reads and writes, and VolunteerSearch reads `/opportunities` from it when it starts.

> This README is a living document. Per the repo's [documentation rule](../CLAUDE.md#documentation-rule-mandatory), update it whenever setup, endpoints, scripts, tests, or architecture change, and record every decision in the [Decision log](#decision-log) below.

## Contents

- [Setup](#setup)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Data model](#data-model)
- [Endpoints](#endpoints)
- [Authentication](#authentication)
- [Testing](#testing)
- [Scheduled jobs](#scheduled-jobs)
- [Known issues](#known-issues)
- [Decision log](#decision-log)

## Setup

Prerequisites: Node.js 18+, a reachable PostgreSQL database, and a Firebase project.

```bash
cd VolunteerAPI
npm install
npx prisma generate          # build the Prisma client from prisma/schema.prisma
npx prisma migrate dev       # apply migrations to your local database
node seed.js                 # optional: load scraped opportunities and badges
npm run dev                  # nodemon, restarts on file changes
```

Firebase admin needs a service-account key. Outside production it reads `firebase/serviceAccountKey.json`, a path relative to the current working directory, so always start the server from inside `VolunteerAPI/`. **Without this file the server crashes on startup** with `ENOENT`.

## Environment variables

Loaded from `VolunteerAPI/.env` via `dotenv`.

| Variable | Used by | Purpose |
|---|---|---|
| `DATABASE_URL` | Prisma | PostgreSQL connection string the app uses. On Supabase: the **transaction pooler** (port `6543`, ending `?pgbouncer=true`) |
| `DIRECT_URL` | Prisma | Connection used by `prisma migrate`. On Supabase: the **session pooler** (port `5432`). Required by `schema.prisma` ([D-API-008](#d-api-008-supabase-connection-settings-and-a-working-seed-script)) |
| `ADMIN_UIDS` | `middleware/auth.js` | Comma-separated Firebase UIDs allowed to create/edit/delete opportunities, organizations and badges. Unset means nobody ([D-API-007](#d-api-007-require-login-on-every-write-and-admins-for-catalog-data)) |
| `PORT` | `server.js` | Port the API listens on (VolunteerSearch defaults to `3000`) |
| `FRONTEND_URL` | `app.js` | The only origin allowed by CORS |
| `NODE_ENV` | `firebase/firebaseAdmin.js` | `production` reads the Firebase key from `FIREBASE_SERVICE_ACCOUNT` instead of the JSON file |
| `FIREBASE_SERVICE_ACCOUNT` | `firebase/firebaseAdmin.js` | Service-account JSON as a string (production only) |
| `JWT_SECRET` | `middleware/auth.js` | Secret for `optionalAuthenticateToken` (JWT, not Firebase) |
| `OPENAI_API_KEY` | `controllers/chatController.js` | Chat feature (currently unreachable, see [Known issues](#known-issues)) |
| `VITE_SENDGRID_API_KEY` | `controllers/userController.js` | Application confirmation emails |

For deployment, `render.yaml` at the repo root lists the same variables (see [KEY_DECISIONS.md](../KEY_DECISIONS.md), hosting entry).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start with nodemon |
| `npm start` | Start with node |
| `npm test` | Run the Jest test suite |
| `npm run seed` (= `node seed.js`) | Seed the database. **Deletes all Opportunity, Organization and Badge rows first**, and loads the old scraped listings. Don't run it on the live site any more: it would undo `seed:demo-legacy` |
| `npm run seed:demo-legacy -- --yes` | **Replaces** every listing and organization with the 200 fictional demo listings (40 `example.org` organizations). Users, points, levels and badges are kept; applied/saved links to the removed listings go. Without `--yes` it's a dry run. Interim until TE-01 ([D-API-016](#d-api-016-load-the-demo-listings-into-todays-schema-before-te-01)) |
| `npm run job:keepalive` | Supabase keep-alive: one `SELECT 1` so the free project doesn't pause ([Scheduled jobs](#scheduled-jobs)) |
| `npm run job:backup -- <out-dir>` | Encrypted `pg_dump` of the database. Needs `BACKUP_DATABASE_URL`, `BACKUP_PASSPHRASE`, and `pg_dump` or Docker ([Scheduled jobs](#scheduled-jobs)) |
| `node level.js` | Backfill: recompute every user's level from their points with the shared formula. Only needed for data written before D-API-005 |
| `npx prisma migrate dev --name <name>` | Create and apply a migration after editing `schema.prisma` |
| `npx prisma generate` | Regenerate the Prisma client |


## Project structure

```
VolunteerAPI/
├── app.js              # builds and exports the Express app (middleware + routes); no listen
├── server.js           # entry point: imports app.js and calls app.listen(PORT)
├── routes/             # one router per resource, mounted in app.js
├── controllers/        # request handlers; talk to the database via db/db.js
├── config/featureFlags.js   # feature flags and isEnabled(); the one place a feature is switched off
├── middleware/auth.js  # verifyFirebaseToken (Firebase) and optionalAuthenticateToken (JWT)
├── middleware/featureGate.js # requireFeature(flag): 503 while that flag is off
├── lib/gamification.js # points-per-application and the level curve (the only place they're computed)
├── lib/badges.js       # badge rules and awardBadges (the only place badges are given)
├── db/db.js            # the single shared PrismaClient
├── firebase/           # firebase-admin initialisation (+ serviceAccountKey.json, not committed)
├── prisma/             # schema.prisma (source of truth) and migrations/
├── chatModel/          # Chat persistence helpers
├── opp_scraper/        # Scrapy project that produces opportunity_updated.json for seeding
├── seed.js             # seeds organizations, opportunities and badges
├── level.js            # manual level backfill, uses lib/gamification.js
├── scripts/seedDemoLegacy.js # interim: demo listings into today's schema (D-API-016)
├── data/demo_organizations.json # the generated demo organizations and listings (shared with TE-01)
├── jobs/keepAlive.js   # Supabase keep-alive, run on a schedule by GitHub Actions (D-API-014)
├── jobs/backup.sh      # daily encrypted pg_dump, run on a schedule by GitHub Actions (D-API-015)
└── tests/              # Jest + Supertest tests
```

Request flow: `server.js` → `app.js` (CORS, logging, JSON parsing) → `routes/<resource>Routes.js` → optional `verifyFirebaseToken` → `controllers/<resource>Controller.js` → Prisma.

## Data model

`prisma/schema.prisma` is the source of truth. Models: `Organization`, `Opportunity`, `User`, `Chat`, `Badge`, `FriendRequest`.

- `Organization` 1—N `Opportunity`.
- `User` M—N `Opportunity` **twice**: `opportunities` (applied/joined) and `savedOpportunities` (bookmarked). Make sure you're querying or updating the right one.
- `User` M—N `User` through `friends`/`friendOf` (self-relation), plus `FriendRequest` for pending requests with a `status`.
- `User` M—N `Badge`.
- `Chat` stores prompt/response pairs by `conversationId`.

## Endpoints

🔒 means the route requires `Authorization: Bearer <Firebase ID token>`. 👤 means `:id` must also be the caller's own user (403 otherwise). 👑 means the caller's UID must be in `ADMIN_UIDS` (403 otherwise). Every write route has at least 🔒 ([D-API-007](#d-api-007-require-login-on-every-write-and-admins-for-catalog-data)).

**`/opportunities`**
| Method | Path | Notes |
|---|---|---|
| GET | `/` | Query: `keyword` (name contains), `city` (location contains), `sort_by`, `order=asc\|desc`. Default sort `createdAt asc`. Includes the organization. |
| GET | `/cities?q=` | Up to 20 unique city names taken from matching **organization** locations (`"City, ST"`) |
| GET | `/:id` | 404 if not found |
| POST | `/` 🔒👑 | Create |
| PUT | `/:id` 🔒👑 | Update |
| DELETE | `/:id` 🔒👑 | Delete |

**`/organizations`** and **`/badges`**: standard CRUD (every `/badges` route has flag `badges`, 503 while off; while it's off, actions that award badges return `badgesEarned: []`). Reads (`GET /`, `GET /:id`) are public; `POST /`, `PUT /:id` and `DELETE /:id` are 🔒👑. There's no endpoint to award a badge: badges are awarded by the actions that earn them ([D-API-006](#d-api-006-award-badges-on-the-server)).

**`/users`**
| Method | Path | Notes |
|---|---|---|
| GET | `/` | All users |
| GET | `/:id` | By database ID |
| GET | `/by-uid/:uid` | By Firebase UID |
| POST | `/` 🔒 | Create the caller's user row. The Firebase UID comes from the token; the body only gives `username` and optional `name` |
| GET | `/:id/opportunities` | Applied/joined opportunities. Flag `applications` (503 while off) |
| PUT | `/:id/opportunities/add` 🔒 | Apply to an opportunity. Flag `applications` (503 while off). While the `gamification` flag is off it awards 0 points; while `badges` is off it awards no badges. `:id` must be the caller (403 otherwise). Awards the opportunity's `points` (10 if it has none), recomputes the level, awards badges, and returns `{ opportunities, points, level, pointsAwarded, leveledUp, badgesEarned }`. Applying again awards nothing. See [D-API-005](#d-api-005-compute-points-and-levels-on-the-server) |
| GET | `/:id/saved-opportunities` | Saved opportunities. This and the two saved routes below have flag `savedOpportunities` (503 while off) |
| POST | `/:id/saved-opportunities/add` 🔒👤 | Save |
| POST | `/:id/saved-opportunities/remove` 🔒👤 | Unsave |
| POST | `/onboarding` 🔒 | Save onboarding answers. Awards the Newcomer badge the first time; returns `badgesEarned` |
| POST | `/send-confirmation-email` 🔒 | SendGrid application confirmation, always sent to the caller's own Firebase email (any `to` in the body is ignored). Flag `confirmationEmail` (503 while off) |
| DELETE | `/:id` 🔒👤 | Delete your own user row |

**`/friends`** 🔒 (every route; flag `friends`, 503 while off): `POST /request`, `GET /received-requests`, `GET /sent-requests`, `POST /accept` (awards the accepter the Volunteer Connector badge; returns `badgesEarned`), `POST /reject`, `POST /cancel`, `POST /unfriend`, `GET /list`.

## Authentication

Firebase Authentication is the only auth system in use (see [KEY_DECISIONS.md](../KEY_DECISIONS.md#auth-firebase-is-canonical-not-clerk)). The client signs in with Firebase, gets an ID token, and sends it as a bearer token. `verifyFirebaseToken` checks the token with `firebase-admin` and attaches the decoded token to `req.user`. The unused `@clerk/express` and `firebase` client SDK packages were removed on 2026-12-17 to clear audit advisories (KEY_DECISIONS.md, "Dependency audit in CI").

## Feature flags

Any gateable feature can be switched off in code if it has a bug, while the rest of the API keeps running ([D-API-009](#d-api-009-feature-flags-in-code-with-one-shared-503-middleware)).

- `config/featureFlags.js` holds one boolean per feature. Set it to `false` and redeploy to switch the feature off.
- `isEnabled("flagName")` is the only way code asks about a flag. An unknown name throws outside production; in production it logs an error and counts as on.
- `requireFeature("flagName")` (`middleware/featureGate.js`) goes on a feature's routes, **before** the auth middleware. While the flag is off the route answers `503 { "error": "Feature temporarily unavailable", "feature": "<flagName>" }`.
- Code that only *uses* another feature (for example, apply awarding badges) checks `isEnabled` and skips that step instead of failing.

Flags so far: `map` (off; UI-only), `confirmationEmail`, `friends`, `badges`, `gamification`, `savedOpportunities`, `applications`, `leaderboard` (UI-only), `publicProfiles` (UI-only), `aiSearch`. Every flag, what it turns off and how to toggle it: [FEATURE_FLAGS.md](../FEATURE_FLAGS.md).

## Testing

Tests use **Jest** and **Supertest** and live in `tests/`. They need no database, no Firebase key, and no `.env`.

```bash
npm test                                  # all tests
npx jest tests/opportunities.test.js      # one file
npx jest -t "returns 404"                 # tests whose name matches
```

How they work:
- Tests import the app from `app.js` and send requests to it in memory with Supertest. No port is opened (see [D-API-001](#d-api-001-split-the-express-app-from-the-server-entry-point)).
- `jest.mock("../db/db", ...)` replaces the Prisma client with mock functions. Each test sets return values such as `prisma.opportunity.findMany.mockResolvedValue([...])` and can check the arguments the controller passed (see [D-API-003](#d-api-003-mock-prisma-and-firebase-in-route-tests)).
- `jest.mock("../firebase/firebaseAdmin.js", ...)` is **required in every test file that loads `app.js`**. `userController.js` imports Firebase admin, which reads the key file as soon as it's imported.

- To test a 🔒 route, mock `firebaseAdmin.js` as `{ auth: () => ({ verifyIdToken: mockVerifyIdToken }) }`. Then make `mockVerifyIdToken` resolve to a fake decoded token (`{ uid: "..." }`) or reject. See `tests/auth.test.js`. The mock function's name must start with `mock` so Jest allows it inside `jest.mock()`.

**Current coverage (92 tests):**
- `tests/opportunities.test.js`: `GET /opportunities` (list, keyword/city filters, 500 on DB error) and `GET /opportunities/:id` (found, 404).
- `tests/auth.test.js`: `verifyFirebaseToken` via `PUT /users/:id/opportunities/add` (no header, non-Bearer header, unverifiable token → 401; a verified uid reaches the controller).
- `tests/gamification.test.js`: the level curve, points per opportunity, and the apply endpoint (awards server-side points, ignores client-sent points/level, no double award, 403 for another user, 404 unknown opportunity, 400 missing id), plus `PUT /users/points` being gone and `POST /users/onboarding` ignoring client points/level.

- `tests/access.test.js`: badge rules, badges awarded by apply/onboarding/friend-accept, `POST /badges/give` gone, admin-only catalog writes (401/403/allowed with `ADMIN_UIDS`), public reads, self-only saved/delete routes, `POST /users` taking the UID from the token, and confirmation email going only to the caller.

- `tests/featureFlags.test.js`: `isEnabled` (on, off, unknown name throws outside production and logs in production) and `requireFeature` (passes while on, 503 body while off, other routes untouched, typo fails at route definition). Tests switch a flag by setting it on the exported `featureFlags` object and restoring it afterwards.
- `tests/flag-applications.test.js`: with the flag off apply and the applied list answer 503 before auth or the database (no points written), and profile and opportunity routes still answer; with it on the applied list answers.
- `tests/flag-savedOpportunities.test.js`: with the flag off the three saved-opportunity routes answer 503 before auth or the database, and other `/users` routes still answer; with it on saving works.
- `tests/flag-gamification.test.js`: with the flag off applying succeeds with `pointsAwarded: 0`, unchanged points and level and no level-up; with it on the same apply awards 10 points and levels up.
- `tests/flag-badges.test.js`: with the flag off `/badges` reads and writes answer 503, and onboarding and applying still succeed (points still awarded) with `badgesEarned: []` and no badge lookups; with it on onboarding awards the Newcomer badge.
- `tests/flag-friends.test.js`: with the flag off all eight `/friends` routes answer 503 before auth or the database, and other routes still answer; with it on they reach auth again.
- `tests/flag-confirmationEmail.test.js`: with the flag off the email endpoint answers 503 before auth and sends nothing, and other routes still answer; with it on the email is sent.
- `tests/featureFlagsSync.test.js`: the other services' copies of the flag list (`VolunteerSearch/feature_flags.py` and `VolunteerUI/src/config/featureFlags.js`) have exactly the same flags and values as `config/featureFlags.js`. It reads the files as text, so each flag must stay on its own line.

To mock `prisma.$transaction`, make it call its callback with the mock client (see the top of `tests/gamification.test.js`). Tests that need an admin set `process.env.ADMIN_UIDS` and delete it in `beforeEach`.

Everything else is untested so far.

**CI:** the `api` job in `.github/workflows/ci.yml` runs `npm test` on every PR (see [KEY_DECISIONS.md](../KEY_DECISIONS.md#ci-github-actions-one-job-per-service)).

### Dependency audit

CI fails this service's job on any high or critical advisory in a production dependency (SRS TE-05, NFR-SEC-09; KEY_DECISIONS.md, "Dependency audit in CI"). To run the same check locally:

```bash
npm audit --omit=dev --audit-level=high
```

## Scheduled jobs

Scheduled jobs (SRS TE-04) live in `jobs/` and are run by GitHub Actions from [`.github/workflows/scheduled-jobs.yml`](../.github/workflows/scheduled-jobs.yml), not by Render ([D-API-014](#d-api-014-supabase-keep-alive-job), [D-API-015](#d-api-015-daily-encrypted-backup); the scheduler choice is in [KEY_DECISIONS.md](../KEY_DECISIONS.md), "Scheduled jobs run on GitHub Actions").

| Job | Schedule | What it does |
|---|---|---|
| `jobs/keepAlive.js` | Mondays and Thursdays, 14:23 UTC | Runs `SELECT 1` so Supabase sees activity and doesn't pause the free project. Tries 3 times, 15 s apart, and fails the workflow run if all three fail |
| `jobs/backup.sh` | Daily, 07:41 UTC | `pg_dump` of the `public` schema, checked with `pg_restore --list`, encrypted with AES-256 (gpg), uploaded as a workflow artifact kept **14 days** (SRS DM-08). The unencrypted dump never leaves the runner |

Planned: retention (NFR-PRIV-05, after TE-01) and link reminders/expiry (FR-8.2, after US-08b).

**Secrets** (repository secrets: Settings → Secrets and variables → Actions). If the database password changes, update both URLs here along with Render and `.env`.

| Secret | Used by | Value |
|---|---|---|
| `SUPABASE_DB_URL` | keep-alive (as `DATABASE_URL`) | Supabase **transaction pooler** string, the same as `DATABASE_URL` on Render |
| `SUPABASE_DIRECT_URL` | backup (as `BACKUP_DATABASE_URL`) | Supabase **session pooler** string (port 5432), the same as `DIRECT_URL` on Render. `pg_dump` doesn't work through the transaction pooler |
| `BACKUP_PASSPHRASE` | backup | A long random passphrase. **Keep a copy in a password manager**: without it no backup can be read, and GitHub won't show a secret again |

- **Run a job now:** Actions tab → "Scheduled jobs" → "Run workflow", and pick `all`, `keepalive` or `backup`. Locally: `npm run job:keepalive` (reads `.env`), or `BACKUP_DATABASE_URL=... BACKUP_PASSPHRASE=... npm run job:backup -- backups` (needs `pg_dump` no older than the server, or set `PG_IMAGE=postgres:17` to use Docker).
- **When a job fails:** GitHub emails whoever last changed the workflow's schedule. A red run usually means the project is paused (restore it in Supabase) or a secret's password is out of date. See CONTEXT.md.
- **Tests:** `tests/keepAlive.test.js` passes a fake Prisma client. `tests/backup.test.js` runs the real backup script with stand-in `pg_dump`/`pg_restore` programs and checks the encryption, the clean-up and the failure paths. Neither needs a database.

### Restoring a backup (and the restore drill)

SRS DM-08 asks for a restore within 8 hours (RTO) and one timed restore test before the pilot. Restore into a **fresh** project, never over the live database.

1. Actions tab → "Scheduled jobs" → a green run → **Artifacts** → download `volunteergo-backup-<run id>` and unzip it.
2. Decrypt it (asks for `BACKUP_PASSPHRASE`):
   ```bash
   gpg --output volunteergo.dump --decrypt volunteergo-<date>.dump.gpg
   ```
3. Create an empty target: a new Supabase project (or a local PostgreSQL of the same major version). Take its **session pooler** string.
4. Restore:
   ```bash
   pg_restore --no-owner --no-privileges --dbname "<target session pooler URL>" volunteergo.dump
   ```
   One error, `schema "public" already exists`, is expected and harmless: the dump includes the schema and the target already has it.
5. Check the row counts (for example `select count(*) from "Opportunity";`), point a local API's `DATABASE_URL`/`DIRECT_URL` at the target and load a few pages. Record how long it took.

Tested on 2026-12-17 against a local PostgreSQL 16 with a `postgres:17` client: every row came back.

## Known issues

These are also tracked in [CONTEXT.md](../CONTEXT.md).

- **Chat is unreachable.** `routes/chatRoutes.js` is never mounted in `app.js`, and `chatModel.js` uses `conversationID` while the schema says `conversationId`.
- **There's no admin UI.** Catalog data (opportunities, organizations, badges) comes from `seed.js`, or from API calls by someone listed in `ADMIN_UIDS` (D-API-007).
- **Two simultaneous applies to the same opportunity can award points twice.** The "already applied?" check runs before the transaction (D-API-005). It's unlikely from the UI (the button is disabled while submitting) and costs at most one extra award.
- **Friend accept isn't atomic.** `acceptFriendRequest` updates the request and both users in separate queries, so a failure partway can leave the request accepted without the friendship. Badge awarding runs after them.
- **`optionalAuthenticateToken` uses a JWT secret, not Firebase,** so it can't validate the tokens the frontend actually sends. It isn't used on any route right now.

## Decision log

Each entry records why the API is the way it is. Newest at the bottom. Format and rules: [CLAUDE.md → Documentation rule](../CLAUDE.md#documentation-rule-mandatory). Decisions that span services live in [KEY_DECISIONS.md](../KEY_DECISIONS.md).

### Inherited decisions (before this log started)

These were in place before 2026-10-22, and their rationale wasn't written down. They're recorded so later decisions can refer to them.

- **Express + Prisma + PostgreSQL** as the API stack. Rationale not documented.
- **Firebase Authentication** for identity. See [KEY_DECISIONS.md](../KEY_DECISIONS.md#auth-firebase-is-canonical-not-clerk).
- **Level computation in a standalone script** (`level.js`) rather than on every points update. Rationale not documented. Superseded by [D-API-005](#d-api-005-compute-points-and-levels-on-the-server); `level.js` is now only a backfill.
- **Seed data comes from a Scrapy scraper** (`opp_scraper/` → `opportunity_updated.json` → `seed.js`). Rationale not documented.

### D-API-001: Split the Express app from the server entry point

- **Date:** 2026-10-22
- **Status:** Accepted
- **Context:** `server.js` both built the app and called `app.listen()`, and it exported nothing. Automated tests need the app object without starting a real server. Importing `server.js` from a test would open a port, which can clash with a running dev server or other test files and keeps Jest from exiting.
- **Options considered:**
  1. *Split into `app.js` (build and export) and `server.js` (listen).* Chosen.
  2. *Keep one file and only listen when it's run directly* (`if (require.main === module) app.listen(...)`). This works, but mixes two jobs in one file and is easy to break by accident.
  3. *Test against a running server over HTTP.* Slower, needs a free port and process management in CI, and can't use in-process mocks.
- **Decision:** `app.js` creates the app, adds middleware and routes, and exports it. `server.js` only imports it and listens on `PORT`.
- **Rationale:** This is the standard pattern for testing Express apps with Supertest. It keeps startup separate from configuration, and `npm run dev` / `npm start` behave the same as before.
- **Consequences:** New middleware and routes go in `app.js`, not `server.js`. Anything that must run only when the real server starts (opening connections, scheduled jobs) goes in `server.js`. An unused `const { organization } = require("./db/db")` import was dropped in the move.
- **SRS reference:** _TBD_

### D-API-002: Use Jest + Supertest as the test framework

- **Date:** 2026-10-22
- **Status:** Accepted
- **Context:** The API had no tests (`npm test` just failed on purpose), and automated tests plus CI are the project's next priority.
- **Options considered:**
  1. *Jest + Supertest.* Chosen.
  2. *Mocha + Chai + Sinon.* Works, but needs three libraries to do what Jest does alone, and replacing whole modules needs an extra tool such as `proxyquire`.
  3. *Vitest.* Fast, but built around ES modules and Vite. The API is CommonJS, and Vitest's module mocking for `require()` is less straightforward.
  4. *Node's built-in `node:test`.* No dependencies, but its module mocking is newer and less familiar, and there are fewer examples for Express.
- **Decision:** Jest 30 as the runner and for assertions and mocking. Supertest to send requests to the app. Both are dev dependencies, and `npm test` runs `jest`.
- **Rationale:** `jest.mock()` can replace a CommonJS module before the code under test imports it, which is exactly what's needed to swap out `db/db.js` and `firebaseAdmin.js` (see D-API-003). It works with CommonJS without config, and it's the most widely documented choice for Express, which helps teammates and the class.
- **Consequences:** Jest sets `NODE_ENV=test` automatically (used in D-API-004). Test files go in `tests/` and are named `*.test.js`.
- **SRS reference:** _TBD_

### D-API-003: Mock Prisma and Firebase in route tests

- **Date:** 2026-10-22
- **Status:** Accepted (for now; a real-database integration layer is planned)
- **Context:** Controllers import a single shared `PrismaClient` from `db/db.js`, and `firebaseAdmin.js` reads a service-account key file as soon as it's imported. Running tests against these for real would need a live PostgreSQL database and real Firebase credentials on every machine and in CI.
- **Options considered:**
  1. *Mock both with `jest.mock`.* Chosen for now.
  2. *Test against a real PostgreSQL test database* (local Docker or a CI service container), reset between tests. Checks real queries against the real schema, but is slower and needs database setup, migrations and cleanup.
  3. *Pass the Prisma client into controllers instead of importing it.* Cleaner design, but means refactoring every controller before writing the first test.
- **Decision:** Route tests mock `../db/db` with only the Prisma methods each test file needs, and stub `../firebase/firebaseAdmin.js`.
- **Rationale:** This gets useful tests running today with no infrastructure. The tests are fast and reliable, and they check controller logic: status codes, response shapes, filter and query building, error handling.
- **Consequences / trade-offs:**
  - Mocked tests **can't catch** wrong field names, broken relations, or schema/migration drift (for example, the `conversationID` mismatch would pass a mocked test).
  - Every test file that loads `app.js` must stub Firebase.
  - Testing a 🔒 route needs a mock `admin.auth().verifyIdToken` that returns a fake decoded token.
  - Follow-up: add integration tests against a real Postgres (likely a CI service container), which would be recorded as a new decision.
- **SRS reference:** _TBD_

### D-API-004: Turn off request logging during tests

- **Date:** 2026-10-22
- **Status:** Accepted
- **Context:** `morgan("dev")` logged every Supertest request, burying Jest's output.
- **Options considered:** (1) Skip morgan when `NODE_ENV === "test"`. Chosen. (2) Run Jest with `--silent`, which doesn't help because morgan writes to stdout directly, not through `console`. (3) Leave it as is.
- **Decision:** `app.js` adds morgan only when `NODE_ENV !== "test"`.
- **Rationale:** Readable test and CI output with a one-line change. Development and production logging don't change.
- **Consequences:** Request logs never show up in test runs. If you're debugging a test, temporarily log inside it.
- **SRS reference:** _TBD_

### D-API-005: Compute points and levels on the server

- **Date:** 2026-10-22
- **Status:** Accepted
- **Context:** Applying to an opportunity worked like this: the UI added 10 to the user's points, computed the level itself, and sent both to `PUT /users/points`, which saved whatever it received. Any signed-in user could send `{ "points": 99999 }` and top the leaderboard. Separately, `PUT /users/:id/opportunities/add` (apply) had **no auth at all**, so anyone could apply on anyone's behalf. The level formula existed twice (`level.js` and the UI's `ProgressBar`), and `onboarding` also accepted `points`/`level` from the body. Gamification is the core of the product, so its numbers need to be trustworthy.
- **Options considered:**
  1. *Keep `PUT /users/points` but validate it* (only allow +10, check the level matches). Rejected: the server would still be checking the client's math instead of doing it, and the client could still call it without applying.
  2. *Award points inside the apply endpoint.* **Chosen.** The action that earns points and the points themselves change together, in one transaction.
  3. *Award points when an organization accepts the application* (what the old README suggested). Rejected for now: there's no acceptance flow or application status in the data model. Worth revisiting if one is added, since it would reward actual volunteering, not just applying.
  4. *Store the level as derived only* (compute on read, drop `User.level`). Rejected: the leaderboard, profile and friends views already read `level` from many places. Keeping the column but writing it only on the server gets the safety without touching every reader.
- **Decision:**
  - New `lib/gamification.js` holds `getLevelFromPoints` (the existing curve: 15 points to level 2, then 5 more each level) and `pointsForOpportunity`, which uses the opportunity's own `points`, or `DEFAULT_APPLICATION_POINTS` (10) when it's 0. All seeded opportunities have 10, so today's behaviour is unchanged.
  - `PUT /users/:id/opportunities/add` now requires `verifyFirebaseToken`, returns 403 unless `:id` belongs to the caller, returns 404 for an unknown opportunity, and, in one `$transaction`, connects the opportunity, increments `points`, and sets `level` from the new total. It returns `{ opportunities, points, level, pointsAwarded, leveledUp }`. **Re-applying awards nothing** (`pointsAwarded: 0`).
  - `PUT /users/points` and `updateUserPoints` are **removed**. `POST /users/onboarding` ignores `points` and `level` in the body.
  - `level.js` uses the shared helper and is now CommonJS. Its `import` syntax couldn't run in this package before.
  - The UI (`ApplyModal`) no longer computes or sends points. It reads `leveledUp` from the response to trigger the level-up animation. `ProgressBar.getLevelData` stays for display only, with a comment pointing here.
- **Rationale:** The server is the only party that can be trusted with a score. Tying the award to the apply action removes the separate endpoint and makes the award idempotent. Using the opportunity's own `points` field (which already existed and was seeded) lets some opportunities be worth more later with no code change.
- **Consequences / trade-offs:**
  - **Breaking API change:** clients calling `PUT /users/points` now get 404, and apply needs a bearer token. The only caller of each was `ApplyModal`, updated in the same change.
  - The UI's progress bar still uses its own copy of the curve. If the curve changes, update both, or expose level progress from the API.
  - The duplicate-apply check happens before the transaction, so two simultaneous requests could both award points (see Known issues). A unique "application" row would fix this properly.
  - Badges are still granted by client calls to an unauthenticated `POST /badges/give`. That's the obvious next fix of the same kind.
  - Points for things other than applying (e.g. attending) would need new server-side award points, not a general "set points" endpoint.
- **SRS reference:** _TBD_ (gamification: points, levels, leaderboard integrity)

### D-API-006: Award badges on the server

- **Date:** 2026-10-23
- **Status:** Accepted
- **Context:** Badges were awarded by the UI. `utils/badgeService.js` checked the rules in the browser and called `POST /badges/give { userId, badgeName }`, which had **no auth**. Anyone could give any user any badge with one request, the same trust problem D-API-005 fixed for points. The checks also cost 2–4 extra requests per action, and the leaderboard check downloaded every user.
- **Options considered:**
  1. *Protect `POST /badges/give` with a token and a self-check.* Rejected: a signed-in user could still award themselves every badge, because the server wouldn't know whether they'd earned it.
  2. *Award badges inside the actions that earn them.* **Chosen.**
  3. *A periodic job that recomputes everyone's badges.* Rejected: there's nowhere to run one on the free hosting plan, and users expect the "badge earned" modal immediately.
- **Decision:**
  - `lib/badges.js` holds the rules: **Newcomer Badge** (onboarding), **First Steps** (first application), **Animal Advocate / Heart of the Community / Planet Protector** (applying to an opportunity tagged `animals` / `community` / `environment`, case-insensitive), **Impact Leader** (after applying, nobody has more points: **ties count**, where the old check took whoever the database listed first), and **Volunteer Connector** (accepting a friend request; only the accepter gets it, as before).
  - `awardBadges(db, userId, names)` connects only the badges the user doesn't have, skips names with no `Badge` row, and returns the newly earned rows.
  - Apply awards badges inside its transaction. Onboarding and friend accept award them after their writes. All three return `badgesEarned`, which the UI shows in its existing badge modal.
  - `POST /badges/give` and `badgeController.give` are **removed**, and `VolunteerUI/src/utils/badgeService.js` is deleted.
- **Rationale:** Same as D-API-005: the server can only trust what it decides itself. Awarding inside the action keeps the rule and the event together, and the UI gets the result in the same response.
- **Consequences / trade-offs:**
  - **Breaking:** `POST /badges/give` returns 404. Its only callers were in `badgeService.js`, removed in the same change.
  - Badge names in `lib/badges.js` must match the rows `seed.js` creates. A typo means the badge silently never awards (it's skipped, not an error).
  - Users who reached a badge condition before this change don't get it retroactively until they trigger the action again. A backfill script could fix that if needed.
  - Impact Leader is only checked when *you* apply, so you keep it after someone overtakes you (as before).
- **SRS reference:** _TBD_ (gamification: badges)

### D-API-007: Require login on every write, and admins for catalog data

- **Date:** 2026-10-23
- **Status:** Accepted
- **Context:** Most write endpoints accepted requests with no token: create/update/delete for opportunities, organizations and badges, `DELETE /users/:id`, saving and unsaving, and `POST /users` (whose body chose the Firebase UID). Anyone on the internet could delete every opportunity or every user. Separately, `POST /send-confirmation-email` sent any `to`/`subject`/`html` through the project's SendGrid account for any signed-in user, which made it an open email relay.
- **Options considered:**
  1. *Just require a token everywhere.* Rejected for catalog data: any user who signs up could still edit or delete every opportunity.
  2. *Roles in the database* (a `role` column or `Admin` table). Cleaner long-term, but needs a migration and a way to manage roles, and the UI has no admin screens.
  3. *An `ADMIN_UIDS` allowlist in the environment.* **Chosen** for catalog writes: no schema change, easy to set on the host.
  4. *Remove catalog write endpoints entirely* (seed-only). Rejected: they'd be needed for any future admin or organization tools.
- **Decision:**
  - New middleware in `middleware/auth.js`: `requireAdmin` (caller's UID must be in comma-separated `ADMIN_UIDS`; unset means nobody) and `requireSelf` (loads the user in `:id`, 404 if missing, 403 unless it belongs to the caller). Both run after `verifyFirebaseToken`.
  - **Admin-only (🔒👑):** `POST`/`PUT`/`DELETE` on `/opportunities`, `/organizations`, `/badges`. Reads stay public.
  - **Self-only (🔒👤):** `POST /users/:id/saved-opportunities/add|remove`, `DELETE /users/:id`. (Apply already checks this itself, D-API-005.)
  - **`POST /users`** requires a token and takes the UID from it; a `firebaseUid` in the body is ignored.
  - **Confirmation email** always goes to the caller's own token email. A `to` in the body is ignored, and an account with no email gets 400.
  - The UI now sends the token on save/unsave (DraggableCard, OpportunityGrid, SavedPage).
- **Rationale:** Closes every unauthenticated write without a schema change. The allowlist is the smallest thing that keeps catalog data safe until there's a real admin feature.
- **Consequences / trade-offs:**
  - **Breaking:** those routes now return 401 without a token, and 403 for someone else's account or a non-admin.
  - With `ADMIN_UIDS` unset (the default), catalog data can only change through `seed.js`. To get your UID, sign in and look in Firebase Console → Authentication → Users.
  - `requireSelf` adds one small query per protected request.
  - Read endpoints are still public, including `GET /users`, which returns every user's profile. Fine for a public leaderboard, but worth revisiting for privacy.
  - Follow-up: replace `ADMIN_UIDS` with roles if an admin UI is built.
- **SRS reference:** _TBD_ (security)

### D-API-008: Supabase connection settings, and a working seed script

- **Date:** 2026-10-23
- **Status:** Accepted
- **Context:** The database is moving to Supabase (KEY_DECISIONS.md, hosting entry). Supabase's recommended setup for an always-on server is a **transaction pooler** (PgBouncer, port 6543) for the app, but `prisma migrate` doesn't work through PgBouncer in transaction mode. Separately, `npm run seed` ran `prisma db seed` with no seed command configured, so it did nothing useful.
- **Options considered:**
  1. *`DATABASE_URL` = transaction pooler (`?pgbouncer=true`), `DIRECT_URL` = session pooler, plus `directUrl` in `schema.prisma`.* **Chosen.** This is Prisma's and Supabase's documented setup.
  2. *Use the session pooler for everything.* Simpler, but session mode holds a connection per client, so the free tier's connection limit runs out sooner.
  3. *Use the direct connection (`db.<ref>.supabase.co`).* Rejected: it's IPv6-only and fails on many home networks and on Render.
  4. For seeding: *add `"prisma": { "seed": "node seed.js" }`* vs *make the script `node seed.js`*. Chose the second: simpler, and nothing else uses `prisma db seed`.
- **Decision:** `schema.prisma` adds `directUrl = env("DIRECT_URL")`. `npm run seed` is now `node seed.js`.
- **Rationale:** Migrations and runtime each get the connection type they need.
- **Consequences / trade-offs:**
  - **`DIRECT_URL` is now required** wherever Prisma runs migrations (locally, and in the Render build, which runs `prisma migrate deploy`). Set it to the same value as `DATABASE_URL` for a plain local Postgres.
  - Tests are unaffected (they mock Prisma).
- **SRS reference:** _TBD_

### D-API-009: Feature flags in code, with one shared 503 middleware

- **Date:** 2026-11-16
- **Status:** Accepted
- **Context:** A bug in one feature (friends, badges, the confirmation email) currently means either living with it or taking the whole API down until a fix ships. We want to switch off a single feature and keep everything else running. The project owner ruled out an admin UI, a database table and third-party flag services: flags are changed by editing code and redeploying. The cross-service side of this is in [KEY_DECISIONS.md](../KEY_DECISIONS.md#feature-gates-code-level-flags-one-file-per-service).
- **Options considered:**
  1. *A plain object of booleans in `config/featureFlags.js`, read through `isEnabled()`, and a `requireFeature()` middleware.* Chosen.
  2. *Environment variables per feature* (`FEATURE_FRIENDS=false`). Rejected: the state would live in the Render dashboard instead of in reviewed, versioned code, and it's a second place to look.
  3. *A check at the top of each controller.* Rejected: copies the 503 into every handler and is easy to forget on a new route.
  4. *A library* (`unleash`, `flagsmith`, ...). Rejected: ruled out, and far more than a dozen booleans need.
- **Decision:**
  - `config/featureFlags.js` exports `featureFlags` (one boolean per feature, each with a one-line comment) and `isEnabled(flagName)`.
  - `middleware/featureGate.js` exports `requireFeature(flagName)`, which answers `503 { error: "Feature temporarily unavailable", feature }` while the flag is off. It goes before the auth middleware.
  - An unknown flag name throws when `NODE_ENV` isn't `production`. `requireFeature` checks the name when the route is defined, so a typo stops the app (and every test that loads `app.js`) from starting. In production an unknown name logs an error and counts as **on**.
- **Rationale:** One file to edit, one helper to search for, one middleware that owns the 503. Failing at startup catches typos before they ship. Failing open in production means a typo can't silently switch a feature off or crash a live request.
- **Consequences:**
  - Toggling needs a commit and a redeploy (a few minutes on Render). There's no instant kill switch.
  - Flags are read on every request, so tests can flip one by setting it on the exported object. Tests must restore it.
  - Gate before auth: a switched-off feature answers 503 even to callers who aren't signed in, rather than 401.
  - Every new feature route needs `requireFeature`; nothing enforces that automatically yet.
  - 503 is used rather than 404 so clients and logs can tell "switched off on purpose" from "doesn't exist".
- **SRS reference:** _TBD_ (availability / maintainability)

### D-API-014: Supabase keep-alive job

- **Date:** 2026-12-17
- **Status:** Accepted
- **Context:** On 2026-12-17 the Render API deploy failed because the free Supabase project had paused after about 7 days without activity (CONTEXT.md). SRS DD-06 and R-16 call for "a weekly scheduled query" to keep it awake, as part of TE-04. Which scheduler runs it is a repo-wide choice, recorded in KEY_DECISIONS.md ("Scheduled jobs run on GitHub Actions"). This entry covers the job itself.
- **Options considered:**
  1. *A Node script in `jobs/` that runs `SELECT 1` through the shared Prisma client.* Chosen.
  2. *An API endpoint (`GET /health/db`) that an outside pinger calls.* Rejected: it would also wake the sleeping Render service, add a public endpoint that touches the database, and need a third-party pinger.
  3. *A `psql` one-liner in the workflow.* Rejected: no test, and it duplicates connection handling Prisma already does.
  4. *Read a real table (e.g. count opportunities).* Rejected: `SELECT 1` already counts as activity and works on any schema, so TE-01 can't break it.
- **Decision:**
  - `jobs/keepAlive.js` exports `keepAlive(db, options)`, which runs `SELECT 1`, retries up to 3 times 15 s apart, and throws the last error if all fail. Run as a script, it loads `.env`, checks `DATABASE_URL` is set, and exits with code 1 on failure.
  - `npm run job:keepalive` runs it.
  - It logs Prisma's error code and the useful line of the message (host and port, never the password), and never prints the connection string.
  - It isn't behind a feature flag: it's infrastructure that keeps the core system up, not a user feature.
- **Rationale:** The smallest thing that keeps the project awake, testable without a database, and reusing the shared client.
- **Consequences / trade-offs:**
  - It only keeps the project awake while the workflow runs. If the secret's password goes stale, runs fail (and GitHub emails the workflow's last editor) until it's updated.
  - Retries make a failing run take about 30 s longer.
  - Tested against a fake client (`tests/keepAlive.test.js`) and once by hand against a local PostgreSQL 16. The first real run against Supabase is the owner's manual "Run workflow" after adding the secret.
- **SRS reference:** TE-04, DD-06, R-16.

### D-API-015: Daily encrypted backup

- **Date:** 2026-12-17
- **Status:** Accepted
- **Context:** SRS DM-08 and NFR-REL-01 (Must) ask for a `pg_dump` at least daily, kept encrypted for 14 days (RPO 24 h), a restore within 8 h (RTO), and one restore test before the pilot. Supabase only backs up paid projects, so on the free tier the dump is a scheduled job (TE-04). The scheduler is GitHub Actions (KEY_DECISIONS.md, "Scheduled jobs run on GitHub Actions").
- **Options considered:**
  1. *A bash script around `pg_dump`, encrypted with gpg, kept as a GitHub Actions artifact for 14 days.* Chosen.
  2. *Supabase's own backups.* Rejected: only on paid plans.
  3. *Store dumps in object storage (S3, Cloudflare R2, Google Drive).* Rejected for now: another account and another secret, when artifacts already expire after a set number of days, which is exactly the 14-day rule.
  4. *Commit dumps to a branch.* Rejected: they'd never expire, and the repo is public.
  5. *Encrypt with `openssl enc`, or `age`.* Rejected: gpg is already on the runner and on most machines that will decrypt, and its file format records the cipher and settings, so a restore needs only the passphrase. `age` would need installing.
  6. *Dump every schema.* Rejected: Supabase's own schemas (`auth`, `storage`, ...) aren't used, because sign-in is Firebase, and dumping them fails on permissions. All app data is in `public`.
- **Decision:**
  - `jobs/backup.sh` runs `pg_dump --format=custom --schema=public --no-owner --no-privileges` through the Supabase **session pooler**. It refuses a dump that `pg_restore --list` shows has no tables, then encrypts it with AES-256 (`gpg --symmetric`) and deletes the unencrypted file, even when a step fails.
  - In GitHub Actions, `pg_dump` and `pg_restore` run from the `postgres:17` Docker image, so the client is never older than the server (Supabase runs 15 or 17).
  - The connection string reaches the tools only as an environment variable, never as a command-line argument or in a log line. The passphrase goes to gpg on a separate file descriptor.
  - The workflow uploads the encrypted file as an artifact with `retention-days: 14`, daily at 07:41 UTC. `npm run job:backup` runs the same script locally.
- **Rationale:** It meets DM-08 at no cost and with no new account. The 14-day retention comes from GitHub, so no clean-up job is needed.
- **Consequences / trade-offs:**
  - **Public repo:** anyone signed in to GitHub can download the artifact. It's AES-256 encrypted, so it's only as safe as `BACKUP_PASSPHRASE`. Use a long random one.
  - **Losing the passphrase loses every backup.** GitHub won't show a secret again, so the owner keeps a copy in a password manager. Changing it only affects new backups.
  - Backups live on GitHub, so they share a failure point with the repo. That's acceptable for a class pilot; external storage is the upgrade if needed.
  - Firebase accounts aren't in the dump (Firebase holds them), and neither are Supabase's own schemas. A restored database needs the same Firebase project to sign in.
  - Each run pulls the `postgres:17` image, about 20 s.
  - The restore drill DM-08 requires before the pilot is still to do, with the steps in "Restoring a backup". The script was tested on 2026-12-17 against a local PostgreSQL 16 (both the local client and the `postgres:17` image); every row came back.
  - Tests: `tests/backup.test.js` (stand-in tools, no database).
- **SRS reference:** DM-08, NFR-REL-01, TE-04; DM-03 (deleted data leaves backups within 14 days).

### D-API-016: Load the demo listings into today's schema, before TE-01

- **Date:** 2026-12-17
- **Status:** Accepted. Temporary: retire it when TE-01 lands.
- **Context:** The owner wants the 200 synthetic demo listings on the live site now. They were built for the TE-01 schema (D-API-012 and D-API-013 on the `sprint0/te01-schema` branch), but TE-01 is only part 1 of 4 done: the API and UI code for the new schema isn't written, so it can't merge yet (due by January 15, 2027). The live site still shows the 304 scraped listings, which TE-01 drops anyway (AS-6, CR-2026-19).
- **Options considered:**
  1. *Wait for TE-01.* Rejected by the owner: weeks away.
  2. *Map the same demo data onto today's `Organization`/`Opportunity` tables with a one-off script.* Chosen.
  3. *Add the demo listings alongside the scraped ones.* Rejected by the owner: real and fictional listings would mix, and TE-01 removes the scraped ones anyway.
  4. *Change `seed.js` to load demo data.* Rejected: `seed.js` is rewritten by TE-01, so changing it here only makes a merge conflict. A separate script is easy to delete.
- **Decision:**
  - `scripts/seedDemoLegacy.js` (`npm run seed:demo-legacy -- --yes`) deletes every Opportunity and Organization row and creates the 40 demo organizations that have listings and their 200 listings, in **one transaction**. Without `--yes` it only prints a dry run.
  - The data is TE-01's: `data/demo_organizations.json` is copied unchanged from the TE-01 branch, and the three hand-written organizations from TE-01's `seed.js` are copied into the script. The pending one has no listings and isn't loaded.
  - Mapping: title → `name`; interests → `tags`; roles → `skills`; time commitment and the background-check, orientation and training flags → `requirements` lines; the earliest shift → `date` (noon UTC, so it's the same day in every US time zone; ongoing listings have none and show "Flexible schedule"); organization location = its listings' most common city; `points` 0, which means the server's default award (D-API-005).
  - Users, points, levels, badges and friends are untouched. Applied/saved links to the removed listings are deleted with them (join-table cascade).
- **Rationale:** The live site gets the demo data now. When TE-01 lands, its `seed:demo` loads the identical listings into the new schema, so nothing visible changes then.
- **Consequences / trade-offs:**
  - Anyone who applied to or saved a scraped listing loses that link; their points stay. The owner accepted this.
  - **Old `npm run seed` would undo it** by reloading the scraped listings. Don't run it on the live site.
  - VolunteerSearch reads listings only when it starts, so it must be restarted (redeploy `volunteergo-search`) after loading. Browsers that visited before show their cached copy of the old list for a moment, then the new one, because the UI refreshes that cache on every visit (VolunteerUI D-UI-006, task40). Before that fix is deployed, they keep the old list until site data is cleared.
  - The same data now lives in two places until TE-01 merges main. `data/demo_organizations.json` is byte-identical on both branches, so that merge won't conflict on it. Delete this script and its test when TE-01 lands.
  - Tested on 2026-12-17 against a local PostgreSQL 16 with today's migrations: a fake scraped listing that a user had applied to and saved was replaced by 40 organizations and 200 listings, the user kept their points and level, and a second run gave the same result. An earlier run that failed part-way changed nothing (one transaction). Unit tests: `tests/seedDemoLegacy.test.js`.
- **SRS reference:** AS-6 and CR-2026-19 (scraped listings dropped, now earlier than TE-01); `SRS_CHANGES.md` row 8.
