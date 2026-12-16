// Feature flags: the one place a feature is switched off (FEATURE_FLAGS.md, D-API-009).
// Set a flag to false and redeploy to turn that feature off; set it back to true to restore it.
// VolunteerUI and VolunteerSearch keep a copy of this list: change the same flag there too.
const featureFlags = {
  // /map page (LocationPage). Ships off: no maps API key and known problems (D-UI-001).
  map: false,
  // Application confirmation email (POST /users/send-confirmation-email). Off: applying still works, no email.
  confirmationEmail: true,
  // Friends: requests, friend list, /friends/* endpoints. Off: the Friends tab, buttons and leaderboard filter are hidden.
  friends: true,
  // Badges: /badges endpoints and awarding badges. Off: nothing is awarded and badge sections are hidden.
  badges: true,
  // Gamification: points and levels. Off: applying awards no points, and points/level displays are hidden.
  gamification: true,
  // Saved opportunities: bookmarking and the /saved page. Off: save buttons and the Saved link are hidden.
  savedOpportunities: true,
  // Applications: applying to opportunities ("I Want to Help"). Off: apply buttons are hidden and apply answers 503.
  applications: true,
  // Leaderboard page and profile rank (UI-only: GET /users is shared, so it isn't gated). Off: hidden.
  leaderboard: true,
  // Public profiles: /public-profile/:userId (UI-only: GET /users/by-uid is core). Off: page unavailable, names don't link.
  publicProfiles: true,
  // AI search: VolunteerSearch /search and /opps. Off: search falls back to API keyword search; no suggestions.
  aiSearch: true,
};

// Always ask through this helper. An unknown name is a typo: it throws outside
// production so it's caught in development and tests, and in production it logs
// and counts as enabled, so a typo can never switch a feature off.
function isEnabled(flagName) {
  if (!Object.hasOwn(featureFlags, flagName)) {
    const message = `Unknown feature flag "${flagName}". Add it to config/featureFlags.js.`;
    if (process.env.NODE_ENV !== "production") throw new Error(message);
    console.error(message);
    return true;
  }
  return featureFlags[flagName] === true;
}

module.exports = { featureFlags, isEnabled };
