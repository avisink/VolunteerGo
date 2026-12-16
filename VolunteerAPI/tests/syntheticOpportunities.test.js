// data/synthetic_opportunities.json is what `npm run seed` loads (D-API-010). These checks catch a
// regenerated file that seed.js or the UI couldn't use.
const data = require("../data/synthetic_opportunities.json");
const { TAG_BADGES } = require("../lib/badges");

test("has 200 opportunities with unique names per organization", () => {
    expect(data).toHaveLength(200);
    expect(new Set(data.map((o) => `${o.name}|${o.organizationName}`)).size).toBe(200);
});

test("every opportunity has the fields seed.js reads, with the right types", () => {
    for (const o of data) {
        expect(typeof o.name).toBe("string");
        expect(typeof o.organizationName).toBe("string");
        expect(typeof o.description).toBe("string");
        expect(typeof o.volunteerLocation).toBe("string");
        expect(o.orgLocation[0]).toMatch(/^[A-Za-z .]+, [A-Z]{2}$/); // "City, ST", which GET /opportunities/cities reads
        for (const list of [o.tags, o.skills, o.requirements]) expect(Array.isArray(list)).toBe(true);
        expect(Number.isNaN(Date.parse(o.date))).toBe(false);
        expect(o.points).toBeGreaterThanOrEqual(10);
        expect(o.volunteersNeeded).toBeGreaterThan(0);
    }
});

test("an organization keeps the same location everywhere it appears", () => {
    const where = new Map();
    for (const o of data) {
        if (where.has(o.organizationName)) expect(o.orgLocation[0]).toBe(where.get(o.organizationName));
        where.set(o.organizationName, o.orgLocation[0]);
    }
});

test("some opportunities can earn each tag badge", () => {
    const tags = new Set(data.flatMap((o) => o.tags.map((t) => t.toLowerCase())));
    for (const tag of Object.keys(TAG_BADGES)) expect(tags.has(tag)).toBe(true);
});
