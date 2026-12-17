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
- [Known issues](#known-issues)
- [Decision log](#decision-log)

## Setup

Prerequisites: Node.js 18+, a reachable PostgreSQL database, and a Firebase project.

```bash
cd VolunteerAPI
npm install
npx prisma generate          # build the Prisma client from prisma/schema.prisma
npx prisma migrate dev       # apply migrations to your local database
npm run seed                 # interest categories and badges (needed by the app)
npm run seed:demo            # optional: 41 fictional example.org organizations and 200 listings (also on the live site, D-API-013)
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
| `npm run seed` (= `node seed.js`) | Insert the reference data: 12 interest categories and 8 badges. Idempotent, never deletes, safe in production ([D-API-011](#d-api-011-seed-reference-data-separately-from-synthetic-demo-data)) |
| `npm run seed:demo` | Reference data plus 41 fictional `example.org` organizations (40 verified, 1 pending) and 200 listings: 3 hand-written in `seed.js` and 197 from `data/demo_organizations.json` ([D-API-012](#d-api-012-about-200-generated-demo-listings-for-seeddemo)). Development, staging and, for the class demo, the live site ([D-API-013](#d-api-013-load-the-demo-listings-on-the-live-site-for-the-class-demo)) |
| `node scripts/generateDemoListings.js [count]` | Regenerate `data/demo_organizations.json` (deterministic; default 197 listings) |
| `npm run test:db` | Run `prisma/tests/constraints.sql` against `$DIRECT_URL` with `psql`: the CHECK constraints, append-only trigger and RLS. Needs a migrated, empty database; rolls back everything. `$DIRECT_URL` must be a plain `postgresql://` URL (psql rejects Prisma-only query parameters such as `?schema=`) |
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
├── lib/referenceData.js # interest categories and badge definitions (the seed and later code share them)
├── db/db.js            # the single shared PrismaClient
├── firebase/           # firebase-admin initialisation (+ serviceAccountKey.json, not committed)
├── prisma/             # schema.prisma (source of truth), migrations/, tests/constraints.sql (database rule tests)
├── chatModel/          # Chat persistence helpers
├── opp_scraper/        # Scrapy project for the prototype's scraped listings; no longer seeded (D-API-011)
├── data/demo_organizations.json  # generated demo organizations and listings (D-API-012)
├── scripts/generateDemoListings.js # generates that file
├── seed.js             # seeds reference data; --demo adds fictional organizations and listings
├── level.js            # manual level backfill, uses lib/gamification.js
└── tests/              # Jest + Supertest tests
```

Request flow: `server.js` → `app.js` (CORS, logging, JSON parsing) → `routes/<resource>Routes.js` → optional `verifyFirebaseToken` → `controllers/<resource>Controller.js` → Prisma.

## Data model

`prisma/schema.prisma` is the source of truth. Since [D-API-010](#d-api-010-move-to-the-srs-v30-data-model-a8-replacing-the-prototype-schema) it is the SRS v3.0 data model from A8: **19 tables and 11 enums**, with snake_case table and column names (`user_account`, `hour_request`, ...) and camelCase Prisma names in code (`prisma.hourRequest`, `hourRequestId`).

> **In progress (Sprint 0, TE-01).** The controllers, `lib/`, the UI and the search service still read the prototype models (`User`, `Opportunity.name`, ...). They move to the new model in the PRs stacked on this one. Until the whole stack merges, the API only runs against the old schema.

- **Accounts, table per subclass.** `UserAccount` holds identity (Firebase UID, lowercase email, username). `Volunteer` and `Coordinator` share its key as their own (1:0..1 each, `ON DELETE CASCADE`), so one person can be both. Reviewers have no table: they are UIDs in `ADMIN_UIDS`, recorded as `Organization.reviewedByUid`.
- **Organizations.** `Organization` (status `PENDING`/`VERIFIED`/`REJECTED`) has `Coordinator`s, `Supervisor`s (no account; email unique per organization) and `Opportunity`s.
- **Listings.** Every `Opportunity` belongs to one organization and one of its supervisors, has `ScheduledShift`s or `isOngoing`, three requirement flags and `OpportunityInterest` tags.
- **Interests and saves.** `InterestCategory` (reference data), `VolunteerInterest`, `SavedOpportunity`.
- **Friends.** `FriendRequest`; an `ACCEPTED` row *is* the friendship (no separate friends table).
- **Applications.** `Application` is unique per volunteer and opportunity and carries the background-check status (`bgCheckStatus`, who set it, when). Nothing else about a check can be stored (NFR-PRIV-01).
- **Hour verification.** `HourRequest` → `Shift`s (hours fixed at insert), `SignedLink`s (only the SHA-256 `tokenHash`, never the token) and `AuditEvent`s (append-only).
- **Rewards.** `Badge` (reference data: Consistency, Variety, six Milestones) and `BadgeAward`. `Volunteer.points` is a cache of points from confirmed hours only.

The prototype's `Chat` table and `User.age`, `User.level`, `User.training` and `Opportunity.points` are gone (A8 revision log).

### Database rules outside schema.prisma

Prisma can't express these, so they are written by hand at the end of `prisma/migrations/20261214000000_a8_data_model/migration.sql`. `prisma migrate diff` ignores them, so they never show up as drift. **When you change a column they mention, update the SQL in a new migration**, and add a case to `prisma/tests/constraints.sql`.

| Rule | Where | A8 / SRS |
|---|---|---|
| `volunteer.age_confirmed` must be TRUE; `hour_goal` 0 to 500; `points` ≥ 0; `home_location` is a city name or 5-digit ZIP | CHECK | DR-02, DR-07, FR-1.2, NFR-PRIV-02 |
| Emails and websites are stored lowercase (makes the plain unique keys case-insensitive); usernames `^[a-z0-9_]{3,30}$` | CHECK | DR-07, DR-08 |
| A `REJECTED` organization has a reason; any decided one has a reviewer UID and time | CHECK | DR-10 |
| `volunteers_needed` > 0 when set; a `CLOSED` listing has `closed_at`; latitude/longitude in range | CHECK | FR-4.2, FR-5.4 |
| End after start for scheduled shifts and logged shifts; `hours` is a positive multiple of 0.25 | CHECK | DR-09, DR-14 |
| Status timestamps: `decided_at`, `responded_at`, `answered_at`, `used_at`, `revoked_at` are set when the status says so | CHECK | A8 Appendix A |
| An hour request leaves `DRAFT` only with the unpaid certification and `submitted_at` | CHECK | DR-18, FR-7.3 |
| A link expires exactly 14 days after sending; an `ACTIVE` link has a token hash | CHECK | DR-11, FR-7.4 (CR-2026-01 may change 14 to 7) |
| Shift decisions name a shift; decisions and link events record the actor's email | CHECK | FR-7.6 |
| Milestone badges only at 5, 10, 15, 20, 25, 30 hours | CHECK | FR-9.5 |
| `audit_event` rejects every UPDATE and DELETE | trigger `audit_event_no_update_delete` | DR-05 |
| Row level security on all 19 tables, with no policies | `ENABLE ROW LEVEL SECURITY` | DM-07, NFR-SEC-01 |

Not enforced in the database yet: the cross-table rules DR-04 (shift deletes only while DRAFT), DR-12 (accept cap), DR-13 (background-check transitions), DR-17 (supervisor from the same organization) and DR-19 (hours only for accepted applications at verified organizations). The API enforces them in its transactions when those features are built (Sprints 2 and 3).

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
| GET | `/:id/opportunities` | Applied/joined opportunities |
| PUT | `/:id/opportunities/add` 🔒 | Apply to an opportunity. While the `gamification` flag is off it awards 0 points; while `badges` is off it awards no badges. `:id` must be the caller (403 otherwise). Awards the opportunity's `points` (10 if it has none), recomputes the level, awards badges, and returns `{ opportunities, points, level, pointsAwarded, leveledUp, badgesEarned }`. Applying again awards nothing. See [D-API-005](#d-api-005-compute-points-and-levels-on-the-server) |
| GET | `/:id/saved-opportunities` | Saved opportunities |
| POST | `/:id/saved-opportunities/add` 🔒👤 | Save |
| POST | `/:id/saved-opportunities/remove` 🔒👤 | Unsave |
| POST | `/onboarding` 🔒 | Save onboarding answers. Awards the Newcomer badge the first time; returns `badgesEarned` |
| POST | `/send-confirmation-email` 🔒 | SendGrid application confirmation, always sent to the caller's own Firebase email (any `to` in the body is ignored). Flag `confirmationEmail` (503 while off) |
| DELETE | `/:id` 🔒👤 | Delete your own user row |

**`/friends`** 🔒 (every route; flag `friends`, 503 while off): `POST /request`, `GET /received-requests`, `GET /sent-requests`, `POST /accept` (awards the accepter the Volunteer Connector badge; returns `badgesEarned`), `POST /reject`, `POST /cancel`, `POST /unfriend`, `GET /list`.

## Authentication

Firebase Authentication is the only auth system in use (see [KEY_DECISIONS.md](../KEY_DECISIONS.md#auth-firebase-is-canonical-not-clerk)). The client signs in with Firebase, gets an ID token, and sends it as a bearer token. `verifyFirebaseToken` checks the token with `firebase-admin` and attaches the decoded token to `req.user`. The `@clerk/*` dependencies are unused leftovers.

## Feature flags

Any gateable feature can be switched off in code if it has a bug, while the rest of the API keeps running ([D-API-009](#d-api-009-feature-flags-in-code-with-one-shared-503-middleware)).

- `config/featureFlags.js` holds one boolean per feature. Set it to `false` and redeploy to switch the feature off.
- `isEnabled("flagName")` is the only way code asks about a flag. An unknown name throws outside production; in production it logs an error and counts as on.
- `requireFeature("flagName")` (`middleware/featureGate.js`) goes on a feature's routes, **before** the auth middleware. While the flag is off the route answers `503 { "error": "Feature temporarily unavailable", "feature": "<flagName>" }`.
- Code that only *uses* another feature (for example, apply awarding badges) checks `isEnabled` and skips that step instead of failing.

Flags so far: `map` (off; UI-only), `confirmationEmail`, `friends`, `badges`, `gamification`. Every flag, what it turns off and how to toggle it: [FEATURE_FLAGS.md](../FEATURE_FLAGS.md).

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

**Current coverage (95 tests):**
- `tests/opportunities.test.js`: `GET /opportunities` (list, keyword/city filters, 500 on DB error) and `GET /opportunities/:id` (found, 404).
- `tests/auth.test.js`: `verifyFirebaseToken` via `PUT /users/:id/opportunities/add` (no header, non-Bearer header, unverifiable token → 401; a verified uid reaches the controller).
- `tests/gamification.test.js`: the level curve, points per opportunity, and the apply endpoint (awards server-side points, ignores client-sent points/level, no double award, 403 for another user, 404 unknown opportunity, 400 missing id), plus `PUT /users/points` being gone and `POST /users/onboarding` ignoring client points/level.

- `tests/access.test.js`: badge rules, badges awarded by apply/onboarding/friend-accept, `POST /badges/give` gone, admin-only catalog writes (401/403/allowed with `ADMIN_UIDS`), public reads, self-only saved/delete routes, `POST /users` taking the UID from the token, and confirmation email going only to the caller.

- `tests/featureFlags.test.js`: `isEnabled` (on, off, unknown name throws outside production and logs in production) and `requireFeature` (passes while on, 503 body while off, other routes untouched, typo fails at route definition). Tests switch a flag by setting it on the exported `featureFlags` object and restoring it afterwards.
- `tests/flag-gamification.test.js`: with the flag off applying succeeds with `pointsAwarded: 0`, unchanged points and level and no level-up; with it on the same apply awards 10 points and levels up.
- `tests/flag-badges.test.js`: with the flag off `/badges` reads and writes answer 503, and onboarding and applying still succeed (points still awarded) with `badgesEarned: []` and no badge lookups; with it on onboarding awards the Newcomer badge.
- `tests/flag-friends.test.js`: with the flag off all eight `/friends` routes answer 503 before auth or the database, and other routes still answer; with it on they reach auth again.
- `tests/flag-confirmationEmail.test.js`: with the flag off the email endpoint answers 503 before auth and sends nothing, and other routes still answer; with it on the email is sent.
- `tests/demoListings.test.js`: the generated demo data against the schema: 200 listings in all, unique websites, column sizes, 555-01xx phones, city-only locations, known interest categories, shift end after start and no duplicate shift keys.
- `tests/seed.test.js`: the seed against an in-memory fake: 12 categories and 8 badges, milestone thresholds, idempotent reruns, demo data linked to existing categories, `example.org`-only lowercase addresses, reviewer fields on decided organizations, and a loud failure on an unknown category.
- `tests/featureFlagsSync.test.js`: the other services' copies of the flag list (`VolunteerSearch/feature_flags.py` and `VolunteerUI/src/config/featureFlags.js`) have exactly the same flags and values as `config/featureFlags.js`. It reads the files as text, so each flag must stay on its own line.

To mock `prisma.$transaction`, make it call its callback with the mock client (see the top of `tests/gamification.test.js`). Tests that need an admin set `process.env.ADMIN_UIDS` and delete it in `beforeEach`.

Everything else is untested so far.

**Database tests:** `prisma/tests/constraints.sql` inserts valid rows, then checks that 20 invalid ones are rejected with the right error (the 9 A8 ran in PGlite plus 11 for rules added since), that deleting an account cascades to its volunteer row and that RLS is on for every table. Run it with `npm run test:db` on a migrated, empty database.

**CI:** the `api` job in `.github/workflows/ci.yml` runs `npm test` on every PR (see [KEY_DECISIONS.md](../KEY_DECISIONS.md#ci-github-actions-one-job-per-service)). The `migrations` job (**VolunteerAPI migrations**) starts a Postgres 16 container and runs `prisma migrate deploy`, `prisma migrate diff --exit-code` (schema and SQL agree), `npm run test:db` and `npm run seed:demo` twice ([D-API-010](#d-api-010-move-to-the-srs-v30-data-model-a8-replacing-the-prototype-schema)).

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

### D-API-010: Move to the SRS v3.0 data model (A8), replacing the prototype schema

- **Date:** 2026-12-13
- **Status:** Accepted
- **Context:** Sprint 0 task TE-01 (SRS v3.0 Section 12.2): migrate the prototype schema to the A8 model before any organization-side feature is built. The prototype's single `User` table, implicit many-to-many tables and free-text statuses can't hold organizations' verification, applications, background-check status or hour verification, and can't enforce the A8 data rules (DR-01 to DR-19). The development database only held 304 scraped listings from 260 organizations and throwaway test users.
- **Options considered:**
  1. *Replace the schema in one migration and drop the prototype's data.* Chosen, after the project owner decided on 2026-12-13 to drop the scraped listings (CR-2026-19, which retires assumption AS-6) and to reset the test users (a data reset, not a requirement change, so no CR).
  2. *Keep the scraped listings as "legacy" rows* with a source column and nullable supervisor and contact fields (assumption AS-6, "browse-only until claimed"). Rejected by the project owner: every listing would need special cases, and the pilot only needs the partner organizations' own listings.
  3. *Migrate the test users* (backfill email from Firebase, ask for 18+ on next sign-in). Rejected: the rows were throwaway, and the backfill costs hours for no benefit.
  4. *Expand and contract over several releases* (new tables next to the old, then move code, then drop). Rejected: with no data worth keeping, it doubles the work and leaves two models side by side for weeks.
  5. *Let Prisma generate the migration with `prisma migrate dev`.* Not possible in the session that wrote it: Prisma's schema engine binary couldn't be downloaded there. Instead the SQL was generated from `schema.prisma` by a script that follows Prisma's output conventions, tested on Postgres 16, and is checked by CI with `prisma migrate diff --exit-code` (below).
- **Decision:**
  - `schema.prisma` now models the 19 A8 tables and 11 enums. Tables and columns use A8's snake_case names through `@@map` and `@map`; Prisma model and field names are PascalCase and camelCase.
  - One migration, `20261214000000_a8_data_model`, drops the 10 prototype tables and creates the new ones. The prototype migrations stay in the history, so `migrate deploy` still works on a database that has them.
  - The rules Prisma can't express (CHECK constraints, an append-only trigger on `audit_event`, row level security on every table) are hand-written at the end of that migration and listed in [Database rules outside schema.prisma](#database-rules-outside-schemaprisma).
  - Deviations from the A8 draft DDL: (a) keys are `SERIAL` (what Prisma generates) instead of `GENERATED ALWAYS AS IDENTITY`; sequences never reuse a value, so DR-01 still holds. (b) Case-insensitive uniqueness of supervisor emails and websites comes from storing them lowercase (a CHECK) plus a plain unique key, instead of `lower()` expression indexes, which Prisma can't model and would report as drift. (c) TIMESTAMPTZ columns are `TIMESTAMPTZ(6)` and TIME columns `TIME(6)`.
  - A new CI job, **VolunteerAPI migrations**, applies every migration to a throwaway Postgres 16, fails if `schema.prisma` and the SQL disagree, runs the database rule tests and seeds twice.
- **Rationale:** The A8 model was designed and checked for exactly these requirements, so implementing it as written keeps the SRS and the code traceable (RTM). Enforcing rules in the database as well as the API (DM-10) means a bug in a controller can't store an invalid shift, an edited audit event or a volunteer without the 18+ confirmation. Hand-written SQL is the riskiest part, so CI checks it against Prisma on every PR.
- **Consequences:**
  - **All prototype data is deleted** the first time this migration runs against a database, including Supabase and any Render deploy (Render's build command runs `prisma migrate deploy`). That was the intent, but it can't be undone without a backup.
  - Every controller, `lib/gamification.js`, `lib/badges.js`, `level.js`, the UI and the search service must move to the new model. Until those stacked PRs merge, the code doesn't run against this schema, so the stack must merge together.
  - Points no longer come from applying (FR-9.1: confirmed hours only), and the prototype's seven badges are replaced by the eight in SRS v3.0, so gamification behavior changes when the code moves over.
  - The cross-table rules (DR-04, DR-12, DR-13, DR-17, DR-19) are not in the database yet; the API enforces them when those features are built.
  - Changing a column named in a hand-written rule needs a new migration that updates the rule too.
  - Assumption AS-6 in SRS v3.0 (scraped listings stay browse-only) no longer applies. CR-2026-19 records that for Dr. Primo's approval in COSC 4322.
- **SRS reference:** TE-01; DR-01 to DR-19; A8 Appendices A and C; DM-07; NFR-SEC-01, NFR-SEC-02, NFR-PRIV-01, NFR-PRIV-02.

### D-API-011: Seed reference data separately from synthetic demo data

- **Date:** 2026-12-13
- **Status:** Accepted. *Partly superseded by [D-API-013](#d-api-013-load-the-demo-listings-on-the-live-site-for-the-class-demo):* demo data now goes on the live site too; everything else here stands.
- **Context:** The old `seed.js` deleted every organization, opportunity and badge, then loaded the scraped listings and the prototype's seven badges, and copied every Firebase user into the database. Under the new model (D-API-010) the scraped listings are dropped, the badges are different, and accounts are created on first sign-in. The A8 CRUD matrix also assigns the creation of `InterestCategory` and `Badge` rows to a seed, because no user creates them. Staging needs realistic but fake data (TE-02).
- **Options considered:**
  1. *Two modes: `npm run seed` for reference data only, `npm run seed:demo` for reference data plus fictional organizations and listings.* Chosen.
  2. *Put reference data in the migration as INSERTs.* Rejected: changing a badge description would need a new migration, and Prisma's seed is the expected place.
  3. *Keep one seed that always adds demo data.* Rejected: running it against production would publish fake listings.
- **Decision:**
  - `lib/referenceData.js` holds the 12 interest categories (the causes onboarding already offers) and the 8 SRS v3.0 badges (Consistency, Variety, six Milestones). The seed and later code import the same constants.
  - `seed.js` exports `seedReference(db)` and `seedDemo(db)`. Both are idempotent: they match rows on a unique key (category or badge name, organization website) and never update or delete. Neither creates users.
  - Demo data is three clearly fictional organizations on `example.org` (a domain reserved for documentation, so a demo email can never reach a real organization): two verified with listings and supervisors, one pending with none.
  - A seed error now exits with status 1 (the old seed logged it and exited 0).
- **Rationale:** Reference data must exist everywhere, demo data must never reach production, and reruns must be safe so a deploy or a teammate can run the seed at any time.
- **Consequences:**
  - The Scrapy project in `opp_scraper/` is no longer used by anything. It's kept for now; removing it is a separate change.
  - A badge or category whose name changes in `referenceData.js` is inserted as a new row (the old one stays) because the seed never updates. Renames need a migration or a manual fix.
  - Badge images are empty until designs exist; the UI must handle a missing `imageUrl`.
- **SRS reference:** TE-01, TE-02; A8 Section 10 (CRUD matrix, "Seed migration"); FR-1.3, FR-3.2, FR-9.2, FR-9.4, FR-9.5.

### D-API-012: About 200 generated demo listings for seed:demo

- **Date:** 2026-12-16
- **Status:** Accepted
- **SRS reference:** TE-02 (demo data for development and staging)
- **Context:**
  - The project owner asked for about 200 synthetic volunteer opportunities so the app has realistic data to browse.
  - D-API-011 gives `seed:demo` only 3 hand-written listings. That's too few to exercise search, filters, paging or the interest categories.
  - An earlier version of this data targeted the prototype schema (avisink/VolunteerGo#21). It was dropped in favour of this one because TE-01 removes those tables.
- **Options considered:**
  1. *A deterministic generator script that writes the extra organizations to a committed JSON file, which `seed.js` appends to its hand-written demo organizations.* Chosen.
  2. *Hand-write 200 listings in `seed.js`.* Rejected: thousands of lines to review, and slow to change.
  3. *Generate at seed time.* Rejected: reviewers couldn't see the data, tests couldn't check it, and every machine could seed different rows.
  4. *A separate seed mode for the bigger data set.* Rejected: one demo mode is simpler, and nothing needs the 3-listing version.
- **Decision:**
  - `scripts/generateDemoListings.js` writes `data/demo_organizations.json`.
  - That file holds 38 verified organizations with 197 listings, which with the hand-written 3 makes 200. The listings cover all 12 interest categories.
  - `seed.js` appends the file to `DEMO_ORGANIZATIONS`, so the existing insert code, idempotency (organizations matched on `website`) and tests all apply unchanged.
  - The data follows D-API-011's demo conventions:
    - organization names start with "Example";
    - all addresses are on `example.org`;
    - phone numbers are in the 555-01xx range, which is reserved for fiction;
    - locations are a city ("Austin, TX") or "Remote (virtual)", never a street address (NFR-PRIV-02).
  - About a third of the listings are ongoing. The rest have one to three weekly scheduled shifts between January and June 2027, with end times after start times (DR-09).
  - Each verified organization has one or two supervisors. Background checks, orientation and training requirements vary by activity.
- **Rationale:**
  - It reuses the reviewed `seedDemo` path instead of adding a second insert path.
  - Reviewers can read the data.
  - The same seed always produces the same rows.
- **Consequences:**
  - `seed:demo` now inserts 41 organizations, 200 opportunities, 260 scheduled shifts, 400 opportunity-interest links and 57 supervisors. These counts were verified against Postgres 16 with all migrations applied: a second run inserted nothing.
  - The **VolunteerAPI migrations** CI job's row-count check changes from `12|8|3|3` to `12|8|41|200`.
  - Shift dates go stale after June 2027. To refresh them, change `START` in the generator and rerun it. Organizations already seeded are skipped, so on an existing database delete them first, or start from a fresh one.
  - The generated organization names are invented, and some may coincide with real organizations. The "Example" prefix and `example.org` addresses keep them from being mistaken for real ones.
  - Written as development and staging only; D-API-013 then put the demo data on the live site too. `npm run seed` itself is unchanged.

### D-API-013: Load the demo listings on the live site for the class demo

- **Date:** 2026-12-17
- **Status:** Accepted
- **SRS reference:** TE-02 (demo data); course demo of the deployed app
- **Context:**
  - D-API-011 kept `seed:demo` out of production ("demo data must never reach production").
  - VolunteerGo has one database: the Supabase project behind the Render deployment. There is no staging, and the deployed site is what the class and course staff see.
  - After the TE-01 migration drops the prototype data, the live site would have no listings at all.
  - The project owner decided on 2026-12-17 that the live site should show the 200 demo listings (D-API-012).
- **Options considered:**
  1. *Run `seed:demo` against the live database.* Chosen.
  2. *Keep the live site empty until real organizations sign up.* Rejected: there are no real organizations yet, so search, filters and every listing page would be empty in demos.
  3. *Create a separate staging database for demo data.* Rejected: it needs a second Supabase project and Render services, and the class demo uses the live site anyway.
- **Decision:**
  - After the TE-01 stack is merged and `prisma migrate deploy` has run on Render, run `npm run seed:demo` once against Supabase. Run it from `VolunteerAPI/` with the Supabase `DATABASE_URL` and `DIRECT_URL` in `.env`.
  - It isn't part of the Render build or start command, so it never runs by itself.
- **Rationale:**
  - The listings are visibly fictional: "Example" organization names, `example.org` addresses and 555-01xx phone numbers. Nobody can apply to a real organization by mistake, and no email from the app can reach one.
  - The seed is idempotent and deletes nothing, so running it on the live database is safe and repeatable.
- **Consequences:**
  - The live site shows fictional listings next to any real ones. Before VolunteerGo is used for real, delete them by their `example.org` websites; deleting an organization's listings removes their shifts and interest links.
  - D-API-011's "demo data must never reach production" no longer holds; the rest of D-API-011 stands.
  - If a real organization registers, it appears among 40 fictional ones.
