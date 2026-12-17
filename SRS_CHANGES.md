# SRS_CHANGES.md

A running list of every place the build differs from **SRS v3.0** (the requirements baseline, signed off for COSC 4322). It's the input for change requests: each row in "Needs an SRS change" should become a CR in SRS Appendix G (Table 79, the Change Request Log), using the A6 Section 8 procedure.

Ownership: Claude adds rows. The project owner files the CRs, then fills in the CR ID and status.

## How to use this file

- **Add a row in the same PR** that makes the build differ from the SRS. This also applies when the owner asks for something the SRS doesn't say (CLAUDE.md, "SRS changes").
- **Two kinds of difference:**
  - **Needs an SRS change:** the build will keep doing this, so the SRS has to change.
  - **Temporary gap:** the build will catch up with the SRS later, so the SRS stays as it is. Record when the gap closes.
- **Columns:**
  - **SRS reference:** the requirement, section or table, with the SRS wording.
  - **What the build does:** what we did instead.
  - **Decided:** the date, and where the decision is recorded.
  - **Suggested class:** the A6 classes are 1 (clarification), 2 (minor change) and 3 (scope change); add "proof" if Dr. Miles's sign-off is needed. This is only a suggestion. The owner decides.
  - **CR ID:** filled in when filed. The last CR in v3.0 is CR-2026-18. CR-2026-19 and CR-2026-20 are already taken by TE-01 (rows 8 and 9), so the next free ID is **CR-2026-21**.
  - **Status:** To file, Filed, Approved (applied in SRS vX), Rejected (the build reverts), or Closed (for gaps).
- Don't delete rows. When a CR is decided, update its status.

## Needs an SRS change

| # | SRS reference | What the build does | Decided | Suggested class | CR ID | Status |
|---|---|---|---|---|---|---|
| 1 | **FR-9.3** (Should): "show leaderboards only among a volunteer's friends, and shall let a volunteer opt out". Also Section 4 (Gamification description, "leaderboards are friends-only with opt-out") and SCR-11 ("the friend leaderboard"). | Two leaderboard tabs: a **community-wide** tab and a **friends-only** tab. A volunteer can opt out, which removes them from both. The opt-out is still to be built (task31, US-12). | 2026-12-17, owner. KEY_DECISIONS.md, "Build plan follows SRS v3.0". | 2 or 3: adds a community-wide view that FR-9.3 excludes. Also check privacy NFRs and TC-GAM-005. | | To file. Needed before US-12 is built. |
| 2 | **Section 8.3, Table 36** and the "API: Feature Flags" component (**DD-04**): flags are `map`, `confirmationEmail`, `friends`, `badges`, `gamification`, plus planned `reminders` and `hourFilter`. | Five more flags already exist: `savedOpportunities`, `applications`, `leaderboard` (UI only), `publicProfiles` (UI only) and `aiSearch`. Two more are planned on top of the SRS list: `opportunityBrowsing` (task17) and `catalogAdmin` (task18). None of them gates sign-in or hour verification, so NFR-MAINT-01 still holds. | Existing five: before 2026-12-17 (FEATURE_FLAGS.md). The planned two: 2026-12-17, owner ("we'll just do them in addition to the flags the SRS asks for"). | 1 or 2: extends a list. The RTM (VolunteerGo_SRS_v3.0_RTM.xlsx) needs a row per flag too. | | To file |
| 3 | **Section 12.4, Tooling row**: "GitHub Issues and Projects (Kanban, WIP limit 2)" for tracking work. | Work was tracked only in the **VolunteerGo task tracker** Google Doc ("VolunteerGo SWE" Drive folder), with IDs task1, task2, and so on. On 2026-12-17 the owner chose to move tracking to GitHub Issues and a GitHub Project, which matches the SRS. The Google Doc stays as a readable mirror. | 2026-12-16 (Doc); 2026-12-17 (move to Issues). KEY_DECISIONS.md, "Branch names and task IDs". | None needed. An extra mirror doesn't contradict the SRS. | | Closed 2026-12-17: Issues are on, the tasks and backlog are issues (#32 to #72), and the Project board exists. |
| 8 | **Assumption AS-6**: the prototype's scraped listings stay as browse-only legacy rows. | TE-01 drops the 304 scraped listings and 260 organizations, along with all prototype data, in one migration. They're replaced by reference seed data and fictional `example.org` demo listings. **Done early on the live site (2026-12-17, task39):** `npm run seed:demo-legacy` replaced the scraped listings with the 200 demo listings in today's schema, before TE-01. | 2026-12-13, owner; early replacement 2026-12-17, owner. VolunteerAPI D-API-010, D-API-011 and D-API-016; KEY_DECISIONS.md, "Data model". The schema change lands with the TE-01 stack (#18). | Already numbered by TE-01. | CR-2026-19 | To file |
| 9 | **FR-1.1** (sign-in methods). | Keep both sign-in methods, email/password and Google. | 2026-12-13, owner. Noted in CONTEXT.md on the TE-01 branch. It isn't in KEY_DECISIONS.md yet and needs its own small doc PR. | Already numbered by TE-01. | CR-2026-20 | To file |

## Open: fix the build or change the SRS

Rows where the build differed from the SRS and nobody had decided which side should change. The owner picks one: if the SRS changes, move the row to the table above; if the build changes, mark the row Closed.

| # | SRS reference | What the build does | Ways to resolve |
|---|---|---|---|
| 4 | **Section 12.4**: "…before a **squash merge**". | PRs #6 to #29 were merged with merge commits ("Merge pull request #NN"), not squash merges. One result: stacked PRs (#7, #8, #28) merged into their base branch instead of `main`. | **Closed 2026-12-17: fixed the build.** The repo now allows squash merges only (checked through the API). Earlier merges stay as they are. |
| 5 | **NFR-SEC-09** meter and the **Section 12.4 Tooling row**: "Dependabot alerts". | The CI audit gate is in place (KEY_DECISIONS.md, "Dependency audit in CI"), but Dependabot alerts aren't confirmed to be on. They're built into GitHub (no third-party service and no cost), but they're a repo setting, and Claude's session can't read or change it. | **Closed 2026-12-17: fixed the build.** The owner turned on the dependency graph and Dependabot alerts. Claude's session can't read the alerts, so the owner checks them. |

## Temporary gaps (the SRS stays as it is)

| # | SRS reference | Gap today | Closes when | Status |
|---|---|---|---|---|
| 6 | **FR-9.1** (Must): "award points only for confirmed hours". | Points are awarded when a volunteer **applies** to an opportunity (`lib/gamification.js`, D-API-005). There's no hour confirmation yet. | The organization side and hour verification exist (Sprint 3, US-08a to US-09). Then task32 moves points to confirmed hours. Owner's decision 2026-12-17: wait for the organization side so it can be tested. | Open |
| 7 | **FR-9.3** opt-out (the part the SRS keeps). | No leaderboard opt-out yet. | task31 (US-12), after TE-01. | Open |
