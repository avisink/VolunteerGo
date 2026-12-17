# CONTEXT.md

Running notes on this codebase — quirks, gotchas, and things worth knowing that don't belong in `CLAUDE.md`'s architecture overview. This file is updated regularly as new things are found; newest entries go at the top of each section. If a note here turns into something Claude must actively enforce (not just be aware of), promote it to `KEY_DECISIONS.md`.

## Current status / session handoff

_Last updated 2026-12-13. Start here in a new session; overwrite this section as things change, don't append._

**Where things stand**
- COSC 4311 is done (SRS v3.0 baselined). Sprint 0 of COSC 4322 runs Dec 14, 2026 to Jan 15, 2027: TE-01 schema, TE-02 staging, TE-03 middleware, TE-04 scheduled jobs, TE-05 CI gates (SRS v3.0 Section 12.6).
- **TE-01 is a stack of PRs that must merge together** (KEY_DECISIONS.md, "Data model"). PR 1, branch `sprint0/te01-schema`: the A8 schema, its migration, the database rule tests, the new seed and the CI migrations job. Still to come on top of it: API controllers and `lib/`, then the UI, then VolunteerSearch.
- PRs go to `main` on `avisink/VolunteerGo`. Latest decision IDs: **D-API-011, D-UI-004, D-SEARCH-003**.

**Decisions made 2026-12-13 (project owner)**
- Drop the 304 scraped listings and 260 organizations instead of keeping them as legacy rows: CR-2026-19, which retires SRS assumption AS-6.
- Reset the throwaway test users instead of migrating them (no requirement change).
- Keep both sign-in methods, email/password and Google: CR-2026-20 changes FR-1.1. Not documented in KEY_DECISIONS.md yet; give it its own small doc PR.

**Waiting on the user**
1. Review the TE-01 stack, then merge it in order in one sitting.
2. After merging: `npx prisma migrate deploy` then `npm run seed` (and `seed:demo` on non-production databases) on Supabase. The migration deletes the prototype data.
3. Add **VolunteerAPI migrations** to the required status checks once it has passed on `main`.
4. Add CR-2026-19 and CR-2026-20 to the SRS change request log for Dr. Primo.

**Environment notes for Claude**
- In Claude's cloud sessions `binaries.prisma.sh` is blocked, so `prisma generate` and `prisma migrate` can't run there. `prisma validate` and `prisma format` work if `PRISMA_QUERY_ENGINE_LIBRARY` and `PRISMA_SCHEMA_ENGINE_BINARY` point at dummy files. Test SQL on a local Postgres (`apt` Postgres 16 is usually present) and let CI's migrations job run Prisma.
- The user's npm config blocks package install scripts (`allowScripts`). Don't approve them; tests don't need them. CI uses `npm ci --ignore-scripts`.
- Local versions are Node 26 and Python 3.14; CI uses Node 24 and Python 3.13. For VolunteerSearch tests, make a venv outside the repo (or `.venv/`, which is gitignored) and run `pip install -r requirements-test.txt`.
- Never print `.env` or key contents. Check variable names, lengths or formats only. Firebase **project IDs** aren't secret, so they're fine to check.

## Pending setup (waiting on the user)

**After the TE-01 stack merges and Render has run `prisma migrate deploy`:** from `VolunteerAPI/`, with the Supabase `DATABASE_URL` and `DIRECT_URL` in `.env`, run `npm run seed` and then `npm run seed:demo`. That loads the reference data, then the 200 fictional demo listings, which go on the live site for the class demo (VolunteerAPI D-API-013). Both are safe to rerun.

Firebase and Supabase (steps 1–3) were **done 2026-10-23**; the steps are kept for reference and for teammates. Render (step 4) is still pending. All secret files are gitignored.

