# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

VolunteerGo is a gamified volunteer-matching platform with three independently-run services in this monorepo:

- **`VolunteerUI/`** — React 19 + Vite frontend. Full docs: [VolunteerUI/README.md](./VolunteerUI/README.md).
- **`VolunteerAPI/`** — Node/Express REST API, the system of record (PostgreSQL via Prisma). Full docs: [VolunteerAPI/README.md](./VolunteerAPI/README.md).
- **`VolunteerSearch/`** — Python FastAPI service that does AI-powered opportunity search/recommendations. Full docs: [VolunteerSearch/README.md](./VolunteerSearch/README.md).

There is no root build; each service has its own `package.json`/`requirements.txt` and must be installed and run separately.

**Before making changes, check [KEY_DECISIONS.md](./KEY_DECISIONS.md)** for constraints that must be respected. See [CONTEXT.md](./CONTEXT.md) for running notes, quirks, and things worth knowing that don't belong in this architecture overview — it's updated more frequently than this file.

This repo is also a software engineering class project, so its documentation is a deliverable, not an afterthought. The SRS gives the requirements context (links to be added):
- SRS: _TBD — the user will add the link_

## Documentation rule (mandatory)

Every decision made while working in this repo must be documented in detail **in the same change that makes it**. This includes design and architecture choices, tooling, libraries, test strategy, CI, conventions, and deliberate "we chose not to do X" calls. Treat documentation as part of finishing the task, not a follow-up.

**Where it goes:**
- **Decisions about one service** go in the **Decision log** section of that service's README ([VolunteerAPI/README.md](./VolunteerAPI/README.md), [VolunteerUI/README.md](./VolunteerUI/README.md), [VolunteerSearch/README.md](./VolunteerSearch/README.md)). Give each one the next ID (`D-API-NNN` / `D-UI-NNN` / `D-SEARCH-NNN`).
- **Decisions that span services** (CI, repo layout, auth across services, shared conventions) go in [KEY_DECISIONS.md](./KEY_DECISIONS.md).
- **Quirks, gotchas, and open questions** that aren't decisions go in [CONTEXT.md](./CONTEXT.md).

**What each decision entry must contain:** date, context (the problem or what prompted it), options considered (including ones rejected), the decision, rationale, consequences and trade-offs (what it costs, what it rules out, follow-up work), and, where relevant, which SRS requirement it serves. If an existing decision is reversed, don't delete it: mark it **Superseded by `<new ID>`** and add the new entry.

**Keeping the READMEs current:** when a change affects what a README describes (setup, env vars, endpoints, routes, scripts, tests, architecture), update that README in the same change. The service READMEs are the living, human-facing docs; CLAUDE.md stays a short map for Claude.

## Pull request size rule (mandatory)

Keep pull requests bite-sized so they're easy to review. One PR does one thing: one feature gate, one bug fix, one refactor, one doc change. If a task has several parts, open several PRs, each on its own branch, rather than one large one. When a later part builds on an earlier one, stack the branches (base the PR on the earlier branch) so each diff shows only its own change. Each PR still carries its own tests and documentation (see the rule above). Rationale: KEY_DECISIONS.md ("Pull requests: small, one change each").

## SRS changes (mandatory)

SRS v3.0 is the requirements baseline, and the owner wants every departure from it tracked so the SRS can be edited by change request. Whenever a change makes the build differ from the SRS (a requirement, a listed flag, tooling or process in Section 12), add a row to [SRS_CHANGES.md](./SRS_CHANGES.md) **in the same PR**. This includes changes the owner asks for. Quote the SRS ID or section, and say whether it needs an SRS change or is a temporary gap. When it's unclear whether the SRS covers something, check the SRS (`VolunteerGo_SRS_v3.0.docx` in the Drive folder) rather than guessing, and mention the difference to the owner when you report back. Rationale: KEY_DECISIONS.md ("SRS change log").

## Task IDs and branch names (mandatory)

Every task has an ID (`task1`, `task2`, ...) that is never reused or renumbered. Work is tracked in **GitHub Issues** plus a **GitHub Project** board, as SRS Section 12.4 asks:
- Each task is one issue titled `task<N>: <short title>`, labeled `task`.
- Backlog items not yet picked up are issues labeled `backlog`, with no task ID.
- The board column is the task's status, with a WIP limit of 2.
- A PR names the task ID and SRS ID in its title, and its body says `Closes #<issue>`.

