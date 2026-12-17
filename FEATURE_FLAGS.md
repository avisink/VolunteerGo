# Feature flags

Any single feature can be switched off in code if it has a bug, while the rest of the app keeps running. Flags change by editing code and redeploying: there's no admin UI, no database table and no flag service. Design and rationale: [KEY_DECISIONS.md, "Feature gates"](./KEY_DECISIONS.md#feature-gates-code-level-flags-one-file-per-service), VolunteerAPI D-API-009, VolunteerUI D-UI-004, VolunteerSearch D-SEARCH-003.

## Where flags live

Each service has its own copy of the same list. VolunteerAPI's is the source of truth.

| Service | File | Helper |
|---|---|---|
| VolunteerAPI | `VolunteerAPI/config/featureFlags.js` | `isEnabled(name)`, `requireFeature(name)` route middleware (503) |
| VolunteerUI | `VolunteerUI/src/config/featureFlags.js` | `isEnabled(name)`, `<FeatureGate flag page>` |
| VolunteerSearch | `VolunteerSearch/feature_flags.py` | `is_enabled(name)`, `require_feature(name)` route dependency (503) |

`VolunteerAPI/tests/featureFlagsSync.test.js` fails in CI if the three copies don't have the same flags and values.

## What "off" means

- **API and search service:** the feature's endpoints answer `503 { "error": "Feature temporarily unavailable", "feature": "<name>" }`.
- **UI:** the feature's nav links and entry points are hidden, and visiting its route shows a "Temporarily unavailable" page with a link home.
- **Features that depend on it** skip that piece and keep working.

## Flags

| Flag | Default | What turning it off does | Depends on / affects |
|---|---|---|---|
| `map` | **off** | `/map` shows "Temporarily unavailable" instead of the map page. No backend endpoints. The nav link was already commented out. | Nothing depends on it. Ships off because the page has no maps API key and has had problems (VolunteerUI D-UI-001). |
| `confirmationEmail` | on | `POST /users/send-confirmation-email` answers 503, and `ApplyModal` skips the email request after applying. | Depends on applying. Applying (points, badges, the applied list) works the same with it off; users just get no email. |
| `friends` | on | All eight `/friends/*` endpoints answer 503. The UI hides the Friends tab on `/profile`, the Friends filter on `/leaderboard`, and the add/accept friend button on public profiles, and stops calling `/friends`. | The leaderboard and public profiles keep working without it (community ranking only, no friend button). The Volunteer Connector badge is only earned by accepting a friend request, so nobody can earn it while friends is off. |
| `badges` | on | Every `/badges` endpoint answers 503 (reads and admin writes). `awardBadges` (`VolunteerAPI/lib/badges.js`) awards nothing, so applying, onboarding and accepting a friend request still succeed and return `badgesEarned: []` (the "badge earned" popup never shows). The UI hides the Badges tab on `/profile` (and stops calling `/badges`) and the badges section on public profiles. | Applying, onboarding and friends keep working without it. Badges earned before it was switched off stay in the database and reappear when it's back on; badges that would have been earned meanwhile are not awarded retroactively. The home page's "Earn badges" marketing line is static copy and stays. |
| `gamification` | on | No endpoints of its own. `pointsForOpportunity` (`VolunteerAPI/lib/gamification.js`) returns 0, so applying still succeeds but awards no points and never levels up (`pointsAwarded: 0`, `leveledUp: false`; the points animation doesn't play). The UI hides the navbar points and progress bar, the profile's Points row and progress bar, and the points/level line on public profiles. | Applying keeps working without it. Points and levels already earned stay in the database and are not changed; points that would have been earned meanwhile are not awarded later. The leaderboard still ranks by those stored points (the `leaderboard` flag controls the page itself), and the friends list still shows each friend's points. Badges don't depend on it, except Impact Leader, which compares points and so can't be newly earned by a user who isn't already on top. |
| `savedOpportunities` | on | `GET /users/:id/saved-opportunities` and `POST .../add` and `.../remove` answer 503. The UI hides the Saved nav link and the bookmark buttons on the search grid and opportunity cards, and `/saved` shows "Temporarily unavailable". | Browsing and applying keep working. The AI recommendations shown on `/saved` go with the page (search on `/search` is unaffected). Bookmarks already saved stay in the database and come back when it's on again; `GET /users/...` still includes them in the profile data. |
| `applications` | on | `PUT /users/:id/opportunities/add` (apply) and `GET /users/:id/opportunities` (applied list) answer 503. The UI hides "I Want to Help" on the search grid and the opportunity page, so the apply form can't be opened. Opportunities already applied to still show "Applied". | Everything triggered by applying stops with it: no points or level-ups (`gamification`), no application badges (`badges`), no confirmation email (`confirmationEmail`). Those flags can stay on; they just have nothing to act on. Badges from onboarding and friend accept are unaffected. On `/saved`, "I Want to Help" only links to the opportunity page, so it stays. |
| `leaderboard` | on | **UI-only.** The Leaderboard nav link and the profile's "Leaderboard Status" (rank) box are hidden, `/leaderboard` shows "Temporarily unavailable", and `LeaderboardProvider` stops fetching the ranking. There's no API gate: the ranking comes from `GET /users`, which friend search also uses (agreed in KEY_DECISIONS.md, "Feature gates"). | Points are still awarded and stored (`gamification`), so the ranking is current when it comes back. The friends leaderboard filter lives on the same page, so it's hidden too. |
| `publicProfiles` | on | **UI-only.** `/public-profile/:userId` shows "Temporarily unavailable". Names and avatars on the leaderboard and in the friends tab still show, but render through `ProfileLink` as plain text instead of links. There's no API gate: the page reads `GET /users/by-uid/:uid`, which is core (every signed-in page loads the user's own profile through it). | The add/accept friend button lives on the public profile, so with this off friend requests can only be accepted from the friends tab on `/profile` (`friends` itself keeps working). Badges, points and level shown on public profiles go with the page. |
| `aiSearch` | on | VolunteerSearch's `POST /search` and `GET /opps` answer 503, and its startup load (fetching every opportunity and, in development, encoding them) is skipped; the service still starts. In the UI, searching on `/search` falls back to VolunteerAPI's keyword search (`GET /opportunities?keyword=`), the button reads "Search" instead of "Smart Search", and `/saved` hides "Suggested For You" and stops asking for recommendations. | Browsing and keyword search keep working (they need `opportunityBrowsing`). Keyword search only matches opportunity names, so results are narrower than AI search. Turning it back on needs the search service restarted (a redeploy does it) so the startup load runs. |

