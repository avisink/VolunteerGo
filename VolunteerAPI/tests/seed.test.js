// Seed logic against an in-memory fake of the Prisma calls it uses (D-API-011).
// CI's "VolunteerAPI migrations" job also runs the real seed against Postgres.
const { seedReference, seedDemo, DEMO_ORGANIZATIONS } = require("../seed");
const { INTEREST_CATEGORIES, BADGES, MILESTONE_HOURS } = require("../lib/referenceData");

function fakeDb() {
  const rows = { interestCategory: [], badge: [], organization: [], opportunity: [] };
  let nextId = 1;
  const upsertByName = (table, idKey) => ({
    upsert: jest.fn(async ({ where, create }) => {
      const found = rows[table].find((r) => r.name === where.name);
      if (found) return found;
      const row = { [idKey]: nextId++, ...create };
      rows[table].push(row);
      return row;
    }),
    findMany: jest.fn(async () => rows[table]),
  });
  return {
    rows,
    interestCategory: upsertByName("interestCategory", "interestCategoryId"),
    badge: upsertByName("badge", "badgeId"),
    organization: {
      findUnique: jest.fn(async ({ where }) => rows.organization.find((o) => o.website === where.website) || null),
      create: jest.fn(async ({ data }) => {
        const org = {
          ...data,
          organizationId: nextId++,
          supervisors: data.supervisors.create.map((s) => ({ ...s, supervisorId: nextId++ })),
        };
        rows.organization.push(org);
        return org;
      }),
    },
    opportunity: {
      create: jest.fn(async ({ data }) => {
        rows.opportunity.push(data);
        return data;
      }),
    },
  };
}

describe("seedReference", () => {
  test("creates the 12 interest categories and the 8 SRS v3.0 badges", async () => {
    const db = fakeDb();
    expect(await seedReference(db)).toEqual({ interestCategories: 12, badges: 8 });
    expect(db.rows.interestCategory.map((c) => c.name)).toEqual(INTEREST_CATEGORIES);
    expect(db.rows.badge.map((b) => b.badgeType).sort()).toEqual(
      ["CONSISTENCY", "VARIETY", ...MILESTONE_HOURS.map(() => "MILESTONE")].sort()
    );
  });

  test("milestones are 5 to 30 hours in steps of 5 (FR-9.5, badge_milestone_check)", () => {
    const milestones = BADGES.filter((b) => b.badgeType === "MILESTONE").map((b) => b.threshold);
    expect(milestones).toEqual([5, 10, 15, 20, 25, 30]);
  });

  test("is idempotent: a second run adds nothing", async () => {
    const db = fakeDb();
    await seedReference(db);
    await seedReference(db);
    expect(db.rows.interestCategory).toHaveLength(12);
    expect(db.rows.badge).toHaveLength(8);
  });

  test("reference names fit their columns (VARCHAR(50))", () => {
    for (const name of [...INTEREST_CATEGORIES, ...BADGES.map((b) => b.name)]) {
      expect(name.length).toBeLessThanOrEqual(50);
    }
  });
});

describe("seedDemo", () => {
  test("creates the demo organizations and their listings, linked to existing categories", async () => {
    const db = fakeDb();
    await seedReference(db);
    const result = await seedDemo(db);
    const expectedOpps = DEMO_ORGANIZATIONS.reduce((n, o) => n + o.opportunities.length, 0);
    expect(result).toEqual({ organizations: DEMO_ORGANIZATIONS.length, opportunities: expectedOpps });
    for (const opp of db.rows.opportunity) {
      expect(opp.interests.create.length).toBeGreaterThan(0);
      expect(opp.interests.create.every((i) => Number.isInteger(i.interestCategoryId))).toBe(true);
    }
  });

  test("is idempotent: organizations are matched on website", async () => {
    const db = fakeDb();
    await seedReference(db);
    await seedDemo(db);
    expect(await seedDemo(db)).toEqual({ organizations: 0, opportunities: 0 });
  });

  test("demo data only uses example.org addresses, stored lowercase (DR-07)", () => {
    for (const org of DEMO_ORGANIZATIONS) {
      const emails = [org.contactEmail, ...org.supervisors.map((s) => s.email)];
      for (const email of emails) {
        expect(email).toBe(email.toLowerCase());
        expect(email).toMatch(/@([a-z]+\.)?example\.org$/);
      }
      expect(org.website).toBe(org.website.toLowerCase());
    }
  });

  test("decided organizations carry a reviewer and time; pending ones post nothing (DR-10, FR-2.3)", async () => {
    const db = fakeDb();
    await seedReference(db);
    await seedDemo(db);
    for (const org of db.rows.organization) {
      if (org.status === "PENDING") {
        expect(org.reviewedByUid).toBeNull();
        expect(DEMO_ORGANIZATIONS.find((o) => o.website === org.website).opportunities).toHaveLength(0);
      } else {
        expect(org.reviewedByUid).toBeTruthy();
        expect(org.reviewedAt).toBeInstanceOf(Date);
      }
    }
  });

  test("fails loudly on an unknown interest category", async () => {
    const db = fakeDb();
    await expect(seedDemo(db)).rejects.toThrow(/Unknown interest categories/);
  });
});
