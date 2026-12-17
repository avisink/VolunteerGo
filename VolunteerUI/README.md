# VolunteerUI

The VolunteerGo frontend: a React 19 single-page app built with Vite. Users sign in with Firebase and browse, search, save and apply for volunteer opportunities. They earn points and badges and compete with friends on a leaderboard. It calls **VolunteerAPI** for all reads and writes and **VolunteerSearch** for AI-powered search.

> This README is a living document. Per the repo's [documentation rule](../CLAUDE.md#documentation-rule-mandatory), update it whenever setup, routes, env vars, scripts, tests, or architecture change, and record every decision in the [Decision log](#decision-log) below.

## Contents

- [Setup](#setup)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Pages and routes](#pages-and-routes)
- [State and data flow](#state-and-data-flow)
- [Authentication](#authentication)
- [Testing](#testing)
- [Known issues](#known-issues)
- [Decision log](#decision-log)

## Setup

Prerequisites: Node.js 18+, VolunteerAPI running, and (for search) VolunteerSearch running.

```bash
cd VolunteerUI
npm install
npm run dev        # http://localhost:5173
```

VolunteerSearch only accepts requests from `http://localhost:5173` and the deployed site, so keep the default dev port.

## Environment variables

Loaded from `VolunteerUI/.env`. Vite only exposes variables that start with `VITE_`, and their values are **built into the JavaScript bundle**, so anyone who loads the site can read them. Never put server secrets here.

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | VolunteerAPI base URL |
| `VITE_SEARCH_URL` | VolunteerSearch base URL (`POST /search`) |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | Firebase client config (`src/firebase.js`) |
| `VITE_GOOGLE_MAPS_API_KEY`, `VITE_GOOGLE_MAP_ID`, `VITE_GOOGLE_GEOCODE_API_KEY` | Map page (stretch feature). **Intentionally unset**, see [D-UI-001](#d-ui-001-keep-the-map-page-as-a-stretch-feature-with-google-maps-keys-removed) |
| `VITE_LOCATIONIQ_ACCESS_TOKEN` | City autocomplete (`CitySearch`) |
| `VITE_PEXELS_API_KEY` | Opportunity images (`src/utils/getImage.js`) |
| `VITE_CLERK_PUBLISHABLE_KEY` | **Required at startup** even though Clerk is unused, see [Known issues](#known-issues) |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with hot reload |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | ESLint (`eslint.config.js`) |
| `npm test` | Run the Vitest test suite once |
| `npm run test:watch` | Vitest in watch mode, re-running tests as files change |

## Project structure

```
VolunteerUI/src/
├── main.jsx            # entry: wraps <App> in AuthProvider
├── firebase.js         # Firebase client SDK init (exports auth)
├── components/
│   ├── App/App.jsx     # context providers + the <Routes> tree
│   └── <Feature>/      # one folder per page or component (JSX + CSS)
├── contexts/           # OpportunityContext, ProfileContext, LeaderboardContext
├── hooks/useAuth.jsx   # AuthProvider / useAuth
├── utils/              # getImage (Pexels), loadGoogleMaps
├── config/featureFlags.js  # feature flags and isEnabled(); a copy of VolunteerAPI's list
└── data/opportunities.js   # static sample data, not imported anywhere
```

Tests live outside `src/`, in `VolunteerUI/tests/` (`setup.js`, `helpers.jsx`, `*.test.jsx`).

## Pages and routes

All routes are defined in one flat list in `components/App/App.jsx`. Each one points to the component folder with the same name.

| Path | Component | Purpose |
|---|---|---|
| `/` | `HomePage` | Landing and browse |
| `/search` | `SearchPage` | AI search via VolunteerSearch |
| `/login`, `/signup` | `LoginPage`, `SignupPage` | Firebase sign-in and sign-up |
| `/onboarding` | `Onboarding` | Collect interests, skills and location |
| `/profile` | `ProfilePage` | Your profile, badges, friends (`FriendsPage` is rendered inside it) |
| `/public-profile/:userId` | `PublicProfile` | Another user's profile. Behind the `publicProfiles` flag (UI-only); links to it go through `ProfileLink` |
| `/leaderboard` | `Leaderboard` | Points ranking. Behind the `leaderboard` flag (UI-only) |
| `/saved` | `SavedPage` | Saved opportunities. Behind the `savedOpportunities` flag |
| `/opportunity/:id` | `OpportunityPage` | Opportunity detail and apply |
| `/map` | `LocationPage` | Map view. Stretch feature, not linked in the nav, no API keys (D-UI-001). Behind the `map` flag, which ships **off**, so the route shows "Temporarily unavailable" |

## Feature flags

Any gateable feature can be switched off in code while the rest of the app keeps working ([D-UI-004](#d-ui-004-feature-flags-with-a-featuregate-component); cross-service rules in [KEY_DECISIONS.md](../KEY_DECISIONS.md#feature-gates-code-level-flags-one-file-per-service)).

- `src/config/featureFlags.js` is a copy of `VolunteerAPI/config/featureFlags.js` (the source of truth), with the same names and values. A VolunteerAPI test fails if they differ, so change a flag in every copy. `VITE_` values aren't used: flags live in code.
- `isEnabled("flagName")` is the only way code asks about a flag. An unknown name throws in development and tests; in a production build it logs an error and counts as on.
- `<FeatureGate flag="flagName" page>` wraps a route's element: while the flag is off, visiting the route shows `FeatureUnavailable` ("Temporarily unavailable", with a link home) instead of the page.
- `<FeatureGate flag="flagName">` wraps a nav link, button, tab or other entry point: while the flag is off it renders nothing, or its `fallback` prop.
- Code that only *uses* another feature checks `isEnabled` and skips that piece, and should treat a `503` from the API or search service the same way.

Flags so far: `map` (off; UI-only), `confirmationEmail`, `friends`, `badges`, `gamification`, `savedOpportunities`, `applications`, `leaderboard` (UI-only), `publicProfiles` (UI-only), `aiSearch`. Every flag, what it turns off and how to toggle it: [FEATURE_FLAGS.md](../FEATURE_FLAGS.md).

## State and data flow

App-wide state lives in React Context. There's no Redux or other state library.

- **`AuthProvider`** (`hooks/useAuth.jsx`, wraps everything in `main.jsx`) listens to Firebase's `onAuthStateChanged` and exposes `{ user, token, isLoaded, isSignedIn }`.
- **`OpportunityProvider`**: `fetchOpportunities(searchResults, forceRefetch)`.
  - The unfiltered list is **cached in `localStorage`** under `opportunities`, **stale-while-revalidate** ([D-UI-006](#d-ui-006-refresh-the-opportunity-cache-on-every-visit-stale-while-revalidate)): the cached list shows at once, with no spinner, and a fresh copy is always fetched from `GET /opportunities` and swapped in, then cached.
  - Requests with `keyword` or `city`, or with `forceRefetch`, skip the cache and fetch. Filtered results are never cached.
  - Only the newest request updates the list, so a slow refresh can't overwrite a newer search. If the API fails, the cached list stays. A corrupt cache is ignored.
- **`ProfileProvider`**: loads the signed-in user with `GET /users/by-uid/:uid`. On a 404 it creates the user (`POST /users`), then fetches again. Sends the Firebase token as a bearer token.
- **`LeaderboardProvider`**: `GET /users`, exposes `refreshLeaderboard`.
- **Badges** are awarded by the API (VolunteerAPI D-API-006). Apply, onboarding and friend accept return `badgesEarned`, which `BadgeModal` shows. The old client-side `badgeService` was removed.

Network calls use a mix of `fetch` and `axios`.

## Authentication

Firebase Authentication (`firebase/auth`), **email/password sign-in only**, is the only auth system in use (see [KEY_DECISIONS.md](../KEY_DECISIONS.md#auth-firebase-is-canonical-not-clerk)). After sign-in, `useAuth` provides the Firebase ID token, and components send it as `Authorization: Bearer <token>` to the API routes that require it. Every API write requires it since VolunteerAPI D-API-007, so any new `fetch`/`axios` call that changes data must include the header.

## Testing

Tests use **Vitest** and **React Testing Library** in a simulated browser (jsdom), and live in `tests/` ([D-UI-003](#d-ui-003-vitest--react-testing-library-for-ui-tests)). They need no `.env`, no Firebase project and no running API.

```bash
npm test                              # all tests, once
npm run test:watch                    # re-run on change
npx vitest run tests/smoke.test.jsx   # one file
npx vitest run -t "signed in"         # tests whose name matches
```

How they work:
- `tests/setup.js` runs before every test file. It mocks `src/firebase.js` and `firebase/auth` (so Firebase is never contacted), replaces `fetch` with a stub that answers `200 []`, clears `localStorage`, and resets the URL to `/`.
- `tests/helpers.jsx` has `renderApp(path)`, which renders the whole app the way `main.jsx` does at a given URL, and `signInAs(user)`, which makes the mocked Firebase report a signed-in user. Call `signInAs` **before** `renderApp`. The default is signed out.
- A test that needs specific API data replaces the stub: `fetch.mockImplementation(async (url) => ...)`. Components that use `axios` need `vi.mock('axios')` in that test file.
- Tests import `describe`, `test`, `expect` and `vi` from `vitest` (no globals), so ESLint needs no extra configuration.

**Current coverage (63 tests):**
- `tests/opportunityCache.test.jsx`: `OpportunityContext`'s cache (D-UI-006). The cached list shows at once with no spinner and is then replaced by the API's list and re-cached; with no cache, a spinner then the list; a filtered search neither reads nor writes the cache; a slow unfiltered refresh doesn't overwrite a newer search; an API failure keeps the cached list; a corrupt cache is ignored.
- `tests/smoke.test.jsx`: the app renders its navbar and home page signed out, and shows the signed-in links and Logout when signed in.
- `tests/flag-aiSearch.test.jsx`: off, searching on `/search` calls `GET /opportunities?keyword=` and never VolunteerSearch, and the button reads "Search"; on, it calls VolunteerSearch. On and off, `/saved` shows or hides "Suggested For You" and asks for recommendations or doesn't.
- `tests/flag-publicProfiles.test.jsx`: on and off, `/public-profile/:userId` (profile vs unavailable page) and whether leaderboard names link to profiles (the rows still show either way).
- `tests/flag-leaderboard.test.jsx`: on and off, `/leaderboard` (page vs unavailable page, nav link, whether `GET /users` is fetched) and the profile rank box.
- `tests/flag-applications.test.jsx`: on and off, "I Want to Help" on `/search` and `/opportunity/:id`, with both pages still rendering.
- `tests/flag-savedOpportunities.test.jsx`: on and off, for `/search` (bookmark buttons, Saved nav link, opportunities still listed) and `/saved` (page vs unavailable page). Seeds the `opportunities` `localStorage` cache that `OpportunityContext` reads.
- `tests/flag-gamification.test.jsx`: on and off, for the navbar and `/profile` (points and progress bars) and `/public-profile/:userId` (points and level).
- `tests/flag-badges.test.jsx`: on and off, for `/profile` (Badges tab, `/badges` request) and `/public-profile/:userId` (badges section).
- `tests/flag-friends.test.jsx`: on and off, for `/profile` (Friends tab), `/leaderboard` (Friends filter, `/friends` requests) and `/public-profile/:userId` (add-friend button, `/friends` requests). Mocks `axios`, which these pages use.
- `tests/flag-confirmationEmail.test.jsx`: renders `ApplyModal` with the real providers; with the flag off, submitting still applies, shows no error and never calls the email endpoint; with it on, it does.
- `tests/flag-map.test.jsx`: the `map` flag ships off; off, `/map` shows the unavailable page and the navbar still works; on, the page renders (with `LocationPage` mocked).
- `tests/featureFlags.test.jsx`: `isEnabled` (on, off, unknown name throws in development and logs in a production build) and `FeatureGate` (children while on; the unavailable page with a link home for a page, nothing or the fallback otherwise, while off). Tests switch a flag by setting it on the exported `featureFlags` object and restoring it afterwards.

What they can't catch: anything about the real backend, real Firebase, CSS/layout (CSS isn't loaded), or third-party widgets. Nothing runs in a real browser.

**CI:** the `ui` job in `.github/workflows/ci.yml` runs `npm run lint`, `npm test`, then `npm run build` on every PR. Lint errors fail CI; warnings don't (see [D-UI-002](#d-ui-002-clean-up-lint-and-make-it-blocking-in-ci)).

### Dependency audit

CI fails this service's job on any high or critical advisory in a production dependency (SRS TE-05, NFR-SEC-09; KEY_DECISIONS.md, "Dependency audit in CI"). To run the same check locally:

```bash
npm audit --omit=dev --audit-level=high
```

## Known issues

- **Unused Clerk key is still required.** `main.jsx` throws `Missing Publishable Key` if `VITE_CLERK_PUBLISHABLE_KEY` isn't set, but the value is never used. Clerk was otherwise removed in favour of Firebase. Removing the check needs your confirmation first (see KEY_DECISIONS.md about Clerk).
- **`src/data/opportunities.js`** isn't imported anywhere.
- **7 `react-hooks/exhaustive-deps` lint warnings** (FriendsPage, DraggableCard, Leaderboard, MapSearch, Onboarding, OpportunityGrid, ProfileContext). They're left on purpose, see [D-UI-002](#d-ui-002-clean-up-lint-and-make-it-blocking-in-ci).

## Decision log

Each entry records why the UI is the way it is. Newest at the bottom. Format and rules: [CLAUDE.md → Documentation rule](../CLAUDE.md#documentation-rule-mandatory). Decisions that span services live in [KEY_DECISIONS.md](../KEY_DECISIONS.md).

### Inherited decisions (before this log started)

These were in place before 2026-10-22, and their rationale wasn't written down. They're recorded so later decisions can refer to them.

- **React + Vite, plain JavaScript (no TypeScript), custom CSS per component.** Rationale not documented.
- **React Context for app-wide state** instead of a state library. Rationale not documented.
- **Cache the unfiltered opportunity list in `localStorage`.** Probably to avoid re-downloading the full list on every visit. Rationale not documented. *Changed by [D-UI-006](#d-ui-006-refresh-the-opportunity-cache-on-every-visit-stale-while-revalidate): the cache stays, but is refreshed on every visit.*
- **Firebase Authentication** on the client. See [KEY_DECISIONS.md](../KEY_DECISIONS.md#auth-firebase-is-canonical-not-clerk).
- **Search goes straight from the UI to VolunteerSearch** instead of through VolunteerAPI. Rationale not documented.

### D-UI-001: Keep the map page as a stretch feature, with Google Maps keys removed

- **Date:** 2026-10-22
- **Status:** Accepted
- **Context:** The `/map` page (`LocationPage`, `MapSearch`, `utils/loadGoogleMaps.js`) uses the Google Maps JavaScript API, Places Autocomplete, and the Google Geocoding API. It geocodes **every opportunity's address on every page load**, so calls grow with opportunities × visits, and the project was billed about **$800**. The nav links were already commented out, but the route still works if visited directly. The keys were in `VITE_` variables, so they were public in the JS bundle.
- **Options considered:**
  1. *Delete the page, components and dependencies.* Rejected: the team wants the map back later as a stretch feature.
  2. *Keep the code, remove the Google keys from the environment, and plan to rebuild on a free provider.* Chosen.
  3. *Keep Google with fixes* (geocode once at seed time, restrict keys, budget cap). Rejected for now: still needs billing enabled on a Google Cloud project.
- **Decision:** All map code and dependencies stay as they are. The Google variables (`VITE_GOOGLE_MAPS_API_KEY`, `VITE_GOOGLE_MAP_ID`, `VITE_GOOGLE_GEOCODE_API_KEY`) are removed from local `.env` files. The map is a **stretch feature**; when it's picked up, it should move to a free, no-card provider (see [CONTEXT.md](../CONTEXT.md#map--geocoding-alternatives-if-a-map-comes-back)) and get a new decision entry.
- **Rationale:** Without keys, nothing can bill, and the work already done on the page is kept for reuse.
- **Consequences / trade-offs:**
  - `/map` is still reachable by URL, but without keys the map and geocoding just fail to load. Remove the route or show a placeholder if that becomes a problem. *Update 2026-11-17:* the route is now behind the `map` feature flag, which ships off, so it shows the "Temporarily unavailable" page instead (FEATURE_FLAGS.md). This decision otherwise stands.
  - **Removing keys from `.env` doesn't revoke them.** They must be deleted in the Google Cloud project that owns them, since they were public in the deployed bundle.
  - Lessons for the rebuild: geocode once and store `latitude`/`longitude` on `Opportunity`, cap usage, and never ship unrestricted paid keys in `VITE_` variables.
  - City autocomplete (`CitySearch`) uses LocationIQ and is unaffected.
- **SRS reference:** _TBD_

### D-UI-002: Clean up lint and make it blocking in CI

- **Date:** 2026-10-22
- **Status:** Accepted
- **Context:** `npm run lint` reported 36 errors and 8 warnings in existing code, so CI ran lint as non-blocking (KEY_DECISIONS.md, CI entry) and new lint problems slipped through. Most errors were unused variables, and some of them were real costs, not just noise:
  - `HomeHero` still ran a `mousemove` listener that set state on **every mouse move** for a sparkle effect whose JSX was commented out, re-rendering the hero constantly.
  - `ProfilePage` kept a mock friends prototype (hardcoded users, a 215-line unused `renderFriends`) and **downloaded every user on each profile visit** for a search box that no longer rendered. The real feature lives in `FriendsPage`.
- **Options considered:**
  1. *Fix the errors, keep warnings as warnings, make lint blocking.* **Chosen.**
  2. *Also fix the 8 `exhaustive-deps` warnings.* Deferred: adding missing dependencies to effects that call functions defined in the component can cause refetch loops. Each one needs a `useCallback` or restructuring, and testing in a browser, and there are no UI tests to catch regressions.
  3. *Silence rules globally* (or `--max-warnings`). Rejected: it hides real problems like the two above.
  4. For `react-refresh/only-export-components` in `contexts/` and `hooks/` (each file exports a Provider and its `use*` hook): *split every hook into its own file* vs *turn the rule off for those folders*. **Chose turning it off for those folders.** Splitting would change ~30 import sites for little gain; the only cost is that editing a context file does a full reload instead of a hot update.
- **Decision:**
  - Removed unused imports, variables, props (`applicant` on `ApplyModal`, `apiLoaded` on `SearchHeader`/`SearchPage`) and dead code (`HomeHero` sparkles and the `arrowAnimation` import, `ProfilePage` mock friends, `Onboarding.handleArrayInput`, `DraggableCard` drag-distance state). Where a state setter is still called but its value is never read, the value is left out of the destructuring (`const [, setX]`) instead of rewriting the logic.
  - `badgeService.checkFirstApplication`'s empty `catch` now logs the error.
  - `ProgressBar.getLevelData` is no longer exported. Its only other user (`ApplyModal`) now gets `leveledUp` from the API (VolunteerAPI D-API-005).
  - `eslint.config.js` turns off `react-refresh/only-export-components` for `src/contexts/**` and `src/hooks/**`.
  - The `ui` CI job's lint step no longer has `continue-on-error`.
- **Rationale:** A blocking lint check stays clean only if it starts clean, and the cleanup also removed a re-render storm and a wasted full-user download.
- **Consequences / trade-offs:**
  - Any lint **error** now fails CI. Warnings still pass.
  - The deleted prototypes are recoverable from git history (before this change) if anyone wants them back.
  - Follow-up: fix the `exhaustive-deps` warnings one at a time, with manual testing, then consider `--max-warnings 0`.
- **SRS reference:** _TBD_

_The next UI decision gets ID `D-UI-003`._

### D-UI-003: Vitest + React Testing Library for UI tests

- **Date:** 2026-11-17
- **Status:** Accepted
- **Context:** The UI had no automated tests; CI only ran lint and build. The feature-gate work (KEY_DECISIONS.md, "Feature gates") needs to prove, per flag, that a switched-off feature's links disappear and its route shows an "unavailable" page. Lint and build can't show that.
- **Options considered:**
  1. *Vitest + React Testing Library + jsdom.* Chosen.
  2. *Jest + React Testing Library* (what VolunteerAPI uses for its tests). Rejected: the UI is ESM with Vite-specific `import.meta.env`, so Jest would need Babel and a second build configuration. Vitest reuses `vite.config.js` and has the same `describe`/`test`/`expect` API.
  3. *Playwright end-to-end tests in a real browser.* Deferred: they need all three services, a database and a Firebase project running in CI. Worth adding later for a few critical flows, not as the first layer.
  4. *Tests next to each component* (`components/NavBar/NavBar.test.jsx`). Rejected for now: `tests/` mirrors VolunteerAPI and VolunteerSearch, and most early tests render the whole app rather than one component.
  5. *Vitest globals* (`describe`/`expect` without imports). Rejected: explicit imports need no ESLint globals configuration.
- **Decision:**
  - Dev dependencies: `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `jsdom`. Configuration is the `test` block in `vite.config.js`.
  - Tests live in `VolunteerUI/tests/`. `setup.js` mocks Firebase and stubs `fetch` for every test; `helpers.jsx` provides `renderApp` and `signInAs`.
  - Scripts `npm test` (`vitest run`) and `npm run test:watch`. The CI `ui` job runs `npm test` between lint and build.
- **Rationale:** One toolchain (Vite) for build and tests, the same test vocabulary as the API's Jest tests, and whole-app rendering exercises routing, the navbar and the context providers together, which is where feature gates act.
- **Consequences:**
  - Firebase and the network are mocked, so these tests can't catch a backend, Firebase or deployment problem. jsdom isn't a real browser: no layout, and CSS is skipped (`css: false`).
  - The default `fetch` stub answers `200 []` to everything. A component that expects an object may log an error in a test until that test supplies real-looking data.
  - The mocked `firebase/auth` only exports what the app uses today (`onAuthStateChanged`, `signOut`, `signInWithEmailAndPassword`, `createUserWithEmailAndPassword`). A new Firebase import needs adding to `tests/setup.js`.
  - CI's `ui` job takes a few seconds longer and now fails on a failing test.
  - No coverage threshold is set. Coverage starts very low (a smoke test); route and feature-gate tests follow in their own PRs.
- **SRS reference:** _TBD_ (verification / maintainability)

### D-UI-004: Feature flags with a FeatureGate component

- **Date:** 2026-11-17
- **Status:** Accepted
- **Context:** Features can be switched off in code across the app (KEY_DECISIONS.md, "Feature gates: code-level flags, one file per service"). In the UI a switched-off feature must hide its links and entry points, and visiting its route directly must show a friendly page, not a crash or a blank screen.
- **Options considered:**
  1. *A `FeatureGate` component used both around route elements (`page`) and around links and buttons.* Chosen.
  2. *Leave gated routes out of the `<Routes>` list.* Rejected: visiting the URL would match nothing and render a blank page under the navbar, which is what we're trying to avoid.
  3. *A redirect to `/` while off.* Rejected: the user can't tell whether the link was wrong or the feature is down.
  4. *`isEnabled` checks written inline at every call site* (`{isEnabled('x') && <NavLink .../>}`). Allowed where a component needs the boolean itself, but for routes and simple entry points the component keeps the call sites short and the "what's shown while off" rule in one place.
  5. *Flags from `VITE_` environment variables.* Rejected for the same reason as on the API (D-API-009): flags belong in reviewed code, not the Render dashboard. They would also be baked in at build time anyway.
- **Decision:** `src/config/featureFlags.js` (copy of the API's list) exports `featureFlags` and `isEnabled`. `components/FeatureGate` renders its children while on; while off it renders `components/FeatureUnavailable` when `page` is set, otherwise `fallback` (default nothing). An unknown flag throws when `import.meta.env.DEV` is true (dev server and Vitest), and logs and counts as on in a production build. `VolunteerAPI/tests/featureFlagsSync.test.js` now also checks this copy.
- **Rationale:** One component owns what users see while a feature is off. Failing loudly in development catches typos; failing open in production means a typo can't hide a feature from real users.
- **Consequences:**
  - Flags are compiled into the bundle. Toggling one needs a UI redeploy (Render rebuilds the static site); users with the old page open keep the old flags until they reload.
  - The UI can disagree with the API for a few minutes during deploys, so UI code must already handle a `503` from a backend without crashing.
  - A gated feature's code is still in the bundle; it just isn't rendered.
  - `FeatureUnavailable` uses the shared CSS variables from `index.css`. CSS isn't loaded in tests (D-UI-003), so its look is checked by hand, not by tests.
- **SRS reference:** _TBD_ (availability / maintainability)

### D-UI-005: Upgrade the Firebase client SDK to 13 to clear audit advisories

- **Date:** 2026-12-17
- **Status:** Accepted
- **Context:** The dependency audit gate (SRS TE-05, NFR-SEC-09; KEY_DECISIONS.md, "Dependency audit in CI") fails on high or critical advisories in production dependencies. The UI had 6 high and 4 critical advisories. `npm audit fix` (no breaking changes) cleared the critical ones. The highs that remained all came from `firebase` 12.0.0, through `@firebase/firestore` and `@grpc/grpc-js`. No 12.x release fixes them; 13.5.1 is the first fixed version.
- **Options considered:**
  1. *Upgrade `firebase` to `^13.5.1`.* Chosen.
  2. *Pin a newer `@grpc/grpc-js` with an npm `overrides` entry and stay on 12.* Rejected: `@firebase/firestore` 4.x requires `~1.9.0`, so forcing 1.14 would run it against a version it was never tested with. The audit would also still flag `@firebase/firestore` itself.
  3. *Leave it and make the UI gate ignore these advisories.* Rejected: it weakens the gate on the first day it exists.
- **Decision:** `firebase` goes to `^13.5.1`, together with the lockfile changes from `npm audit fix`. The owner asked for this to be its own PR, separate from the CI gate.
- **Rationale:** The UI only uses `firebase/app` and `firebase/auth` (`initializeApp`, `getAuth`, `onAuthStateChanged`, `signInWithEmailAndPassword`, `createUserWithEmailAndPassword`, `signOut`), and those didn't change in 13. Firestore, where the vulnerable code is, is never imported, but the audit counts it because it ships inside the `firebase` package.
- **Consequences:**
  - The tests mock `firebase/auth` (D-UI-003), so they don't exercise the new version against real Firebase. After deploying, check sign-up, log-in and log-out by hand.
  - Future Firebase majors may again be the only route to an audit fix, so this kind of upgrade will come up again.
  - After this change, `npm audit --omit=dev --audit-level=high` reports 0 vulnerabilities in the UI.
- **SRS reference:** TE-05, NFR-SEC-09

### D-UI-006: Refresh the opportunity cache on every visit (stale-while-revalidate)

- **Date:** 2026-12-17
- **Status:** Accepted. Changes the undocumented "cache the unfiltered list in `localStorage`" choice listed above.
- **Context:** `OpportunityContext` cached the unfiltered opportunity list in `localStorage` with no expiry and never asked the server again. Anyone who had visited kept seeing the old list forever, including listings that no longer exist, which then fail when they apply. It matters now because task39 (VolunteerAPI D-API-016) replaces every listing on the live site with the demo listings.
- **Options considered:**
  1. *Stale-while-revalidate:* show the cache at once, always fetch a fresh copy and swap it in. Chosen.
  2. *An expiry time* (say 10 minutes). Rejected: data can still be up to that old, and an expired cache shows a spinner while the free-tier API wakes up.
  3. *A version number in the cache key, bumped when data changes.* Rejected: someone has to remember to bump it, and it doesn't help with ordinary edits to a listing.
  4. *Drop the cache.* Rejected: pages would show a spinner on every visit, and Render's free API can take close to a minute to wake.
- **Decision:**
  - The cached list (if any) is shown immediately, and the fetch always runs. The spinner only shows when there's nothing cached.
  - The fresh list replaces it and is written back to the cache. Filtered and forced requests behave as before.
  - Each request gets a number, and only the newest may update the list or clear the spinner, so a slow background refresh can't overwrite a search started after it.
  - A cache that isn't a JSON array is ignored, and storage errors are caught.
  - If the request fails, the cached list stays on screen.
- **Rationale:** It keeps the instant first paint the cache was for, and the data is never more than one page load old.
- **Consequences:**
  - Every page that lists opportunities now makes one `GET /opportunities` request per visit, as it did before the cache existed. That's fine at class-project traffic.
  - The list can change under the user a moment after the page loads, when the fresh copy arrives.
  - The browsers that already have the old cache fix themselves on their next visit, once this is deployed.
  - Tests: `tests/opportunityCache.test.jsx` (6 tests). Against the old code, 3 of them fail: the stale cache, the race, and the corrupt cache.
- **SRS reference:** none directly. It keeps listings current, which hour verification and applying rely on.