**1. Firebase (new project, free Spark plan)**
1. [console.firebase.google.com](https://console.firebase.google.com) → **Create a project** (e.g. `volunteergo`). Google Analytics isn't needed.
2. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable → Save.**
3. Project Overview → the **`</>` (Web)** icon → register an app (no Firebase Hosting). Copy the six `firebaseConfig` values into `VolunteerUI/.env`: `VITE_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_STORAGE_BUCKET`, `_MESSAGING_SENDER_ID`, `_APP_ID`. Replace all six; the old ones are also shifted by one line.
4. ⚙️ **Project settings → Service accounts → Generate new private key.** Save the download **over** `VolunteerAPI/firebase/serviceAccountKey.json`. Locally the API reads this file; `FIREBASE_SERVICE_ACCOUNT` in `VolunteerAPI/.env` is only read when `NODE_ENV=production`, so delete that line locally.
5. After deploying: **Authentication → Settings → Authorized domains → Add** the Render UI domain.
6. Old users don't carry over. That's fine, because the database is new too. `ProfileContext` creates the user row on first sign-in.

**2. Supabase (free)**
1. [supabase.com](https://supabase.com) → sign in with GitHub → **New project**. Choose a strong **database password** and save it in a password manager, pick the nearest region, Free plan.
2. Once it's ready: **Connect** (top bar) → **ORMs → Prisma**. It shows two URLs: the **transaction pooler** (port `6543`, ends `?pgbouncer=true`) and the **session pooler** (port `5432`). Replace `[YOUR-PASSWORD]` in both; URL-encode special characters in the password (e.g. `@` → `%40`). Don't use the direct `db.<ref>.supabase.co` host (IPv6-only).
3. `VolunteerAPI/.env`: `DATABASE_URL=<transaction pooler>`, `DIRECT_URL=<session pooler>`.
4. Supabase free projects **pause after ~7 days without activity**. Restore them from the dashboard before demos.

**3. Local `.env` fixes (same time)**
- `VolunteerAPI/.env`: `PORT=3000` (currently `5000`), `FRONTEND_URL=http://localhost:5173` (currently the old Render site, which blocks local CORS), and optionally `ADMIN_UIDS=<your Firebase UID>` (Authentication → Users, after signing up). Delete the unused `VITE_GOOGLE_*`, `VITE_FIREBASE_*` and `VITE_API_BASE_URL` lines.
- `VolunteerSearch/.env`: `VITE_API_BASE_URL=http://localhost:3000` (currently the old Render API).
- `VolunteerUI/.env`: needs `VITE_CLERK_PUBLISHABLE_KEY` set to anything (see Known quirks). Remove the `VITE_SENDGRID_*` lines, which nothing in the UI uses.

**4. Render deploy (after local works)**
1. [render.com](https://render.com) → sign in with GitHub (no card needed) → **New → Blueprint** → pick `avisink/VolunteerGo`. It reads `render.yaml` and creates `volunteergo-api`, `volunteergo-search` and `volunteergo-ui`.
2. It asks for every `sync: false` value. Fill in the secrets now (Supabase URLs, `FIREBASE_SERVICE_ACCOUNT` = the whole key JSON, SendGrid, Firebase web config, LocationIQ, Pexels). For the URLs you don't know yet, enter a placeholder.
3. After the first deploy, copy each service's `.onrender.com` URL and set: API `FRONTEND_URL` = UI URL; search `VITE_API_BASE_URL` = API URL and `FRONTEND_URL` = UI URL; UI `VITE_API_BASE_URL` = API URL and `VITE_SEARCH_URL` = search URL. **Redeploy the UI** (VITE values are baked in at build time).
4. Add the UI domain to Firebase authorized domains (step 1.5).
5. **SendGrid:** the sender is hardcoded as `volunteergoconfirmation@outlook.com` in `userController.js`. A new SendGrid account must verify that sender (or another one, plus a code change) before emails send. Applying still works if email fails.

**Other services**
- [ ] **Pexels and LocationIQ:** working keys verified; replace them if they belong to the teammate (both free, no card).
- [ ] **OpenAI:** only needed if the unmounted chat feature is revived.
- [ ] **Google Maps / Geocode:** don't recreate (D-UI-001). Whoever owns that Google Cloud project should delete the old keys; they were public in the deployed bundle and caused the ~$800 bill.

## Map / geocoding alternatives (if a map comes back)

The map page is a stretch feature: its code is kept, but its Google keys are removed (D-UI-001). When it's rebuilt, use something with no surprise billing:

- **Geocoding: LocationIQ.** The project already has a working key (`VITE_LOCATIONIQ_ACCESS_TOKEN`). The free tier is 5,000 requests/day and needs no credit card, so it can't bill you. Its API is OpenStreetMap/Nominatim-compatible.
- **Geocoding: Nominatim** (OpenStreetMap's public geocoder). Free with no key, but limited to 1 request/second and needs an identifying User-Agent. Fine for small scripts, not for per-page-view use.
- **Map rendering: Leaflet + `react-leaflet` with OpenStreetMap tiles.** Free, no key, simple. OSM's tile policy discourages heavy traffic, which is fine at class-project scale.
- **Map rendering: MapLibre GL JS** (open-source fork of Mapbox GL) with **OpenFreeMap** tiles (free, no key) or **MapTiler**'s free tier. Better looking and faster than Leaflet, with vector tiles.
- **Mapbox:** generous free tier, but needs a card on file, so overage billing is possible. Avoid for the same reason as Google.
- **Whatever is chosen, geocode once, not per view.** The old page geocoded every opportunity's address on every visit, which is what multiplies API calls. Store `latitude`/`longitude` on `Opportunity` when it's created or seeded and read them from the DB. Set usage caps or budget alerts on any paid key, and never put an unrestricted paid key in a `VITE_` variable (it's public).

## Known quirks

- **Don't rename CI jobs.** The repo's branch rules require status checks by job name (`VolunteerAPI tests`, `VolunteerUI lint + build`, `VolunteerSearch tests`). Renaming one (as PR #10 first did, to `VolunteerUI lint + test + build`) leaves the required check "Expected — waiting for status" forever and blocks the merge, even though the run passed. To rename, update the required checks in the repo settings in the same change.
- **`VolunteerUI` lint has 7 known warnings** (`react-hooks/exhaustive-deps`) and 0 errors since D-UI-002. Errors fail CI. Don't "fix" a warning by adding a dependency without checking for refetch loops in the browser.
- **`VITE_CLERK_PUBLISHABLE_KEY` is required even though Clerk is unused**: `VolunteerUI/src/main.jsx` throws `Missing Publishable Key` at startup without it, so the UI won't render. Set any placeholder value locally. Removing the check counts as touching Clerk/auth wiring, so ask first (KEY_DECISIONS.md).
- **`Chat` field naming mismatch**: `VolunteerAPI/chatModel/chatModel.js` reads/writes `conversationID` in its Prisma calls, but the `Chat` model in `prisma/schema.prisma` defines the field as `conversationId`. Verify which is actually correct (or whether this is silently broken) before touching chat persistence.
- **`@clerk/*` packages are unused**: they're listed in `package.json` for both `VolunteerAPI` and `VolunteerUI`, but nothing imports them (only the leftover env-var check in `main.jsx` remains, see above) — Firebase is the real auth system. See KEY_DECISIONS.md.
- **`OpportunityContext` caches opportunities in `localStorage`**: the unfiltered opportunity list is cached client-side and reused across sessions; only filtered/forced-refetch requests hit the network. Stale-looking data after a backend change is expected behavior, not a bug — clear `localStorage` or pass `forceRefetch` to see fresh data.
- **`level.js` and `opp_scraper/` are standalone scripts**, not wired into `server.js` — they're run manually (`node level.js`, Scrapy CLI) rather than as part of the normal request flow.

## Open questions / things to verify

- **Chat endpoint is unmounted**: `VolunteerAPI/routes/chatRoutes.js` defines `POST /` → `chatHandler`, but `app.js` (formerly `server.js`) never does `app.use("/chat", ...)`, so it's unreachable. Intentional (feature shelved) or an oversight? Combined with the `conversationID`/`conversationId` mismatch above, chat may be fully dead code.
- **Write endpoints are now all authenticated** (D-API-007). Open question for the SRS: should read endpoints like `GET /users` (every profile, public) stay public?