The **VolunteerGo task tracker** Google Doc ("VolunteerGo SWE" Drive folder) is a readable mirror. Keep it in step when an issue opens or closes. Take the next free ID from the highest `task<N>` among the issues; ask the user if unsure.

Branches follow SRS v3.0 Section 12.4: short-lived, one change each, named `<type>/<SRS-ID>-<short-description>`, e.g. `feat/US-08a-log-shifts`, `feat/TE-05-dependency-audit`. Without an SRS ID use `<type>/<short-description>` (`docs/branch-naming-srs`), or `fix/<issue-number>-<short-description>` for a bug with a GitHub issue (`fix/123-rounding`). Types: `feat`, `fix`, `test`, `docs`, `chore`. Older branches (`claude/...`, `ayo-task...`, `context-setting`, `sprint0/...`) keep their names. Rationale: KEY_DECISIONS.md ("Branch names follow SRS Section 12.4").

## Commands

### VolunteerUI (frontend)
```bash
cd VolunteerUI
npm install
npm run dev       # Vite dev server (http://localhost:5173)
npm run build     # production build
npm run lint      # ESLint
npm run preview   # preview a production build
npm test          # Vitest + React Testing Library (jsdom), tests in VolunteerUI/tests/
npx vitest run tests/smoke.test.jsx   # one file
```
UI tests render the whole app with `renderApp(path)` / `signInAs(user)` from `tests/helpers.jsx`; `tests/setup.js` mocks Firebase and stubs `fetch`, so they need no `.env` or backend (D-UI-003). Lint must have 0 errors (CI blocks on them).

### VolunteerAPI (backend)
```bash
cd VolunteerAPI
npm install
npm run dev        # nodemon server.js
npm start          # node server.js
npm run seed       # = node seed.js; seeds DB (wipes Opportunity/Organization/Badge rows first)
npx prisma migrate dev --name <name>   # create/apply a migration
npx prisma generate                    # regenerate the Prisma client after schema changes
```
Tests use Jest + Supertest and live in `VolunteerAPI/tests/`:
```bash
npm test                                   # run all tests
npx jest tests/opportunities.test.js       # one file
npx jest -t "returns 404"                  # tests matching a name
```
`app.js` builds and exports the Express app; `server.js` only calls `app.listen`, so tests `require("../app")` without binding a port. Tests mock `db/db` (the Prisma client) and `firebase/firebaseAdmin.js` (which reads a service-account key at import time) with `jest.mock`, so they need no database or Firebase credentials. Any test file that loads `app.js` must keep the Firebase mock, because `userController.js` imports Firebase admin. Rationale and trade-offs: decisions D-API-001 to D-API-004 in the API README.

### VolunteerSearch (AI search service)
```bash
cd VolunteerSearch
pip install -r requirements.txt
uvicorn main:app --reload   # dev server, default http://localhost:8000

pip install -r requirements-test.txt   # light test deps (no PyTorch)
pytest -q                               # tests; force ENV=production (keyword path), stub the API call
pytest tests/test_search.py -k stop     # tests matching a name
```

### Merging
The repo allows **squash merges only** (SRS Section 12.4): one commit per PR on `main`, titled with the PR title. For a stacked PR, after its base PR is squash-merged, merge `main` into the stacked branch and change its base to `main` before merging it. Otherwise it lands in the old base branch.

