// Generates data/demo_organizations.json: synthetic verified organizations with about 200
// listings in all, for `npm run seed:demo` (D-API-012). seed.js appends them to its three
// hand-written demo organizations. Deterministic: the same script always writes the same file.
//   node scripts/generateDemoListings.js         # 197 listings (200 with the hand-written 3)
//   node scripts/generateDemoListings.js 50      # 50 listings
// Everything is fictional and follows the demo conventions in seed.js: "Example ..." names,
// example.org addresses (RFC 2606) and 555-01xx phone numbers.
const fs = require("fs");
const path = require("path");
const { INTEREST_CATEGORIES } = require("../lib/referenceData");

const COUNT = Number(process.argv[2]) || 197;
const OUT = path.join(__dirname, "..", "data", "demo_organizations.json");

// Small seeded PRNG (mulberry32) so the output is reproducible.
let state = 20261216;
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(random() * list.length)];
const chance = (p) => random() < p;

// City and a real area code; the 555-01xx exchange is reserved for fiction.
const CITIES = [
  ["Atlanta, GA", "404"], ["Austin, TX", "512"], ["Baltimore, MD", "410"], ["Boston, MA", "617"],
  ["Charlotte, NC", "704"], ["Chicago, IL", "312"], ["Cleveland, OH", "216"], ["Columbus, OH", "614"],
  ["Dallas, TX", "214"], ["Denver, CO", "303"], ["Detroit, MI", "313"], ["Durham, NC", "919"],
  ["Houston, TX", "713"], ["Indianapolis, IN", "317"], ["Kansas City, MO", "816"], ["Los Angeles, CA", "213"],
  ["Memphis, TN", "901"], ["Miami, FL", "305"], ["Milwaukee, WI", "414"], ["Minneapolis, MN", "612"],
  ["Nashville, TN", "615"], ["New Orleans, LA", "504"], ["New York, NY", "212"], ["Oakland, CA", "510"],
  ["Philadelphia, PA", "215"], ["Phoenix, AZ", "602"], ["Pittsburgh, PA", "412"], ["Portland, OR", "503"],
  ["Richmond, VA", "804"], ["Sacramento, CA", "916"], ["San Antonio, TX", "210"], ["San Diego, CA", "619"],
  ["Seattle, WA", "206"], ["St. Louis, MO", "314"], ["Tampa, FL", "813"], ["Washington, DC", "202"],
];
const REMOTE = "Remote (virtual)";
const FIRST_NAMES = ["Alex", "Avery", "Blake", "Cameron", "Casey", "Dakota", "Drew", "Emerson", "Finley", "Harper",
  "Jamie", "Jessie", "Kai", "Logan", "Morgan", "Parker", "Quinn", "Reese", "Rowan", "Sage", "Skyler", "Taylor"];

