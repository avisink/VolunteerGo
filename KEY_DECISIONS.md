# KEY_DECISIONS.md

Decisions and constraints Claude must check before making changes in this repo. If a task touches an area covered here, follow the decision below — don't silently revisit, "fix", or work around it. If a task seems to require going against one of these, stop and ask the user first.

Add new entries above the template at the bottom, using the same format.

---

## Auth: Firebase is canonical, not Clerk

- **Decision:** Firebase Authentication (`firebase-admin` on the backend, `firebase/auth` on the frontend) is the one auth system in use.
- **Why:** Unknown/not documented — inferred from the fact that `middleware/auth.js`, `firebase/firebaseAdmin.js`, `useAuth.jsx`, and `firebase.js` are all wired into the live request/render path, while `@clerk/*` packages sit unused in both `package.json` files.
- **Constraint for Claude:** Do not build new auth flows on Clerk, and do not remove or replace Firebase auth with Clerk, unless the user explicitly asks for it. Treat `@clerk/*` dependencies as dead weight, not as a signal that a migration is in progress.

---

## CI: GitHub Actions, one job per service

- **Date:** 2026-10-22
- **Status:** Accepted
- **Context:** The repo had no automated checks. Automated tests and CI are the project's top priority, and the repo is a monorepo of three independently built services (Node API, React UI, Python search) with no root build.
- **Options considered:**
  1. *GitHub Actions.* Chosen: built into GitHub, free for public repos and generous for private ones, no extra account, and results show directly on PRs.
  2. *CircleCI / GitLab CI / Jenkins.* Rejected: need a separate account or server, which adds setup and ownership overhead for a fork the user wants to fully own.
  3. *One job running everything in sequence.* Rejected: a failure doesn't point to the service that broke, and nothing runs in parallel.
  4. *Separate workflow files per service with path filters* (only run a service's job when its folder changes). Deferred: faster, but path-filtered required checks are awkward to configure, and the suite is fast enough to run in full.
- **Decision:** One workflow, `.github/workflows/ci.yml`, triggered on every pull request and on pushes to `main`, with three parallel jobs:
  - **`api`** (Node 24): `npm ci --ignore-scripts`, then `npm test`.
  - **`ui`** (Node 24): `npm ci --ignore-scripts`, then `npm run lint` (blocking since 2026-10-22, D-UI-002; it was non-blocking at first), then `npm test` (added 2026-11-17 with the UI test suite, D-UI-003), then `npm run build`.
  - **`search`** (Python 3.13): `pip install -r requirements-test.txt`, then `pytest`.
  - Since 2026-12-17, each job also runs a dependency audit (see "Dependency audit in CI").
  - Read-only token permissions, npm/pip caching, and superseded runs on the same branch are cancelled.
- **Why:**
  - Each job matches how that service is actually checked locally.
  - **No secrets are needed.** API tests mock Prisma and Firebase (D-API-003), and search tests stub the API call and skip the embedding model (D-SEARCH-001). This also means CI works on forks and PRs from contributors.
  - `--ignore-scripts` mirrors the local npm setup (install scripts are blocked there) and avoids running third-party install scripts in CI. Nothing the checks need depends on them.
  - Lint started out non-blocking because the UI had 36 lint errors in existing code across 23 files. Blocking on them would have made every PR red until a separate cleanup happened. That cleanup was VolunteerUI D-UI-002 (2026-10-22), and lint has been blocking since then, as the user approved.
- **Consequences:**
  - CI doesn't exercise a real database, real Firebase, or the search service's embedding (development) mode. Those need integration tests later (a Postgres service container is the likely route).
  - Node 24 and Python 3.13 are pinned in CI. Local versions differ (Node 26 / Python 3.14 on the user's machine), so keep the CI versions in line with whatever the deployment host uses once it's chosen.
  - Making the checks *required* before merging is a GitHub branch-protection setting (repo Settings → Branches), not something in this file.
- **SRS reference:** _TBD_
- **Constraint for Claude:** Keep `ci.yml` free of secrets unless the user approves adding them. Don't make lint warnings blocking or add path filters without asking. When adding tests to a service, make sure its CI job still runs them; update this entry if the job structure changes.

---

## PR review: Claude-rated, advisory

- **Date:** 2026-10-22
- **Status:** **Superseded by "PR review: Copilot code review, Claude skill for local use"** (same day). The CI job was removed; the `/pr-review` skill is kept for local use.
- **Context:** The user wanted every PR scanned and rated on risk and code quality, with suggestions for small improvements. The existing CI only says pass/fail, and this repo has rules a linter can't check, mainly the mandatory documentation rule in CLAUDE.md. The user also wanted the same review available locally before opening a PR.
- **Options considered:**
  1. *Static tools only* (SonarCloud, CodeClimate, CodeQL). Good at metrics and known vulnerability patterns, but they can't judge risk in context, check the decision-log rule, or suggest fixes the way the user asked. They also need another account. Not chosen, but CodeQL could be added alongside later.
  2. *A hosted AI review app* (CodeRabbit, Copilot code review, Claude Code's built-in GitHub review). Easy to set up, but the rubric lives outside the repo and can't be run locally the same way.
  3. *`anthropics/claude-code-action` running a rubric that lives in the repo as a skill* (`.claude/skills/pr-review/SKILL.md`). **Chosen.**
- **Decision:**
  - The rubric lives in `.claude/skills/pr-review/SKILL.md`: scores from 1 to 5 for **Risk, Correctness, Code quality, Tests and Docs**, an overall verdict (ready / merge after fixes / needs work), findings with `file:line` and a concrete failure scenario, and up to ~5 **quick fixes** with small diffs. Run it locally as `/pr-review [PR# | branch]`.
  - A `review` job in `.github/workflows/ci.yml` runs it on non-draft PRs, **only after `api`, `ui` and `search` have all passed** (`needs: [api, ui, search]`; if any fails, the review is skipped). It uses `anthropics/claude-code-action@v1`, model `claude-opus-5-5`, `--max-turns 40`, and **read-only tools** plus `Write` for the report file. A shell step then posts or updates **one sticky comment** per PR, found by its `<!-- volunteergo-pr-review -->` marker.
  - It authenticates with the user's **Claude subscription**: a `CLAUDE_CODE_OAUTH_TOKEN` repository secret created with `claude setup-token`. Without it (including on PRs from forks, which GitHub doesn't give secrets to) every step is skipped with a notice, and the job still passes.
  - **Advisory only:** it must not be added as a required check, and a bad score doesn't fail the job.
- **Why:** The rubric is versioned with the code, so a PR can update the rules it's reviewed by. It's the same review locally and in CI. Gating on the other checks means the review never comments on a PR that's already broken, and it doesn't use subscription limits until the cheap checks are green. The three service jobs stay secret-free and reproducible; only the `review` job reads a secret.
- **Consequences:**
  - **Cost:** the first version used an `ANTHROPIC_API_KEY`, which bills per token. With Opus 5.5 and up to 40 turns that's roughly $0.30–$2 per push (an earlier estimate of "cents" was wrong). The user asked for a free option the same day, so it switched to the subscription token: no per-run bill, but **each run uses the plan's usage limits**, shared with the user's own Claude Code sessions. If that becomes a problem, switch `--model` to `claude-sonnet-5-5`, lower `--max-turns`, or trigger on a `review` label instead of every push. Non-LLM alternatives that were considered: a deterministic rules script (docs/tests/size checks), CodeQL and SonarQube Cloud (both free for public repos). They were rejected as the main reviewer because they can't produce the quick-fix suggestions the user wanted, but they could be added alongside.
  - AI reviews can be wrong. Treat findings as suggestions, and tune the skill when it's consistently off.
  - The key is a repo secret. Workflows triggered by `pull_request` from forks can't read it, which is intended (don't switch to `pull_request_target`, which would run fork code with secrets).
  - Follow-up: the user has to add the secret (run `claude setup-token`, then repo Settings → Secrets and variables → Actions → `CLAUDE_CODE_OAUTH_TOKEN`). A subscription token is tied to the user's personal account; for a team-owned repo an org API key would be more appropriate.
- **SRS reference:** _TBD_ (quality assurance / process)
- **History:** On 2026-10-22 this first shipped as a separate `pr-review.yml` that ran in parallel with CI and used an `ANTHROPIC_API_KEY`. The same day, the user asked for (1) the review to run only after the other checks pass, so it moved into `ci.yml` as a `needs:` job (a `workflow_run` trigger was rejected: it runs with secrets in the base repo's context even for fork PRs, and it doesn't show up as a check on the PR), and (2) a free option, so it moved to the subscription token. The "quick wins" section was also renamed **"quick fixes"**, as originally intended.
- **Constraint for Claude:** Don't make this job blocking or required, don't widen its tool permissions to write or push, and don't change the trigger to `pull_request_target` without asking. Change review criteria in the skill file, not the workflow prompt.

---

## PR review: Copilot code review, Claude skill for local use

- **Date:** 2026-10-22
- **Status:** Accepted. Supersedes "PR review: Claude-rated, advisory".
- **Context:** The Claude CI review (previous entry) would run on the user's Claude subscription token, which shares usage limits with their own Claude.ai and Claude Code use. The user doesn't want automated reviews eating into that. A per-token API key was already ruled out on cost.
- **Options considered:**
  1. *Keep the Claude `review` job* on the subscription token. Rejected: it draws on the same limits the user works with every day.
  2. *Claude job on an API key, triggered only by a `review` label.* Rejected: still billed, and needs remembering to add the label.
  3. *Non-LLM checks only* (a rules script, CodeQL, SonarQube Cloud). Free, but they can't give the quick-fix suggestions the user wants. Still possible as additions.
  4. *GitHub Copilot code review*, automatically requested by a repository ruleset and guided by `.github/copilot-instructions.md`. **Chosen.** It uses the user's GitHub Copilot plan (likely free for students through GitHub Education), not Claude limits.
- **Decision:**
  - The `review` job is removed from `ci.yml`, which goes back to three secret-free jobs.
  - `.github/copilot-instructions.md` is a condensed copy of the `/pr-review` rubric: a 1–5 scorecard (Risk, Correctness, Code quality, Tests, Docs), a verdict, findings, **Quick fixes**, and this repo's rules (documentation rule, Firebase-only auth, server-side points D-API-005, no Google Maps keys D-UI-001, service-specific checks). It's kept under the ~4,000 characters that Copilot code review reads.
  - Copilot review is turned on by the user in GitHub: **Settings → Rules → Rulesets → New branch ruleset** targeting `main`, then enable **"Automatically request Copilot code review"** (optionally "Review new pushes"). It can't be turned on from a file in the repo.
  - `.claude/skills/pr-review/SKILL.md` stays for **local, on-demand** reviews (`/pr-review [PR#]`). It only uses Claude when the user runs it.
- **Why:** It's the closest automated match to what the user wanted, with no Claude usage and no per-run bill.
- **Consequences:**
  - **No "after CI passes" gating.** Copilot reviews when a PR opens (and on new pushes if enabled), whether or not the checks pass. The user asked for gating, but can't have it with this tool.
  - **The format isn't guaranteed.** Copilot treats instructions as guidance and leaves normal review comments, so the scorecard may be partial or missing. Tighten the instructions file if it drifts.
  - **Two copies of the rubric** (the skill and `copilot-instructions.md`) must be kept in sync by hand. The skill is the full version.
  - Copilot code review uses the plan's monthly premium requests. Check the plan's allowance if the repo gets busy.
  - `copilot-instructions.md` is also read by Copilot Chat and the Copilot coding agent in this repo, which is fine since the rules apply there too.
- **SRS reference:** _TBD_ (quality assurance / process)
- **Constraint for Claude:** Don't add AI-review jobs that use Claude tokens or API keys to CI without asking. When the review rubric changes, update **both** the skill and `.github/copilot-instructions.md`.

---

## Hosting: Render free tier + Supabase, all on the user's own accounts

- **Date:** 2026-10-23
- **Status:** Accepted
- **Context:** The original deployment (Render web services, a Render Postgres database, and the `ftlcapstone` Firebase project) belongs to a teammate, and the Render database has expired. The user is moving every external service onto accounts they own, and wants **free** hosting for all three services. Render's free Postgres expires after about 30 days, so it can't hold the database long-term.
- **Options considered:**
  - *Database:* **Supabase free** (chosen: 500 MB Postgres, no expiry, but pauses after ~7 days without activity), Neon free (similar, also fine), Render free Postgres (rejected: expires after ~30 days).
  - *API and search service:* **Render free web services** (chosen: no card needed, deploys from GitHub, the team already knows it; services sleep after 15 minutes idle and take ~1 minute to wake), Railway (rejected: only a one-time trial credit), Koyeb (rejected: one free service, and recent reports say it needs a card), Fly.io (rejected: no free tier for new accounts).
  - *Frontend:* **Render static site** (chosen: free, doesn't sleep, same account and Blueprint as the other two), Vercel / Netlify / Cloudflare Pages (all free and fine; rejected only to keep everything in one place).
  - *Auth:* a **new Firebase project** on the user's account (Spark plan, free). Email/password is the only sign-in method used.
- **Decision:** One `render.yaml` Blueprint at the repo root defines `volunteergo-api` (Node), `volunteergo-search` (Python, `ENV=production`, `requirements-prod.txt`), and `volunteergo-ui` (static, with an SPA rewrite to `index.html`). The database is Supabase (VolunteerAPI D-API-008). Secrets and URLs are `sync: false` and set in the Render dashboard. The step-by-step setup is in CONTEXT.md.
- **Why:** It's $0 with no card, everything (except the database and Firebase) lives in one dashboard, and it auto-deploys from `main`.
- **Consequences:**
  - **Cold starts:** after 15 idle minutes the API and search sleep. The first page load then waits up to about a minute (the search service also wakes the API, since it loads opportunities on startup). **Open the site a couple of minutes before a demo.**
  - Render's free tier has ~750 instance hours a month per workspace, shared by both web services. Because they sleep when idle, a class project shouldn't run out.
  - **Supabase pauses after ~7 days with no activity.** Restore it from the dashboard before demos.
  - `VITE_` variables are baked in at build time. Changing one in Render needs a redeploy of the UI.
  - Migrations run in the API's build command (`prisma migrate deploy`), because Render's pre-deploy command isn't available on the free plan. A failing migration fails the deploy.
  - The API and search service are pinned to Render's **Oregon** region, because the Supabase project is in AWS us-west-2. Each API request makes several sequential queries, so the distance between server and database dominates response time. If the database moves, move the services with it.
  - Free-tier limits change often; these were checked on 2026-10-23.
- **SRS reference:** _TBD_ (deployment / availability)
- **Constraint for Claude:** Don't add paid services, or anything that needs a card on file, without asking. Keep `render.yaml` in sync when env vars, build commands or start commands change. Never commit secret values; they go in the Render dashboard.

---

## Pull requests: small, one change each

- **Date:** 2026-11-16
- **Status:** Accepted
- **Context:** Earlier PRs bundled several unrelated changes (for example server-side badges, auth on every write and the Render config in one PR). Large PRs are slow to review, hide mistakes, and can't be reverted without also reverting the unrelated parts. The feature-gate work (one gate per feature) made this concrete: each gate should be reviewable and revertable on its own.
- **Options considered:**
  - *One PR per task, however big.* Rejected: this is what made earlier reviews hard.
  - *One PR with one commit per change.* Rejected: commits can be reverted one at a time, but the review is still one large diff, and Copilot code review comments on the whole PR.
  - *One small PR per change, each on its own branch, stacked when they depend on each other.* Chosen.
- **Decision:** Every PR does one thing. A multi-part task becomes several PRs on separate branches. Dependent PRs are stacked: the later PR's base is the earlier PR's branch, so its diff shows only its own change.
- **Why:** Small diffs get real reviews, CI failures point at one change, and any single change can be reverted alone.
- **Consequences:**
  - More PRs and branches to keep track of. Stacked PRs must be merged in order, bottom first; after the bottom one merges, GitHub retargets the next one to `main` (if the merged branch is deleted) or it has to be retargeted by hand.
  - With squash merges, a stacked branch may need `main` merged into it after the PR below it lands, to drop the already-merged commits from its diff.
  - Each PR still needs its own tests and docs (CLAUDE.md, "Documentation rule"), so docs can't be saved up for a final PR.
  - There's no hard line limit. "One thing" is the test, not a number.
- **SRS reference:** _TBD_ (process, not a product requirement)
- **Constraint for Claude:** Don't bundle unrelated changes into one PR. Split multi-part work into one branch and one PR per part, and stack them when they depend on each other.

---

## Feature gates: code-level flags, one file per service

- **Date:** 2026-11-16
- **Status:** Accepted
- **Context:** We want to switch off any single user-facing feature when it has a bug, while the rest of the app keeps running. Flags are toggled by editing code and redeploying; an admin UI, a database table and third-party flag services were ruled out by the project owner. A feature usually spans services (API endpoints, UI routes and links, sometimes the search service), and the three services build and deploy separately, each from its own root directory on Render.
- **Options considered:**
  - *One physical flags file at the repo root, imported by all three services.* Rejected: each Render service only builds from its own `rootDir`, and one file can't be imported by both JavaScript and Python.
  - *The UI fetches the flags from the API at page load.* Rejected: truly one file, but every page would wait on the API (up to a minute after a free-tier cold start), and the UI would need a loading state and a fallback for when the API is down.
  - *One flags file per service with the same flag names and values, and a CI test that fails when they drift.* Chosen. `VolunteerAPI/config/featureFlags.js` is the source of truth; the UI and search service keep copies.
- **Decision:**
  - Each service has one flags file and one `isEnabled(flagName)` helper. All code asks through the helper.
  - A flag that is off means: the API's endpoints for that feature answer 503 through shared middleware; the UI hides the feature's links and entry points and shows a "temporarily unavailable" page on its routes; features that depend on it skip that piece and keep working.
  - Flags default to on. The exception is `map`, which ships off (the `/map` page has had problems and has no maps key, VolunteerUI D-UI-001).
  - Authentication, user bootstrap (`GET /users/by-uid`, `POST /users`), onboarding and the app shell are core and are never gated.
  - Per-service details are in each README's decision log (VolunteerAPI D-API-009).
- **Why:** It keeps the kill switch in reviewed, versioned code, needs no new infrastructure, and never makes one service wait on another to know what's switched off.
- **Consequences:**
  - Switching a feature off means editing the same flag in up to three files and redeploying those services. The sync test catches a missed file in CI.
  - Between deploys the services can briefly disagree (for example the UI still shows a link whose API answers 503), so the UI must already cope with a 503.
  - The leaderboard and public profiles have no endpoints of their own (they read `GET /users` and `GET /users/by-uid`, which other features need), so those gates are UI-only.
  - The chat endpoint has no flag: it isn't mounted. Give it one if it's ever wired up.
- **SRS reference:** _TBD_ (availability / maintainability)
- **Constraint for Claude:** Never check a flag any other way than `isEnabled`. Every new feature route gets `requireFeature` (API) or the UI's route gate. Don't gate the core list above. Don't add an admin UI, a flags table, env-var flags or a flag service without asking.

---

## Branch names and task IDs

- **Date:** 2026-12-16
- **Status:** Partly superseded twice. The branch-name format was replaced by "Branch names follow SRS Section 12.4" (2026-12-17). The Google Doc as the only tracker was replaced by "GitHub workflow follows SRS Section 12.4" (2026-12-17). Task IDs stand.
- **Context:** Branches had no shared naming. Claude used `claude/<topic>`, other work used `context-setting` or `sprint0/te01-schema`, and nothing tied a branch or PR to a list of work. The project owner asked for numbered tasks in one running document and for branch names that carry the person and the task.
- **Options considered:**
  - *Keep `claude/<topic>` and topic branches.* Rejected: the name doesn't say whose work it is or which task it belongs to.
  - *Track tasks in GitHub Issues and name branches after issue numbers.* Rejected for now: the owner chose a Google Doc, which the whole team (and the course staff) can read and comment on without GitHub access.
  - *The owner's convention, with IDs from a shared tracker doc.* Chosen.
- **Decision:**
  - The **VolunteerGo task tracker** Google Doc (in the "VolunteerGo SWE" Drive folder) has four tabs. Active tasks and Done list every task with its ID, status, branch and PR. Backlog holds known issues and ideas that aren't tasks yet. Conventions repeats these rules.
  - IDs are `task1`, `task2`, and so on, and are never reused. Feature-flag work that shipped before this decision was given task1 to task12 in merge order.
  - Task branches are named `<firstname>-task<N>-<short-description>`, and other work `<firstname>-<short-description>`. The PR names its task ID.
- **Why:** A branch name alone now says whose work it is and where to read about it. One running list replaces scattered PR descriptions and chat history as the record of what's planned, in review and done.
- **Consequences:**
  - The tracker has to be kept current by hand: add a row when work starts, and move it to Done when its PR merges.
  - The tracker isn't linked from this public repo; it lives in the owner's Drive. Someone without access asks the owner for it.
  - Older branches keep their names. Open PRs on them aren't renamed, so their history and review threads stay put.
  - Branches that were ready but not yet opened as PRs were re-pushed under the new names (task15, task16).
- **SRS reference:** _TBD_ (process, not a product requirement)
- **Constraint for Claude:** Name every new branch by this convention. Use the next free task ID from the tracker, or ask for one. Keep the tracker's Active tasks and Done tabs current as PRs open and merge.

---

## Dependency audit in CI

- **Date:** 2026-12-17
- **Status:** Accepted
- **Context:** SRS v3.0 TE-05 asks for CI quality gates, and NFR-SEC-09 asks for dependency vulnerability scanning (`npm audit` / `pip-audit`). Nothing scanned dependencies. A first `npm audit` of production dependencies found 14 high and 5 critical advisories in VolunteerAPI and 6 high and 4 critical in VolunteerUI. `pip-audit` found none in VolunteerSearch.
- **Options considered:**
  1. *An audit step in each existing CI job, failing on high or critical advisories in production dependencies.* Chosen.
  2. *Fail on any advisory (moderate and low too).* Rejected: moderates in transitive dependencies are common and often have no fix, so CI would be red for reasons a PR author can't act on.
  3. *Audit dev dependencies too.* Rejected for the gate: Jest, Vite and ESLint don't ship to users. Run `npm audit` without `--omit=dev` locally to see them (none are high today).
  4. *Dependabot or a separate scheduled workflow only.* Not chosen as the gate: TE-05 wants a check on every PR. Dependabot alerts can be turned on as well (repo Settings, no code), which is the owner's call.
  5. *A new CI job.* Rejected: required checks are matched by job name, and a new job would need a branch-rule change. An extra step inside the existing jobs reports through the existing checks.
- **Decision:**
  - `api` and `ui` run `npm audit --omit=dev --audit-level=high` right after `npm ci`, so a vulnerable dependency fails the job before the tests run.
  - `search` installs `pip-audit` and runs `pip-audit -r requirements-prod.txt`, the file Render installs from.
  - To get both npm gates green:
    - `npm audit fix` (no breaking changes) in both services. This cleared every critical advisory. The UI part shipped with D-UI-005.
    - VolunteerAPI: removed the `firebase` client SDK and `@clerk/express`. Neither is imported anywhere in the API (it uses `firebase-admin`). The client SDK carried the remaining high advisories (`@firebase/firestore` through `@grpc/grpc-js`).
    - VolunteerUI: `firebase` 12.0.0 to **13.5.1** (a major version), in its own PR at the owner's request. See VolunteerUI D-UI-005.
  - VolunteerUI's `@clerk/clerk-react` stays. It has no advisory, and removing it is tied to the `main.jsx` Clerk key check, which needs the owner's OK (see "Auth: Firebase is canonical, not Clerk").
- **Why:** The checks run on every PR at no cost, need no secrets, and block what NFR-SEC-09 is about: known high-severity holes in code that ships.
- **Consequences:**
  - A PR can turn red because a new advisory was published, even if the PR didn't touch dependencies. The fix is a separate small PR (`npm audit fix`, or a bump), not skipping the step.
  - `requirements-prod.txt` isn't pinned, so `pip-audit` checks the latest versions pip resolves today, not exactly what the last deploy installed.
  - Sign-in with Firebase 13 isn't covered by automated tests, because they mock `firebase/auth`. Check sign-up, log-in and log-out by hand on the deployed UI after merging.
  - Moderate advisories are still listed by `npm audit` (for example `uuid` under `firebase-admin`), but they don't fail the build.
- **SRS reference:** TE-05, NFR-SEC-09
- **Constraint for Claude:** Don't remove the audit steps, lower them to `--audit-level=critical`, or add `|| true` to get a PR green. Fix the dependency or ask the user. Don't use `npm audit fix --force` without listing the major bumps for the user first.

---

## Build plan follows SRS v3.0: Sprint 0 on two tracks

- **Date:** 2026-12-17
- **Status:** Accepted
- **Context:** The project owner asked for the build to follow the SRS v3.0 documents in the "VolunteerGo SWE" Drive folder. Comparing the repo with the SRS on 2026-12-17 found the following:
  - The feature-flag work matches DD-04 and NFR-MAINT-01. It has five more flags than Section 8.3 lists, and two more are planned (`opportunityBrowsing`, `catalogAdmin`, tasks 17 and 18) that the SRS doesn't call for.
  - Of Sprint 0's enablers (Section 12.6, December 14, 2026 to January 15, 2027), only TE-01 had started. TE-02 to TE-05 hadn't.
  - Points are awarded on apply. FR-9.1 (Must) says points come only from confirmed hours.
  - The leaderboard has community and friends tabs. FR-9.3 (Should) says friends-only, with an opt-out.
- **Options considered:**
  - *A: Sprint 0 strictly in order:* finish TE-01, then TE-02 to TE-05, then Sprint 1.
  - *B: Feature-first:* finish TE-01, keep only light gates, and go straight to the organization stories. It would need a change request against the Section 12.2 order and the Definition of Done.
  - *C: Two tracks:* TE-01 parts 2 to 4 continue in their own session, while the Sprint 0 work that doesn't depend on the schema is built on `main`. Chosen by the owner.
- **Decision:**
  - **Track 1 (TE-01, its own session):** parts 2 to 4 move the API, UI and search service to the A8 model and carry the feature flags across.
  - **Track 2 (`main`):**
    - TE-05 CI gates: dependency audit, coverage and complexity minimums, axe accessibility. The flag sync test already runs.
    - task19, the feature-flag wrap-up: on and off tests per flag (TC-FLAG-002), and the core suite with each flag off.
    - The schema-independent parts of TE-03: request validation and rate limits.
    - Route-level ownership checks wait for TE-01's new routes.
  - **Flags:**
    - task17 (`opportunityBrowsing`) and task18 (`catalogAdmin`) stay planned. The owner decided (2026-12-17) to build them in addition to the flags the SRS asks for, not instead of them.
    - The five flags beyond the SRS list stay, and the two above join them. All seven get an RTM note.
    - `reminders` and `hourFilter` are added when their stories (US-10, US-12) are built.
  - **Points (FR-9.1) wait for the organization side.** Points stay on apply until organizations can verify hours (Sprint 3, US-08a to US-09); then they move to confirmed hours. Until then the prototype doesn't meet FR-9.1. That's accepted because there's nothing to confirm hours against yet.
  - **Leaderboard (FR-9.3) keeps both tabs and adds an opt-out.** Community-wide and friends-only tabs both stay. A volunteer can opt out, which removes them from both. This differs from FR-9.3's "only among a volunteer's friends", so it needs a change request (Appendix G) before US-12 is built.
- **Why:** Plan C follows the SRS order (enablers before stories), so it needs no change request. It uses the time while TE-01 is in progress, and it delivers the CI expansion the owner wanted as TE-05.
- **Consequences:**
  - Two sessions work at the same time. Changes to `app.js`, `ci.yml` and the flag files on `main` must be merged into the TE-01 branch, so keep Track 2 PRs small and merge `main` into `sprint0/te01-schema` after each one.
  - Two SRS gaps stay open on purpose until their stories land: points come from applying (FR-9.1), and the leaderboard has no opt-out.
  - The owner files the FR-9.3 change request in the SRS. This repo records only the decision.
- **SRS reference:** Sections 8.3, 12.2 and 12.6; DD-04; NFR-MAINT-01; FR-9.1; FR-9.3.
- **Constraint for Claude:**
  - Build Sprint 0 Track 2 work on `main` as small PRs.
  - `opportunityBrowsing` and `catalogAdmin` are extras on top of the SRS flags. Build them as their own small PRs, and never let them replace or delay an SRS flag.
  - Don't move points to confirmed hours before the organization side exists.
  - Keep both leaderboard tabs.

---

## Branch names follow SRS Section 12.4

- **Date:** 2026-12-17
- **Status:** Accepted. Supersedes the branch-name format in "Branch names and task IDs" (the tracker and task IDs stay).
- **Context:** On 2026-12-16 the project owner set a branch format of `<firstname>-task<N>-<short-description>`. SRS v3.0 Section 12.4, the baseline for COSC 4322, already names branches by story (`feat/US-08a-log-shifts`, `fix/123-rounding`). Two conventions disagreed, and the course grades the build against the SRS. On 2026-12-17 the owner chose to follow the SRS.
- **Options considered:**
  - *Keep `<firstname>-task<N>-...` and change the SRS with a change request.* Rejected: the SRS is the approved baseline, and its format already links branches to backlog items.
  - *Follow SRS Section 12.4.* Chosen.
  - *Combine both (`feat/US-08a-task31-...`).* Rejected: long names for little gain; the PR title carries the task ID instead.
- **Decision:**
  - Branches are named `<type>/<SRS-ID>-<short-description>`, e.g. `feat/TE-05-dependency-audit`. Types are `feat`, `fix`, `test`, `docs` and `chore`.
  - Work with no SRS backlog ID uses `<type>/<short-description>`, or `fix/<issue-number>-<short-description>` for a bug that has a GitHub issue.
  - Task IDs from the tracker stay. Each PR title names its task ID, and its SRS ID when it has one.
- **Why:** A branch name now points straight at the SRS backlog item and its acceptance tests (Section 12.2, Appendix D). The tracker still gives every piece of work, including work outside the SRS, a stable ID.
- **Consequences:**
  - Branches made before this keep their names (`claude/...`, `ayo-task14-...` to `ayo-task20-...`, `sprint0/te01-schema`).
  - Branch names no longer say whose work it is. With one developer that costs nothing; if the team grows, the PR author shows it.
- **SRS reference:** Section 12.4 (Development Environment and Repository Structure).
- **Constraint for Claude:** Name new branches by this rule. Put the task ID, and the SRS ID if there is one, in every PR title.

---

## SRS change log

- **Date:** 2026-12-17
- **Status:** Accepted
- **Context:** The build now follows SRS v3.0 ("Build plan follows SRS v3.0"), but the owner has made calls that differ from it: both leaderboard tabs, extra feature flags, and a Google Doc tracker instead of GitHub Issues. They asked for every such difference to be tracked so the SRS can be edited by change request (SRS Appendix G, A6 Section 8 procedure). Until now, differences were only mentioned inside decision entries.
- **Options considered:**
  - *Keep noting differences only inside each decision entry.* Rejected: nothing lists them all in one place, so filing CRs means hunting through KEY_DECISIONS.md and three README decision logs.
  - *Track them in the task tracker Google Doc.* Rejected: the PR that causes a difference can't update the Drive doc, so the two would drift apart. The tracker isn't public either, so reviewers wouldn't see it.
  - *GitHub Issues labeled `srs-change`.* Not chosen: the SRS asks for Issues, but the owner tracks work in the Google Doc. An issue also isn't updated in the same commit as the code.
  - *One file in the repo, `SRS_CHANGES.md`, updated in the same PR as the change.* Chosen.
- **Decision:** `SRS_CHANGES.md` at the repo root has three tables: changes that need an SRS edit (each becomes a CR), open differences where the owner picks between fixing the build and changing the SRS, and temporary gaps the build will close. Each row quotes the SRS reference and suggests a CR class. The owner fills in the CR ID (CR-2026-19 and CR-2026-20 are taken by TE-01, so the next free one is CR-2026-21) and the status. CLAUDE.md makes adding a row part of finishing any PR that causes a difference.
- **Why:** It sits next to the code, gets reviewed with the PR that causes the difference, and lines up with the Appendix G columns, so filing a CR is mostly copying a row.
- **Consequences:**
  - The file starts with nine rows: FR-9.3 tabs, the extra flags, Google Doc tracking, squash merges, Dependabot, FR-9.1 points, the FR-9.3 opt-out, and TE-01's CR-2026-19 (AS-6) and CR-2026-20 (FR-1.1).
  - It only knows what's recorded. A difference added without a row is missed, which is why the rule is in CLAUDE.md and the PR review rubric should check it.
  - The SRS itself is still edited by the owner, outside this repo.
- **SRS reference:** Appendix G (Change Request Log), Section 12.7 (change control).
- **Constraint for Claude:** Add a row to `SRS_CHANGES.md` in any PR that makes the build differ from the SRS, including when the owner asks for it. Never delete rows; update their status. Don't edit the SRS documents in Drive.

---

## GitHub workflow follows SRS Section 12.4: Issues and Projects, squash merges, Dependabot alerts

- **Date:** 2026-12-17
- **Status:** Accepted. The owner applied the repo settings on 2026-12-17 (squash-only and Issues checked through the API; Dependabot alerts and the Project board set up by the owner).
- **Context:** `SRS_CHANGES.md` lists three places where how we work on GitHub differs from SRS v3.0 Section 12.4 and NFR-SEC-09:
  - The SRS tracks work in GitHub Issues and Projects (Kanban, WIP limit 2); we tracked it only in a Google Doc.
  - The SRS requires squash merges; PRs #6 to #29 used merge commits.
  - The NFR-SEC-09 meter includes Dependabot alerts; they aren't confirmed on.

  The owner chose to change how we work rather than edit the SRS, and to keep the Google Doc as well.
- **Options considered:**
  - *Edit the SRS to match the old workflow.* Rejected by the owner.
  - *Issues only, with no Project board.* Rejected: the SRS asks for a Kanban board with a WIP limit, which only the board shows.
  - *Drop the Google Doc.* Rejected for now: the owner likes having it. It becomes a mirror.
  - *Keep allowing merge commits as well as squash.* Rejected: the SRS says squash, and merge commits made stacked PRs land in their base branch (#7, #8, #28).
- **Decision:**
  - **Tracking:**
    - Every task is a GitHub issue titled `task<N>: …` and labeled `task`. Backlog items are labeled `backlog`.
    - Issues sit on a GitHub Project board with a WIP limit of 2.
    - PR bodies say `Closes #<issue>`.
    - Tasks task1 to task33 and the backlog are copied from the Doc: done tasks as closed issues, the rest as open ones.
  - **Merging:**
    - Squash merges only, with the PR title as the commit title and the PR body as the message.
  - **Dependabot alerts:**
    - Turned on. They're built into GitHub: there's nothing third-party to integrate and no cost for a public repo.
    - They complement the CI audit gate ("Dependency audit in CI"): CI blocks a PR that adds a vulnerable dependency, and Dependabot raises an alert when a new advisory hits a dependency already on `main`, between PRs.
    - Dependabot security-update PRs (auto-fix PRs) are optional and not turned on here.
- **Why:** It closes three SRS differences by fixing the workflow rather than editing the baseline, and puts everything in one place on GitHub that reviewers and course staff can see.
- **Consequences:**
  - **Claude's session can't change repo settings**, because the proxy refuses settings writes and Dependabot reads. The owner applied them in GitHub (kept here so they can be repeated):
    - Settings, General, Features: tick **Issues**.
    - Settings, General, Pull Requests: allow only **squash merging**, with the default message set to "Pull request title and description".
    - Settings, Advanced Security (or Code security): **Dependency graph** and **Dependabot alerts** on.
    - Optional, recommended: Settings, General, Pull Requests, **Automatically delete head branches**. When a base PR merges and its branch is deleted, GitHub moves stacked PRs onto `main` by itself.
    - Projects tab, **New project** (Board), linked to the repo: add a "WIP limit 2" note, and use the built-in "Auto-add to project" workflow with the filter `is:issue` (the repository is picked in the workflow's dropdown; a `repo:` filter is rejected as invalid). Auto-add only catches new and updated issues, so the copied ones were added by hand. Projects are GraphQL-only, so Claude can't create the board.
  - Claude created the copied issues, #32 to #72 (41 in total: 20 closed and 21 open, task34 included). From then on it opens an issue for each new task (task35 is #73), and it keeps the Google Doc mirror updated.
  - Squash merging rewrites nothing that's already merged. With squash, a stacked branch needs `main` merged in after its base merges (see CLAUDE.md, "Merging").
  - Two trackers can drift. The issue and board are the source of truth. The Doc follows them.
  - Dependabot alerts are visible only to people with access to the repo's Security tab, so they don't make advisories public.
- **SRS reference:** Section 12.4 (Tooling row; version control and merging), NFR-SEC-09, TC-SEC-009. `SRS_CHANGES.md` rows 3, 4 and 5.
- **Constraint for Claude:**
  - Open an issue for every new task, and reference it from its PR.
  - Never merge or advise a non-squash merge.
  - Don't turn Dependabot alerts or other repo settings into an excuse to skip the CI audit gate. Both stay.

---

## Scheduled jobs run on GitHub Actions

- **Date:** 2026-12-17
- **Status:** Accepted
- **Context:** TE-04 (Sprint 0) needs four scheduled jobs: a Supabase keep-alive, a daily encrypted `pg_dump` (DM-08), retention clean-up (NFR-PRIV-05) and link reminders/expiry (Q5, FR-8.2). The SRS leaves the tool open ("Scheduler chosen in Sprint 0", Table 35). The keep-alive became urgent on 2026-12-17, when the free Supabase project paused and the Render API deploy failed (CONTEXT.md).
- **Options considered:**
  - *GitHub Actions scheduled workflow.* Chosen: free, already used for CI, runs outside Supabase (so it counts as activity), and can run `pg_dump` for the backup job.
  - *Render Cron Job.* Rejected: not on the free plan, so it would cost money every month, not just in the pilot month (DD-06 budget).
  - *Supabase `pg_cron`.* Rejected as the scheduler: it runs inside the database, so it may not keep the project from pausing, and it can't run `pg_dump`. Still a candidate for the retention and expiry SQL later.
  - *An outside pinger (cron-job.org, UptimeRobot) calling an API endpoint.* Rejected: another third-party service, a public endpoint that touches the database, and it can't run a backup.
- **Decision:**
  - Scheduled jobs live in `.github/workflows/scheduled-jobs.yml`, one job per scheduled task, each with a "Run workflow" button (`workflow_dispatch`).
  - The job code lives in the service it belongs to (`VolunteerAPI/jobs/`), with its own tests in that service's CI job.
  - The first job is the keep-alive (VolunteerAPI D-API-014), on Mondays and Thursdays.
  - The workflow reads one repository secret, `SUPABASE_DB_URL`. This is the one exception to "CI uses no secrets": `ci.yml` still has none, and `scheduled-jobs.yml` never runs on pull requests, so code in a PR can't reach the secret.
- **Why:** It costs nothing, needs no new account, and covers every TE-04 job, including the backup that the in-database and pinger options can't do.
- **Consequences:**
  - **The owner adds the secret** (Settings, Secrets and variables, Actions, `SUPABASE_DB_URL` = the transaction pooler string, the same as Render's `DATABASE_URL`). Claude's session can't. Until then, the run fails with "DATABASE_URL is not set". Update the secret whenever the database password changes.
  - Runs twice a week rather than "weekly" (DD-06, R-16). That still meets the SRS, which sets no upper limit, and leaves room for a late or skipped run before the 7-day pause, so `SRS_CHANGES.md` needs no row. Choosing GitHub Actions fills in a choice the SRS left open, so that needs no row either.
  - GitHub turns off scheduled workflows in a public repo after 60 days with no commits. That's unlikely while the project is active, but over a long break it would stop the keep-alive. Re-enable it on the Actions tab.
  - Scheduled runs can start late at busy times, and GitHub emails failures to whoever last changed the schedule.
  - The repo is public, so anyone can download workflow artifacts. The backup job must encrypt the dump before uploading it (DM-08 asks for encryption anyway).
  - Follow-ups: retention after TE-01, link reminders and expiry with US-08b. The uptime monitor (R-16) is a separate choice.
  - **Update 2026-12-17 (task38):** the daily encrypted backup (VolunteerAPI D-API-015) runs from the same workflow, on its own cron line. It adds two secrets, `SUPABASE_DIRECT_URL` and `BACKUP_PASSPHRASE`, and encrypts every dump before upload, as the public-repo bullet above requires.
- **SRS reference:** TE-04; Table 35 (Scheduled Jobs component); DD-06; R-16; DM-08; NFR-REL-01.
- **Constraint for Claude:** Put scheduled jobs in `scheduled-jobs.yml`, never in `ci.yml`, and never trigger that workflow on `pull_request`. Never print a connection string in a job's logs.

---

<!--
Template for new entries (repo-wide decisions; per-service decisions go in that service's README Decision log, see CLAUDE.md):

## <short title>

- **Date:** YYYY-MM-DD
- **Status:** Accepted | Superseded by <title/ID>
- **Context:** the problem or situation that forced a decision
- **Options considered:** each alternative, with why it was or wasn't chosen
- **Decision:** what was decided
- **Why:** the reasoning (say "unknown/not documented" if it isn't known)
- **Consequences:** trade-offs, what this rules out, follow-up work
- **SRS reference:** related requirement(s), if any
- **Constraint for Claude:** what this means for future changes: what to do, and what not to do without asking first
-->
