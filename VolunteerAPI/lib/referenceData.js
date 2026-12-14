// Reference data that no user creates: interest categories and badge definitions.
// The seed inserts it (A8 CRUD matrix, "Seed migration"); later code reads the same
// constants, so names live in one place. Changing a row is a Class 1 or 2 change
// request (A6 Section 8). Decision: D-API-011.

// The 12 causes the onboarding screen already offers (VolunteerUI Onboarding.jsx),
// now stored as rows so filters can join on them (FR-1.3, FR-3.2).
const INTEREST_CATEGORIES = [
  "Environmental Protection",
  "Education & Learning",
  "Healthcare & Wellness",
  "Poverty & Hunger",
  "Animal Welfare",
  "Elderly Care",
  "Youth Development",
  "Community Building",
  "Technology for Good",
  "Arts & Culture",
  "Disaster Relief",
  "Human Rights",
];

// SRS v3.0: Consistency (FR-9.2), Variety (FR-9.4) and one Milestone per 5 confirmed
// hours up to 30 (FR-9.5). All three are Could requirements behind the `badges` flag.
const MILESTONE_HOURS = [5, 10, 15, 20, 25, 30];

const BADGES = [
  {
    name: "Consistency",
    badgeType: "CONSISTENCY",
    threshold: 3,
    description: "Confirmed hours in each of three consecutive calendar months",
  },
  {
    name: "Variety",
    badgeType: "VARIETY",
    threshold: 3,
    description: "Confirmed hours with three different organizations",
  },
  ...MILESTONE_HOURS.map((hours) => ({
    name: `${hours}-Hour Milestone`,
    badgeType: "MILESTONE",
    threshold: hours,
    description: `Reached ${hours} confirmed service hours`,
  })),
];

module.exports = { INTEREST_CATEGORIES, MILESTONE_HOURS, BADGES };