### CI
`.github/workflows/ci.yml` (GitHub Actions) runs on every PR and on pushes to `main`, with three parallel jobs and no secrets: `api` (`npm audit --omit=dev --audit-level=high`, then `npm test`), `ui` (the same audit, then `npm run lint`, where errors block and warnings don't, then `npm test`, then `npm run build`), and `search` (`pytest`, then `pip-audit -r requirements-prod.txt`). A high or critical advisory in a production dependency fails the job: fix the dependency, don't skip the step (KEY_DECISIONS.md, "Dependency audit in CI"). When adding tests or changing how a service is built, make sure its CI job still covers it.

Scheduled jobs (SRS TE-04) run from `.github/workflows/scheduled-jobs.yml` on a cron schedule and by hand ("Run workflow"), never on PRs. Its jobs live in `VolunteerAPI/jobs/` (the Supabase keep-alive, D-API-014, and the daily encrypted backup, D-API-015), each on its own cron line, and it reads three repository secrets: `SUPABASE_DB_URL`, `SUPABASE_DIRECT_URL` and `BACKUP_PASSPHRASE`. Never upload an unencrypted dump. Never move a scheduled job into `ci.yml`. Rationale: KEY_DECISIONS.md ("Scheduled jobs run on GitHub Actions").

Automated PR review is **GitHub Copilot code review** (turned on by a repo ruleset), guided by `.github/copilot-instructions.md`. The full rubric is the `/pr-review` skill (`.claude/skills/pr-review/SKILL.md`), for local use. If you change one, change both. Don't add Claude-powered review jobs to CI. Rationale is in KEY_DECISIONS.md.

### Deployment
All three services deploy to Render's free tier from `render.yaml` (Blueprint), and the database is Supabase. Keep `render.yaml` in sync with env vars and build commands. Rationale is in KEY_DECISIONS.md (hosting entry), and setup steps are in CONTEXT.md.

### Running the full stack locally
All three processes are started independently and talk to each other over HTTP — run each `dev`/`uvicorn` command above in its own terminal. `VolunteerSearch` needs `VolunteerAPI` to be running so it can fetch `/opportunities` on startup.

Environment variables that matter (each service loads its own `.env`):
- **VolunteerAPI**: `DATABASE_URL` (Supabase transaction pooler), `DIRECT_URL` (session pooler, used by migrations), `ADMIN_UIDS` (Firebase UIDs allowed to edit catalog data), `PORT`, `FRONTEND_URL` (the only CORS origin allowed), `JWT_SECRET`, `OPENAI_API_KEY` (chat controller), `VITE_SENDGRID_API_KEY`. Firebase admin reads `firebase/serviceAccountKey.json` (path relative to cwd, so run from `VolunteerAPI/`) unless `NODE_ENV=production`, where it parses `FIREBASE_SERVICE_ACCOUNT` JSON instead.
- **VolunteerUI**: `VITE_API_BASE_URL`, `VITE_SEARCH_URL` (VolunteerSearch base URL), `VITE_FIREBASE_*`, LocationIQ (city autocomplete), and Pexels keys. The Google Maps/Geocode vars are intentionally unset after a large bill: the `/map` page is a stretch feature (D-UI-001). Don't add Google keys back or introduce a paid maps API without asking; free alternatives are listed in CONTEXT.md.
- **VolunteerSearch**: `ENV` (`production` switches to keyword-only scoring) and, confusingly, `VITE_API_BASE_URL` for the VolunteerAPI URL (defaults to `http://localhost:3000`). `FRONTEND_URL` (comma-separated CORS origins; `localhost:5173` is always allowed).

The root `package.json` is a stray dependency list, not a workspace — don't install or build from the repo root.

## Architecture

### Data flow between services
- `VolunteerUI` talks directly to `VolunteerAPI` for all CRUD (users, opportunities, organizations, badges, friends) via `VITE_API_BASE_URL`.
- `VolunteerUI` talks directly to `VolunteerSearch` for the AI-powered search/recommendation endpoint (`POST /search`).
- `VolunteerSearch` is stateless with respect to the DB: on startup (FastAPI `lifespan` in `VolunteerSearch/main.py`) it fetches all opportunities from `VolunteerAPI`'s `/opportunities` endpoint, builds a text blob per opportunity, and (in non-production only) encodes them with `sentence-transformers` (`all-MiniLM-L6-v2`) into cached vectors (`opportunity_vecs.pkl`). In production (`ENV=production`) it skips the embedding model entirely and falls back to pure keyword scoring — the two code paths in `/search` (`IS_PRODUCTION` branch) behave quite differently, so check which one is relevant before changing scoring logic. Opportunity data is only refreshed when the service restarts, not live.

### VolunteerAPI structure
Standard Express MVC-ish layout: `routes/` mount path prefixes in `server.js` (`/users`, `/opportunities`, `/organizations`, `/badges`, `/friends`) and delegate to `controllers/`, which use the shared Prisma client from `db/db.js`. `prisma/schema.prisma` is the source of truth for the data model — key relations:
- `Organization` 1—N `Opportunity`.
- `User` M—N `Opportunity` twice (`opportunities` = applied/joined, `savedOpportunities` = bookmarked) — distinguish these when querying or updating.
- `User` M—N `User` (`friends`/`friendOf`, self-relation) plus a separate `FriendRequest` model for pending sender/receiver requests with a `status` field.
- `User` M—N `Badge`.
- `Chat` stores chat prompts/responses by `conversationId` (see CONTEXT.md for a naming mismatch to check before touching chat persistence). Note `routes/chatRoutes.js` exists but is **not mounted** in `server.js`, so the chat endpoint is currently unreachable.

Note: the README describes search as "OpenAI embeddings", but `VolunteerSearch` actually uses local `sentence-transformers` (no OpenAI dependency); OpenAI is only used by the API's chat controller.

Every write route requires `verifyFirebaseToken`. Catalog writes (opportunities/organizations/badges) also need `requireAdmin` (`ADMIN_UIDS`), and `:id` user writes need `requireSelf` (D-API-007). Don't add an unauthenticated write route. Auth (`middleware/auth.js`) is **Firebase**: `verifyFirebaseToken` verifies a Firebase ID token via `firebase-admin` (`firebase/firebaseAdmin.js`) and attaches the decoded token to `req.user`; `optionalAuthenticateToken` is a separate, JWT-based (not Firebase) guest-optional variant. See KEY_DECISIONS.md before touching auth.

Feature flags: `config/featureFlags.js` holds one boolean per gateable feature and `isEnabled(name)` is the only way to read one (D-API-009). A feature's routes take `requireFeature(name)` from `middleware/featureGate.js`, placed before the auth middleware, which answers 503 while the flag is off. Code that merely uses another feature checks `isEnabled` and skips that step. The other services keep a copy of the flag list (`VolunteerSearch/feature_flags.py`, `VolunteerUI/src/config/featureFlags.js`); `tests/featureFlagsSync.test.js` fails if a copy differs, so change a flag in every copy. Cross-service rules: KEY_DECISIONS.md ("Feature gates"). The list of flags and the steps to toggle one are in FEATURE_FLAGS.md; add a row there when you add a flag.

Gamification logic: points and levels are computed **only on the server**, in `lib/gamification.js` (D-API-005). Applying to an opportunity (`PUT /users/:id/opportunities/add`, 🔒) awards the opportunity's points and recomputes the level in one transaction. Never add an endpoint that lets the client set points or level. `level.js` is a manual backfill that uses the same helper. Badges are awarded only by the server, in `lib/badges.js`, as part of the action that earns them (apply, onboarding, friend accept; D-API-006). There's no award endpoint, and the client never decides badges.

`opp_scraper/` is a separate Scrapy project used to scrape opportunity listings into `opportunity_updated.json`, which `seed.js` reads to populate `Organization`/`Opportunity` rows (deduplicating organizations by name) when seeding the database.

### VolunteerUI structure
- `contexts/` holds app-wide React Context providers wrapped around the whole app in `components/App/App.jsx` (`OpportunityProvider`, `ProfileProvider`, `LeaderboardProvider`) plus `hooks/useAuth.jsx`'s `AuthProvider`, which wraps Firebase's `onAuthStateChanged` and exposes `{ user, token, isLoaded, isSignedIn }`.
- `contexts/OpportunityContext.jsx` caches the unfiltered opportunity list in `localStorage`, stale-while-revalidate: it shows the cache at once and always fetches a fresh copy, and only the newest request may update the list (D-UI-006).
- Routing is a flat `react-router-dom` `<Routes>` tree in `components/App/App.jsx`; each route maps to a same-named folder under `components/`.
- Feature flags: `config/featureFlags.js` + `isEnabled(name)` (D-UI-004). Wrap a feature's route element in `<FeatureGate flag="name" page>` (shows `FeatureUnavailable` while off) and its links and entry points in `<FeatureGate flag="name">` (renders nothing while off).
- `firebase.js` initializes the Firebase client SDK used by `useAuth.jsx` and by sign-in/sign-up pages.
