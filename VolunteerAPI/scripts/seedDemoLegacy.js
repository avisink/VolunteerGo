// Load the 200 synthetic demo listings into TODAY's (prototype) schema,
// replacing the scraped listings. Interim, until TE-01 lands (D-API-016).
//
//   npm run seed:demo-legacy -- --yes
//
// What it does, in one transaction:
//   - deletes every Opportunity and Organization row (the scraped listings).
//     Users' applied/saved links to those listings go with them; points,
//     levels, badges, friends and users are untouched.
//   - creates the 40 demo organizations that have listings and their 200
//     listings. They're fictional (example.org), the same set TE-01's
//     `npm run seed:demo` loads into the new schema (D-API-012/013 on the
//     TE-01 branch), so the live site doesn't change when TE-01 lands.
//
// Without --yes it only prints what it would do. Take a backup first
// (Actions → Scheduled jobs → Run workflow → backup).
//
// Delete this script when TE-01's seed:demo replaces it.

const DEMO_FILE_ORGANIZATIONS = require("../data/demo_organizations.json");

// The three hand-written demo organizations from TE-01's seed.js, copied so
// this script loads exactly the same 200 listings. The pending one has no
// listings, so it isn't loaded here (today's schema has no verification status).
const HANDWRITTEN_ORGANIZATIONS = [
  {
    name: "Example Community Pantry",
    opportunities: [
      {
        title: "Sort and pack food donations",
        description: "Sort donated food, check dates and pack boxes for families.",
        location: "East Austin, TX 78702",
        timeCommitment: "3 hours per shift",
        orientationLength: "30 minutes",
        volunteersNeeded: 6,
        interests: ["Poverty & Hunger", "Community Building"],
        shifts: [
          { date: "2027-02-06", start: "09:00", end: "12:00" },
          { date: "2027-02-13", start: "09:00", end: "12:00" },
        ],
      },
      {
        title: "Weekend grocery delivery helper",
        description: "Ride along to deliver groceries to older neighbors. Drivers are staff.",
        location: "Austin, TX 78721",
        isOngoing: true,
        timeCommitment: "2 hours per week",
        orientationLength: "1 hour",
        requiresBackgroundCheck: true,
        requiresOrientation: true,
        interests: ["Elderly Care", "Poverty & Hunger"],
      },
    ],
  },
  {
    name: "Example Youth Reading Club",
    opportunities: [
      {
        title: "After-school reading buddy",
        description: "Read with elementary students and help with homework.",
        location: "Austin, TX 78702",
        isOngoing: true,
        timeCommitment: "1.5 hours per week",
        orientationLength: "45 minutes",
        requiresBackgroundCheck: true,
        requiresTraining: true,
        roles: ["Reading buddy", "Homework helper"],
        interests: ["Education & Learning", "Youth Development"],
      },
    ],
  },
];

const DEMO_ORGANIZATIONS = [...HANDWRITTEN_ORGANIZATIONS, ...DEMO_FILE_ORGANIZATIONS];

// "East Austin, TX 78702" -> "East Austin, TX"; "Remote (virtual)" stays as is.
function cityOf(location) {
  const match = /^(.*?,\s*[A-Z]{2})\b/.exec(location || "");
  return match ? match[1] : location || "Unknown Location";
}

function mostCommon(values) {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// Today's schema has a `requirements` string list; the TE-01 data has flags.
function requirementsOf(opp) {
  const out = [];
  if (opp.timeCommitment) out.push(opp.timeCommitment);
  if (opp.requiresBackgroundCheck) out.push("Background check required");
  if (opp.requiresOrientation) {
    out.push(opp.orientationLength && opp.orientationLength !== "None"
      ? `Orientation required (${opp.orientationLength})`
      : "Orientation required");
  }
  if (opp.requiresTraining) out.push("Training required");
  return out;
}

// The first shift's date, at noon UTC so it shows as the same day in every US
// time zone. Ongoing listings have no date ("Flexible schedule" in the UI).
function dateOf(opp) {
  const first = [...(opp.shifts || [])].sort((a, b) => a.date.localeCompare(b.date))[0];
  return first ? new Date(`${first.date}T12:00:00Z`) : null;
}

// One demo organization -> the `data` for prisma.organization.create, with its
// listings nested. Returns null for an organization with no listings.
function toLegacyOrganization(org) {
  if (!org.opportunities || org.opportunities.length === 0) return null;
  return {
    name: org.name,
    location: cityOf(mostCommon(org.opportunities.map((o) => cityOf(o.location)))),
    tags: [...new Set(org.opportunities.flatMap((o) => o.interests || []))],
    opportunities: {
      create: org.opportunities.map((opp) => ({
        name: opp.title,
        description: opp.description,
        location: opp.location,
        date: dateOf(opp),
        tags: opp.interests || [],
        skills: opp.roles || [],
        requirements: requirementsOf(opp),
        volunteersNeeded: opp.volunteersNeeded ?? null,
        status: "active",
        points: 0, // 0 means the server's default award (lib/gamification.js)
      })),
    },
  };
}

function legacyRows(organizations = DEMO_ORGANIZATIONS) {
  return organizations.map(toLegacyOrganization).filter(Boolean);
}

async function replaceWithDemo(db, rows = legacyRows()) {
  return db.$transaction(
    async (tx) => {
      const removedOpportunities = (await tx.opportunity.deleteMany()).count;
      const removedOrganizations = (await tx.organization.deleteMany()).count;
      for (const data of rows) await tx.organization.create({ data });
      return {
        removedOpportunities,
        removedOrganizations,
        organizations: rows.length,
        opportunities: rows.reduce((n, r) => n + r.opportunities.create.length, 0),
      };
    },
    { timeout: 120000, maxWait: 20000 }, // ~40 inserts over a remote pooler
  );
}

async function main(argv = process.argv.slice(2), log = console.log) {
  const rows = legacyRows();
  const opportunities = rows.reduce((n, r) => n + r.opportunities.create.length, 0);
  if (!argv.includes("--yes")) {
    log(`Dry run: would delete every Opportunity and Organization row, then create ${rows.length} demo organizations and ${opportunities} listings.`);
    log("Users' applied/saved links to the deleted listings are removed too. Take a backup first, then run with --yes.");
    return null;
  }
  require("dotenv").config();
  const db = require("../db/db");
  try {
    const result = await replaceWithDemo(db, rows);
    log(`Done: removed ${result.removedOpportunities} listings and ${result.removedOrganizations} organizations; created ${result.organizations} organizations and ${result.opportunities} listings.`);
    return result;
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("seed:demo-legacy failed; nothing was changed (one transaction).", err.message);
    process.exitCode = 1;
  });
}

module.exports = { DEMO_ORGANIZATIONS, legacyRows, toLegacyOrganization, replaceWithDemo, main, cityOf };