// Each cause: interest categories (from referenceData), organizations, and activities as
// [title, description, roles, can be virtual, needs background check].
const CAUSES = [
  {
    interests: ["Animal Welfare", "Community Building"],
    orgs: ["Paws and Whiskers Rescue", "Second Chance Animal Haven", "Wild Wings Wildlife Rehab"],
    activities: [
      ["Shelter dog walker", "Take shelter dogs on daily walks so they stay healthy, social and ready for adoption.", ["Dog walker"], false, false],
      ["Cat socialization volunteer", "Spend calm time with shy cats so they get comfortable around people before adoption day.", ["Cat socializer"], false, false],
      ["Adoption event helper", "Set up pens, greet families and walk visitors through the adoption paperwork.", ["Greeter", "Setup crew"], false, false],
      ["Wildlife rehab assistant", "Prepare food, clean enclosures and log feeding times for injured birds and small mammals.", ["Animal care assistant"], false, false],
      ["Pet food pantry packer", "Sort and bag donated pet food for families who need help feeding their animals.", ["Packer"], false, false],
    ],
  },
  {
    interests: ["Environmental Protection", "Community Building"],
    orgs: ["Green Corridor Collective", "Riverbend Watershed Alliance", "Urban Canopy Project", "Coastline Keepers"],
    activities: [
      ["River cleanup crew", "Pull litter from the riverbanks and record what you find for the water-quality report.", ["Cleanup crew", "Data recorder"], false, false],
      ["Street tree planter", "Plant and mulch young street trees in the neighborhoods with the least shade.", ["Planter"], false, false],
      ["Community garden helper", "Weed, water and harvest vegetables that go to a neighborhood food pantry.", ["Gardener"], false, false],
      ["Invasive plant removal crew", "Learn to identify invasive plants and clear them from a restored native habitat.", ["Field crew"], false, false],
      ["Recycling ambassador", "Staff a market table and help shoppers sort what can be recycled.", ["Ambassador"], false, false],
      ["Tree survey data volunteer", "Enter and clean field survey data so local scientists can track tree health.", ["Data entry"], true, false],
    ],
  },
  {
    interests: ["Poverty & Hunger", "Community Building"],
    orgs: ["Neighborhood Table Food Bank", "Harvest Share Network", "Open Pantry Project", "Full Plate Kitchen"],
    activities: [
      ["Food bank sorting shift", "Sort donated groceries, check dates and pack boxes for partner pantries.", ["Sorter", "Packer"], false, false],
      ["Community meal server", "Help cook, plate and serve a free hot dinner to neighbors.", ["Server", "Prep cook"], false, false],
      ["Mobile pantry volunteer", "Unload the truck and hand out fresh produce at a pop-up pantry.", ["Distribution"], false, false],
      ["Food drive coordinator", "Plan a two-week neighborhood food drive and track what comes in.", ["Coordinator"], false, false],
      ["Benefits enrollment helper", "Help families fill in food assistance applications by phone or video.", ["Enrollment helper"], true, true],
    ],
  },
  {
    interests: ["Education & Learning", "Youth Development"],
    orgs: ["Bright Pages Literacy Center", "Northstar Tutoring Network", "Read Aloud Alliance", "Open Door Learning Lab"],
    activities: [
      ["Reading buddy", "Read one-on-one with an early reader each week and help them build confidence.", ["Reading buddy"], false, true],
      ["After-school homework helper", "Help middle schoolers with math and reading homework in a drop-in study hall.", ["Homework helper"], false, true],
      ["Algebra tutor", "Tutor a high school student in algebra once a week.", ["Tutor"], true, true],
      ["Library story time volunteer", "Lead songs and a picture book for toddlers and their caregivers.", ["Story time lead"], false, true],
      ["ESL conversation partner", "Practice everyday English conversation with adult learners.", ["Conversation partner"], true, false],
    ],
  },
  {
    interests: ["Technology for Good", "Education & Learning"],
    orgs: ["Code Forward Youth", "Digital Bridge Initiative", "Byte Size Mentors"],
    activities: [
      ["Coding club mentor", "Help teens debug their first websites and games in a weekly coding club.", ["Mentor"], false, true],
      ["Tech help desk for seniors", "Show older adults how to video call family, spot scam emails and use their phones.", ["Tech helper"], false, false],
      ["Nonprofit website volunteer", "Update pages and fix accessibility issues on a small nonprofit's website.", ["Web developer"], true, false],
      ["Laptop refurbishing volunteer", "Wipe, test and set up donated laptops for students who need one at home.", ["Technician"], false, false],
      ["Dashboard builder", "Build a simple dashboard so a nonprofit can see how many people it serves each month.", ["Data analyst"], true, false],
    ],
  },
  {
    interests: ["Elderly Care", "Community Building"],
    orgs: ["Golden Years Companions", "Silver Threads Senior Center", "Hand in Hand Elder Care"],
    activities: [
      ["Friendly visitor", "Visit an older adult each week for conversation, games or a short walk.", ["Visitor"], false, true],
      ["Phone check-in volunteer", "Call isolated seniors on a schedule to check in and chat.", ["Caller"], true, true],
      ["Senior center activity leader", "Run a weekly craft, music or chair-exercise session.", ["Activity leader"], false, false],
      ["Memory book volunteer", "Help a senior put together a scrapbook of their life stories and photos.", ["Scrapbooker"], false, true],
    ],
  },
  {
    interests: ["Healthcare & Wellness", "Community Building"],
    orgs: ["Community Wellness Clinic", "Healthy Neighbors Network", "Open Arms Health Outreach"],
    activities: [
      ["Clinic front desk volunteer", "Greet patients, answer questions and help with check-in at a free clinic.", ["Front desk"], false, true],
      ["Health fair helper", "Set up booths and guide visitors to free screenings at a community health fair.", ["Guide", "Setup crew"], false, false],
      ["Blood drive ambassador", "Welcome donors, hand out snacks and keep the line moving at a blood drive.", ["Ambassador"], false, false],
      ["Walking group leader", "Lead a friendly weekly walking group for neighbors getting back into exercise.", ["Group leader"], false, false],
    ],
  },
  {
    interests: ["Poverty & Hunger", "Human Rights"],
    orgs: ["Safe Harbor Shelter", "Keystone Housing Coalition", "Warm Nights Outreach"],
    activities: [
      ["Shelter breakfast crew", "Prepare and serve breakfast for guests at an overnight shelter.", ["Cook", "Server"], false, true],
      ["Home repair crew", "Paint, patch and do small repairs so low-income homeowners can stay in their homes.", ["Painter", "General repair"], false, false],
      ["Hygiene kit assembly", "Pack hygiene kits with toiletries and socks for street outreach teams.", ["Packer"], false, false],
      ["Move-in day helper", "Help a family move into their new apartment and set up donated furniture.", ["Mover"], false, false],
    ],
  },
  {
    interests: ["Arts & Culture", "Community Building"],
    orgs: ["Mosaic Community Arts", "Open Stage Theater Collective", "Canvas and Chorus"],
    activities: [
      ["Mural painting volunteer", "Help paint a community-designed mural on a neighborhood wall.", ["Painter"], false, false],
      ["Theater usher", "Greet audiences, hand out programs and help people find their seats.", ["Usher"], false, false],
      ["Youth art workshop assistant", "Set up supplies and encourage kids during a weekend art class.", ["Workshop assistant"], false, true],
      ["Festival info booth", "Answer visitor questions and hand out maps at a cultural festival.", ["Info booth"], false, false],
    ],
  },
  {
    interests: ["Youth Development", "Community Building"],
    orgs: ["Hometown Youth Sports League", "Bigger Dreams Mentoring", "Camp Sunrise"],
    activities: [
      ["Youth soccer coach", "Coach a recreational soccer team of 8 to 10 year olds on Saturday mornings.", ["Head coach", "Assistant coach"], false, true],
      ["Teen mentor", "Meet a teen twice a month to talk about school, goals and life.", ["Mentor"], false, true],
      ["Day camp counselor", "Lead games and crafts for kids at a free day camp.", ["Counselor"], false, true],
      ["Field day volunteer", "Run a station at a school field day and keep score.", ["Station lead"], false, true],
    ],
  },
  {
    interests: ["Human Rights", "Education & Learning"],
    orgs: ["New Roots Welcome Center", "Common Ground Refugee Partners", "Rise Together Women's Network"],
    activities: [
      ["Welcome kit volunteer", "Assemble home starter kits for newly arrived refugee families.", ["Packer"], false, false],
      ["Citizenship class assistant", "Help adults study for the civics part of the citizenship test.", ["Class assistant"], false, false],
      ["Interpreter volunteer", "Interpret at appointments for families who speak Spanish, Arabic, Dari or French.", ["Interpreter"], true, true],
      ["Mock interview partner", "Run practice job interviews and give friendly feedback.", ["Interviewer"], true, false],
      ["Know-your-rights workshop helper", "Set up and greet attendees at a free legal information workshop.", ["Greeter"], false, false],
    ],
  },
  {
    interests: ["Disaster Relief", "Community Building"],
    orgs: ["Ready Neighbors Relief Corps", "First Response Community Aid"],
    activities: [
      ["Emergency kit packer", "Pack emergency kits with water, flashlights and first aid supplies.", ["Packer"], false, false],
      ["Preparedness educator", "Teach neighbors how to make a household emergency plan.", ["Educator"], false, false],
      ["Crisis text line volunteer", "After training, support people in crisis by text from home.", ["Crisis counselor"], true, true],
      ["Shelter setup crew", "Set up cots and supplies when an emergency shelter opens.", ["Setup crew"], false, true],
    ],
  },
];

