// Interim demo-listing loader for today's schema (scripts/seedDemoLegacy.js,
// D-API-016). The mapping is pure, and the database is a fake transaction
// client, so no database is needed.
jest.mock("../db/db", () => ({ $transaction: jest.fn(), $disconnect: jest.fn() }));
const db = require("../db/db");
const {
  DEMO_ORGANIZATIONS,
  legacyRows,
  toLegacyOrganization,
  replaceWithDemo,
  main,
  cityOf,
} = require("../scripts/seedDemoLegacy");

const allListings = () => legacyRows().flatMap((o) => o.opportunities.create);

describe("demo data mapped to today's schema", () => {
  test("loads the same 200 listings as TE-01's seed:demo, under 40 organizations", () => {
    expect(allListings()).toHaveLength(200);
    expect(legacyRows()).toHaveLength(40);
  });

  test("skips an organization with no listings (the pending one)", () => {
    expect(toLegacyOrganization({ name: "Pending", opportunities: [] })).toBeNull();
    expect(DEMO_ORGANIZATIONS.some((o) => o.name === "Example Park Cleanup Crew")).toBe(false);
  });

  test("every organization is fictional and has a unique name", () => {
    const names = legacyRows().map((o) => o.name);
    expect(new Set(names).size).toBe(names.length);
    for (const org of DEMO_ORGANIZATIONS) {
      for (const field of ["contactEmail", "website"]) {
        if (org[field]) expect(org[field]).toMatch(/example\.org$/);
      }
    }
  });

  test("every listing has the fields the UI and search read", () => {
    for (const opp of allListings()) {
      expect(opp.name).toBeTruthy();
      expect(opp.description).toBeTruthy();
      expect(opp.location).toBeTruthy();
      expect(opp.tags.length).toBeGreaterThan(0);
      expect(opp.status).toBe("active");
    }
  });

  test("maps flags, roles and the first shift", () => {
    const org = toLegacyOrganization({
      name: "Example Test Org",
      opportunities: [
        {
          title: "Shelter dog walker",
          description: "Walk dogs.",
          location: "Houston, TX 77002",
          timeCommitment: "2 hours per shift",
          orientationLength: "30 minutes",
          volunteersNeeded: 4,
          roles: ["Dog walker"],
          requiresBackgroundCheck: true,
          requiresOrientation: true,
          requiresTraining: true,
          interests: ["Animal Welfare"],
          shifts: [
            { date: "2027-03-02", start: "10:00", end: "12:00" },
            { date: "2027-02-01", start: "10:00", end: "12:00" },
          ],
        },
      ],
    });
    expect(org.location).toBe("Houston, TX");
    expect(org.tags).toEqual(["Animal Welfare"]);
    expect(org.opportunities.create[0]).toEqual({
      name: "Shelter dog walker",
      description: "Walk dogs.",
      location: "Houston, TX 77002",
      date: new Date("2027-02-01T12:00:00Z"), // earliest shift, noon UTC
      tags: ["Animal Welfare"],
      skills: ["Dog walker"],
      requirements: [
        "2 hours per shift",
        "Background check required",
        "Orientation required (30 minutes)",
        "Training required",
      ],
      volunteersNeeded: 4,
      status: "active",
      points: 0,
    });
  });

  test("an ongoing listing has no date", () => {
    const org = toLegacyOrganization({
      name: "Example Ongoing",
      opportunities: [{ title: "T", description: "D", location: "Remote (virtual)", isOngoing: true, interests: ["Arts & Culture"] }],
    });
    expect(org.opportunities.create[0].date).toBeNull();
    expect(org.location).toBe("Remote (virtual)");
  });

  test("cityOf drops the ZIP code", () => {
    expect(cityOf("East Austin, TX 78702")).toBe("East Austin, TX");
    expect(cityOf("Remote (virtual)")).toBe("Remote (virtual)");
  });
});

describe("replaceWithDemo", () => {
  const fakeDb = () => {
    const calls = [];
    const tx = {
      opportunity: { deleteMany: jest.fn(async () => { calls.push("delete opportunities"); return { count: 304 }; }) },
      organization: {
        deleteMany: jest.fn(async () => { calls.push("delete organizations"); return { count: 260 }; }),
        create: jest.fn(async () => { calls.push("create organization"); }),
      },
    };
    return { calls, tx, $transaction: jest.fn((fn) => fn(tx)) };
  };

  test("deletes the old rows, then creates the demo ones, all in one transaction", async () => {
    const db = fakeDb();
    const result = await replaceWithDemo(db);

    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.calls.slice(0, 2)).toEqual(["delete opportunities", "delete organizations"]);
    expect(db.tx.organization.create).toHaveBeenCalledTimes(40);
    expect(result).toEqual({ removedOpportunities: 304, removedOrganizations: 260, organizations: 40, opportunities: 200 });
  });

  test("never touches users or badges", async () => {
    const db = fakeDb();
    await replaceWithDemo(db);
    expect(Object.keys(db.tx)).toEqual(["opportunity", "organization"]);
  });
});

describe("main", () => {
  beforeEach(() => jest.clearAllMocks());

  test("without --yes it only prints a dry run and never touches the database", async () => {
    const lines = [];
    await expect(main([], (l) => lines.push(l))).resolves.toBeNull();
    expect(lines[0]).toMatch(/Dry run: would delete every Opportunity and Organization row, then create 40 demo organizations and 200 listings/);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  test("with --yes it replaces the rows and disconnects", async () => {
    const tx = {
      opportunity: { deleteMany: jest.fn(async () => ({ count: 304 })) },
      organization: { deleteMany: jest.fn(async () => ({ count: 260 })), create: jest.fn(async () => ({})) },
    };
    db.$transaction.mockImplementation((fn) => fn(tx));
    const lines = [];
    const result = await main(["--yes"], (l) => lines.push(l));

    expect(result.opportunities).toBe(200);
    expect(lines[0]).toBe("Done: removed 304 listings and 260 organizations; created 40 organizations and 200 listings.");
    expect(db.$disconnect).toHaveBeenCalled();
  });
});
