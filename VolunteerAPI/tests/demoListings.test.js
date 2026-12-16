// data/demo_organizations.json, the generated part of `npm run seed:demo` (D-API-012). These checks
// mirror the schema's column sizes and CHECK constraints, so a regenerated file can't fail the seed.
const generated = require("../data/demo_organizations.json");
const { DEMO_ORGANIZATIONS } = require("../seed");
const { INTEREST_CATEGORIES } = require("../lib/referenceData");

const listings = DEMO_ORGANIZATIONS.flatMap((o) => o.opportunities);
const generatedListings = generated.flatMap((o) => o.opportunities);

test("the demo seed has 200 listings, 197 of them generated", () => {
    expect(generatedListings).toHaveLength(197);
    expect(listings).toHaveLength(200);
});

test("every demo organization has a unique website (the seed's idempotency key)", () => {
    const websites = DEMO_ORGANIZATIONS.map((o) => o.website);
    expect(new Set(websites).size).toBe(websites.length);
});

test("generated organizations are verified, fit their columns, and have a supervisor", () => {
    for (const org of generated) {
        expect(org.status).toBe("VERIFIED");
        expect(org.name.length).toBeLessThanOrEqual(150);
        expect(org.contactPerson.length).toBeLessThanOrEqual(100);
        expect(org.contactPhone).toMatch(/^\+1\d{3}55501\d{2}$/); // 555-01xx is reserved for fiction
        expect(org.website).toMatch(/^https:\/\/[a-z]+\.example\.org$/);
        expect(org.supervisors.length).toBeGreaterThan(0);
        const emails = org.supervisors.map((s) => s.email);
        expect(new Set(emails).size).toBe(emails.length); // unique per organization
    }
});

test("generated listings satisfy the opportunity and shift constraints", () => {
    for (const opp of generatedListings) {
        expect(opp.title.length).toBeLessThanOrEqual(150);
        expect(opp.location.length).toBeLessThanOrEqual(200);
        expect(opp.location).not.toMatch(/\d/); // a city or "Remote", never a street address
        expect(opp.timeCommitment.length).toBeLessThanOrEqual(100);
        expect(opp.orientationLength.length).toBeLessThanOrEqual(50);
        expect(opp.volunteersNeeded).toBeGreaterThan(0);
        expect(opp.interests.length).toBeGreaterThan(0);
        for (const interest of opp.interests) expect(INTEREST_CATEGORIES).toContain(interest);
        if (opp.isOngoing) {
            expect(opp.shifts).toBeUndefined();
        } else {
            expect(opp.shifts.length).toBeGreaterThan(0);
            for (const s of opp.shifts) {
                expect(Number.isNaN(Date.parse(s.date))).toBe(false);
                expect(s.end > s.start).toBe(true); // DR-09
            }
        }
    }
});

test("shift dates are unique per listing and time (scheduled_shift unique key)", () => {
    for (const opp of generatedListings.filter((o) => o.shifts)) {
        const keys = opp.shifts.map((s) => `${s.date} ${s.start}`);
        expect(new Set(keys).size).toBe(keys.length);
    }
});