const TIME_COMMITMENTS_SHIFT = ["2 hours per shift", "3 hours per shift", "4 hours per shift"];
const TIME_COMMITMENTS_ONGOING = ["1 hour per week", "2 hours per week", "3 hours per week", "4 hours per month"];
const ORIENTATIONS = ["None", "30 minutes", "45 minutes", "1 hour", "2 hours"];
const SHIFT_TIMES = [["09:00", "12:00"], ["10:00", "13:00"], ["13:00", "16:00"], ["16:00", "18:00"], ["18:00", "20:30"]];
const START = Date.UTC(2027, 0, 9); // shifts run January to June 2027
const SPAN_DAYS = 170;

const slug = (name) => name.toLowerCase().replace(/[^a-z]/g, "");

for (const cause of CAUSES) {
  const missing = cause.interests.filter((i) => !INTEREST_CATEGORIES.includes(i));
  if (missing.length) throw new Error(`Unknown interest categories: ${missing.join(", ")}`);
}

// One organization per name, each with a home city and one or two supervisors.
let phone = 0;
const organizations = new Map();
for (const cause of CAUSES) {
  for (const base of cause.orgs) {
    const [city, area] = pick(CITIES);
    const host = `${slug(base)}.example.org`;
    const people = [pick(FIRST_NAMES), pick(FIRST_NAMES)].filter((n, i, a) => a.indexOf(n) === i);
    organizations.set(base, {
      cause,
      city,
      org: {
        name: `Example ${base}`,
        contactPerson: `${people[0]} Example`,
        contactEmail: `contact@${host}`,
        contactPhone: `+1${area}55501${String(phone++ % 100).padStart(2, "0")}`,
        website: `https://${host}`,
        status: "VERIFIED",
        supervisors: people.slice(0, chance(0.5) ? 2 : 1).map((first) => ({
          name: `${first} Example`,
          email: `${first.toLowerCase()}@${host}`,
        })),
        opportunities: [],
      },
    });
  }
}