### Flags and SRS v3.0

SRS v3.0 (Section 8.3, DD-04) lists five flags: `map`, `confirmationEmail`, `friends`, `badges` and `gamification`. It also plans two more for later stories: `reminders` (FR-8.2) and `hourFilter` (FR-7.18).

The other five flags here (`savedOpportunities`, `applications`, `leaderboard`, `publicProfiles`, `aiSearch`) were added for the prototype before the build followed the SRS. They stay, because NFR-MAINT-01 allows flagging anything except sign-in and hour verification. The RTM needs a note for them (KEY_DECISIONS.md, "Build plan follows SRS v3.0").

Two more flags beyond the SRS are planned: `opportunityBrowsing` (task17) and `catalogAdmin` (task18). The owner chose to add them on top of the SRS flags (KEY_DECISIONS.md, "Build plan follows SRS v3.0"), so they also need an RTM note. Each one gets a row in the table above when its PR lands.

## Never gated (core)

These keep the app usable at all, so they have no flag:

- Firebase sign-up, login, logout and token verification (`verifyFirebaseToken`).
- User bootstrap: `GET /users/by-uid/:uid` and `POST /users`, called by `ProfileContext` on every signed-in page.
- Onboarding (`POST /users/onboarding`, `/onboarding`): sign-up redirects straight into it.
- `GET /users`, `GET /users/:id`, `DELETE /users/:id`.
- The app shell: router, navbar, home page, and the `/profile` page itself (its tabs are gated individually).

## Switching a feature off

1. In **all three** files above, change the flag to `false` (`False` in Python). Keep each flag on its own line; the sync test reads them as text.
2. Run the tests: `npm test` in `VolunteerAPI` and `VolunteerUI`, `pytest -q` in `VolunteerSearch`.
3. Open a PR, let CI pass, merge to `main`.
4. Render redeploys each service from `main`. The UI is a static build, so the flag takes effect once the UI deploy finishes; people with the site already open get it on their next reload.
5. Check: the feature's endpoints answer 503 and its pages show "Temporarily unavailable".

## Switching it back on

The same steps with `true` (`True`). If the flag was switched off by its own commit, `git revert <that commit>` does it in one step.

## Adding a flag for a new feature

1. Add `name: true,` with a one-line comment to all three files.
2. API: put `requireFeature("name")` on the feature's routes, before the auth middleware. Search service: `dependencies=[Depends(require_feature("name"))]`.
3. UI: wrap the route element in `<FeatureGate flag="name" page>` and each link or button in `<FeatureGate flag="name">`.
4. Code in other features that uses this one: check `isEnabled("name")` and skip that piece.
5. Add tests that switch the flag off and check the 503s and the unavailable page, and add a row to the table above.
