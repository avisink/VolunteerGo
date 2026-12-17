// Seeds the database for the A8 data model (D-API-011).
//
//   npm run seed          reference data only: interest categories and badges.
//                         Safe on any database, production included; run after migrating.
//   npm run seed:demo     reference data plus synthetic demo organizations and listings,
//                         for development, staging, and the class-demo live site (D-API-013).
//
// Both are idempotent: rows are matched on a unique key and left alone if present.
// The seed never creates users: accounts come from Firebase on first sign-in.
// The scraped prototype listings are no longer seeded (dropped on 2026-12-13, CR-2026-19).

const { INTEREST_CATEGORIES, BADGES } = require("./lib/referenceData");

// Fictional organizations on example.org (reserved for documentation, RFC 2606), so demo
// data can never be mistaken for, or email, a real organization.
const DEMO_ORGANIZATIONS = [
  {
    name: "Example Community Pantry",
    contactPerson: "Jordan Example",
    contactEmail: "pantry@example.org",
    contactPhone: "+15125550101",
    website: "https://pantry.example.org",
    status: "VERIFIED",
    supervisors: [{ name: "Riley Example", email: "riley@pantry.example.org" }],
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
    contactPerson: "Morgan Example",
    contactEmail: "reading@example.org",
    contactPhone: "+15125550102",
    website: "https://reading.example.org",
    status: "VERIFIED",
    supervisors: [{ name: "Avery Example", email: "avery@reading.example.org" }],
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
  {
    // Shows the verification queue (FR-2.1): pending, so it has no listings.
    name: "Example Park Cleanup Crew",
    contactPerson: "Taylor Example",
    contactEmail: "parks@example.org",
    contactPhone: "+15125550103",
    website: "https://parks.example.org",
    status: "PENDING",
    supervisors: [],
    opportunities: [],
  },
  // About 200 more synthetic listings from scripts/generateDemoListings.js (D-API-012).
  ...require("./data/demo_organizations.json"),
];

const DEMO_REVIEWER_UID = "seed-demo-reviewer";

async function seedReference(db) {
  for (const name of INTEREST_CATEGORIES) {
    await db.interestCategory.upsert({ where: { name }, update: {}, create: { name } });
  }
  for (const badge of BADGES) {
    await db.badge.upsert({ where: { name: badge.name }, update: {}, create: badge });
  }
  return { interestCategories: INTEREST_CATEGORIES.length, badges: BADGES.length };
}

// "09:00" on a fixed date, as Prisma expects for a TIME column.
const time = (hhmm) => new Date(`1970-01-01T${hhmm}:00.000Z`);

async function seedDemo(db) {
  const categories = await db.interestCategory.findMany();
  const categoryId = new Map(categories.map((c) => [c.name, c.interestCategoryId]));
  let organizations = 0;
  let opportunities = 0;

  for (const org of DEMO_ORGANIZATIONS) {
    const existing = await db.organization.findUnique({ where: { website: org.website } });
    if (existing) continue;

    const decided = org.status !== "PENDING";
    const created = await db.organization.create({
      data: {
        name: org.name,
        contactPerson: org.contactPerson,
        contactEmail: org.contactEmail,
        contactPhone: org.contactPhone,
        website: org.website,
        status: org.status,
        reviewedByUid: decided ? DEMO_REVIEWER_UID : null,
        reviewedAt: decided ? new Date() : null,
        supervisors: { create: org.supervisors },
      },
      include: { supervisors: true },
    });
    organizations += 1;

    for (const opp of org.opportunities) {
      const { interests, shifts = [], ...fields } = opp;
      const missing = interests.filter((name) => !categoryId.has(name));
      if (missing.length) throw new Error(`Unknown interest categories: ${missing.join(", ")}`);
      await db.opportunity.create({
        data: {
          ...fields,
          organizationId: created.organizationId,
          supervisorId: created.supervisors[0].supervisorId,
          interests: {
            create: interests.map((name) => ({ interestCategoryId: categoryId.get(name) })),
          },
          scheduledShifts: {
            create: shifts.map((s) => ({
              shiftDate: new Date(`${s.date}T00:00:00.000Z`),
              startTime: time(s.start),
              endTime: time(s.end),
            })),
          },
        },
      });
      opportunities += 1;
    }
  }
  return { organizations, opportunities };
}

async function main(argv = process.argv.slice(2)) {
  const { PrismaClient } = require("@prisma/client");
  const db = new PrismaClient();
  try {
    console.log("Seeding reference data...");
    console.log(await seedReference(db));
    if (argv.includes("--demo")) {
      console.log("Seeding synthetic demo organizations (fictional; see D-API-013 before running on the live site)...");
      console.log(await seedDemo(db));
    }
    console.log("Seeding complete.");
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error("Seeding failed:", err);
    process.exit(1);
  });
}

module.exports = { seedReference, seedDemo, DEMO_ORGANIZATIONS, main };