const used = new Set();
let total = 0;
let guard = 0;
const bases = [...organizations.keys()];
while (total < COUNT && guard++ < COUNT * 100) {
  const { cause, city, org } = organizations.get(pick(bases));
  const [title, description, roles, canBeVirtual, backgroundCheck] = pick(cause.activities);
  const virtual = canBeVirtual && chance(0.5);
  const key = `${org.name}|${title}|${virtual}`;
  if (used.has(key)) continue;
  used.add(key);

  const ongoing = chance(0.35);
  const orientation = pick(ORIENTATIONS);
  const listing = {
    title: virtual ? `${title} (virtual)` : title,
    description,
    location: virtual ? REMOTE : city,
    timeCommitment: ongoing ? pick(TIME_COMMITMENTS_ONGOING) : pick(TIME_COMMITMENTS_SHIFT),
    orientationLength: orientation,
    volunteersNeeded: 2 + Math.floor(random() * 19),
    roles,
    requiresBackgroundCheck: backgroundCheck,
    requiresOrientation: orientation !== "None",
    requiresTraining: backgroundCheck && chance(0.4),
    interests: cause.interests,
  };
  if (ongoing) {
    listing.isOngoing = true;
  } else {
    // One to three shifts, a week apart, at the same time of day.
    const [start, end] = pick(SHIFT_TIMES);
    const first = START + Math.floor(random() * SPAN_DAYS) * 86400000;
    listing.shifts = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, i) => ({
      date: new Date(first + i * 7 * 86400000).toISOString().slice(0, 10),
      start,
      end,
    }));
  }
  org.opportunities.push(listing);
  total += 1;
}
if (total < COUNT) throw new Error(`Only ${total} unique listings possible; add activities or organizations.`);

const out = [...organizations.values()].map((o) => o.org).filter((o) => o.opportunities.length > 0);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log(`Wrote ${total} listings from ${out.length} organizations to ${path.relative(process.cwd(), OUT)}`);
