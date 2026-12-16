// Generates data/synthetic_opportunities.json: 200 made-up volunteer opportunities from
// fictional organizations, for seeding (D-API-010). Deterministic: the same seed always
// gives the same file, so re-running it only changes the file when this script changes.
//   node scripts/generateOpportunities.js           # writes 200
//   node scripts/generateOpportunities.js 50        # writes 50
const fs = require("fs");
const path = require("path");

const COUNT = Number(process.argv[2]) || 200;
const OUT = path.join(__dirname, "..", "data", "synthetic_opportunities.json");

// Small seeded PRNG (mulberry32) so output is reproducible.
let state = 20261216;
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(random() * list.length)];
const pickSome = (list, min, max) => {
  const n = min + Math.floor(random() * (max - min + 1));
  return [...list].sort(() => random() - 0.5).slice(0, n);
};

const CITIES = [
  "Atlanta, GA", "Austin, TX", "Baltimore, MD", "Boston, MA", "Charlotte, NC", "Chicago, IL",
  "Cleveland, OH", "Columbus, OH", "Dallas, TX", "Denver, CO", "Detroit, MI", "Durham, NC",
  "Houston, TX", "Indianapolis, IN", "Kansas City, MO", "Los Angeles, CA", "Memphis, TN",
  "Miami, FL", "Milwaukee, WI", "Minneapolis, MN", "Nashville, TN", "New Orleans, LA",
  "New York, NY", "Oakland, CA", "Orlando, FL", "Philadelphia, PA", "Phoenix, AZ",
  "Pittsburgh, PA", "Portland, OR", "Raleigh, NC", "Richmond, VA", "Sacramento, CA",
  "Salt Lake City, UT", "San Antonio, TX", "San Diego, CA", "Seattle, WA", "St. Louis, MO",
  "Tampa, FL", "Tucson, AZ", "Washington, DC",
];
const REMOTE = "Remote (virtual opportunity, no fixed address)";

// Each cause: organization name parts, tags (from the scraped data's vocabulary, so the UI
// filters and tag badges keep working), and activities.
const CAUSES = [
  {
    tags: ["Animals", "Community"],
    orgs: ["Paws & Whiskers Rescue", "Second Chance Animal Haven", "Furever Friends Shelter", "Wild Wings Wildlife Rehab"],
    activities: [
      ["Dog Walking Crew", "Take shelter dogs on daily walks so they stay healthy, social and ready for adoption.", ["Animal handling", "Reliability"], false],
      ["Cat Socialization Volunteer", "Spend calm time with shy cats so they get comfortable around people before adoption day.", ["Patience", "Animal handling"], false],
      ["Adoption Event Helper", "Set up pens, greet families and walk visitors through the adoption paperwork at a weekend event.", ["Customer service", "Organization"], false],
      ["Wildlife Rehab Assistant", "Prepare food, clean enclosures and log feeding times for injured birds and small mammals.", ["Attention to detail", "Animal handling"], false],
      ["Pet Food Pantry Packer", "Sort and bag donated pet food for families who need help feeding their animals.", ["Teamwork", "Organization"], false],
    ],
  },
  {
    tags: ["Environment", "Community"],
    orgs: ["Green Corridor Collective", "Riverbend Watershed Alliance", "Urban Canopy Project", "Coastline Keepers"],
    activities: [
      ["River Cleanup Day", "Pull litter and debris from the riverbanks and record what you find for the water-quality report.", ["Teamwork", "Physical stamina"], false],
      ["Tree Planting Volunteer", "Plant and mulch young street trees in neighborhoods with the least shade.", ["Physical stamina", "Teamwork"], false],
      ["Community Garden Helper", "Weed, water and harvest vegetables that go to a neighborhood food pantry.", ["Gardening", "Reliability"], false],
      ["Invasive Plant Removal Crew", "Learn to identify invasive plants and clear them from a restored native habitat.", ["Physical stamina", "Attention to detail"], false],
      ["Recycling Education Ambassador", "Staff a table at a farmers market and help shoppers sort what can be recycled.", ["Public speaking", "Customer service"], false],
      ["Climate Data Volunteer", "Enter and clean field survey data so local scientists can track tree health over time.", ["Data entry", "Attention to detail"], true],
    ],
  },
  {
    tags: ["Hunger", "Community"],
    orgs: ["Neighborhood Table Food Bank", "Harvest Share Network", "Open Pantry Project", "Full Plate Kitchen"],
    activities: [
      ["Food Bank Sorting Shift", "Sort donated groceries, check dates and pack boxes for partner pantries.", ["Teamwork", "Organization"], false],
      ["Community Meal Server", "Help cook, plate and serve a free hot dinner to neighbors.", ["Food handling", "Customer service"], false],
      ["Grocery Delivery Driver", "Deliver pre-packed groceries to homebound seniors on a set weekly route.", ["Driving", "Reliability"], false],
      ["Mobile Pantry Volunteer", "Unload the truck and hand out fresh produce at a pop-up pantry.", ["Physical stamina", "Customer service"], false],
      ["Food Drive Coordinator", "Plan a two-week neighborhood food drive and track what comes in.", ["Project management", "Communication"], false],
    ],
  },
  {
    tags: ["Education & Literacy", "Children & Youth"],
    orgs: ["Bright Pages Literacy Center", "Northstar Tutoring Network", "Read Aloud Alliance", "Open Door Learning Lab"],
    activities: [
      ["Reading Buddy", "Read one-on-one with an early reader each week and help them build confidence.", ["Patience", "Reading"], false],
      ["After-School Homework Helper", "Help middle schoolers with math and reading homework in a drop-in study hall.", ["Tutoring", "Math"], false],
      ["Virtual Math Tutor", "Tutor a high school student in algebra over video once a week.", ["Math", "Tutoring"], true],
      ["Library Story Time Volunteer", "Lead songs and a picture book for toddlers and their caregivers.", ["Public speaking", "Creativity"], false],
      ["ESL Conversation Partner", "Practice everyday English conversation with adult learners.", ["Communication", "Patience"], true],
    ],
  },
  {
    tags: ["Computers & Technology", "Education & Literacy"],
    orgs: ["Code Forward Youth", "Digital Bridge Initiative", "Byte Size Mentors"],
    activities: [
      ["Coding Club Mentor", "Help teens debug their first websites and games in a weekly coding club.", ["Programming", "Mentoring"], false],
      ["Tech Help Desk for Seniors", "Show older adults how to video call family, spot scam emails and use their phones.", ["Patience", "Tech support"], false],
      ["Nonprofit Website Volunteer", "Update pages and fix accessibility issues on a small nonprofit's website.", ["Web development", "Accessibility"], true],
      ["Laptop Refurbishing Volunteer", "Wipe, test and set up donated laptops for students who need one at home.", ["Tech support", "Attention to detail"], false],
      ["Data Dashboard Builder", "Build a simple dashboard so a nonprofit can see how many people it serves each month.", ["Data analysis", "Spreadsheets"], true],
    ],
  },
  {
    tags: ["Seniors", "Community"],
    orgs: ["Golden Years Companions", "Silver Threads Senior Center", "Hand in Hand Elder Care"],
    activities: [
      ["Friendly Visitor", "Visit an older adult each week for conversation, games or a short walk.", ["Communication", "Empathy"], false],
      ["Phone Check-In Volunteer", "Call isolated seniors on a schedule to check in and chat.", ["Communication", "Empathy"], true],
      ["Senior Center Activity Leader", "Run a weekly craft, music or chair-exercise session.", ["Creativity", "Public speaking"], false],
      ["Memory Book Volunteer", "Help a senior put together a scrapbook of their life stories and photos.", ["Writing", "Creativity"], false],
    ],
  },
  {
    tags: ["Health & Medicine", "Community"],
    orgs: ["Community Wellness Clinic", "Healthy Neighbors Network", "Open Arms Health Outreach"],
    activities: [
      ["Clinic Front Desk Volunteer", "Greet patients, answer questions and help with check-in at a free clinic.", ["Customer service", "Organization"], false],
      ["Health Fair Helper", "Set up booths and guide visitors to free screenings at a community health fair.", ["Customer service", "Teamwork"], false],
      ["Blood Drive Ambassador", "Welcome donors, hand out snacks and keep the line moving at a blood drive.", ["Customer service", "Communication"], false],
      ["Wellness Walk Leader", "Lead a friendly weekly walking group for neighbors getting back into exercise.", ["Leadership", "Motivation"], false],
    ],
  },
  {
    tags: ["Homeless & Housing", "Community"],
    orgs: ["Safe Harbor Shelter", "Keystone Housing Coalition", "Warm Nights Outreach"],
    activities: [
      ["Shelter Meal Prep", "Prepare and serve breakfast for guests at an overnight shelter.", ["Food handling", "Teamwork"], false],
      ["Home Repair Crew", "Paint, patch and do small repairs so low-income homeowners can stay in their homes.", ["Construction", "Physical stamina"], false],
      ["Hygiene Kit Assembly", "Pack hygiene kits with toiletries and socks for street outreach teams.", ["Organization", "Teamwork"], false],
      ["Move-In Day Helper", "Help a family move into their new apartment and set up donated furniture.", ["Physical stamina", "Teamwork"], false],
    ],
  },
  {
    tags: ["Arts & Culture", "Community"],
    orgs: ["Mosaic Community Arts", "Open Stage Theater Collective", "Canvas & Chorus"],
    activities: [
      ["Mural Painting Volunteer", "Help paint a community-designed mural on a neighborhood wall.", ["Painting", "Teamwork"], false],
      ["Theater Ushering", "Greet audiences, hand out programs and help people find their seats.", ["Customer service", "Reliability"], false],
      ["Youth Art Workshop Assistant", "Set up supplies and encourage kids during a weekend art class.", ["Creativity", "Patience"], false],
      ["Festival Info Booth", "Answer visitor questions and hand out maps at a cultural festival.", ["Communication", "Customer service"], false],
    ],
  },
  {
    tags: ["Children & Youth", "Sports & Recreation"],
    orgs: ["Hometown Youth Sports League", "Bigger Dreams Mentoring", "Camp Sunrise"],
    activities: [
      ["Youth Soccer Coach", "Coach a recreational soccer team of 8 to 10 year olds on Saturday mornings.", ["Coaching", "Leadership"], false],
      ["Mentor a Teen", "Meet a teen twice a month to talk about school, goals and life.", ["Mentoring", "Empathy"], false],
      ["Day Camp Counselor", "Lead games and crafts for kids at a free summer day camp.", ["Leadership", "Creativity"], false],
      ["Field Day Volunteer", "Run a station at a school field day and keep score.", ["Teamwork", "Energy"], false],
    ],
  },
  {
    tags: ["Veterans & Military Families", "Community"],
    orgs: ["Homefront Heroes Alliance", "Stars & Stripes Support Network"],
    activities: [
      ["Care Package Packer", "Pack care packages for service members stationed overseas.", ["Organization", "Teamwork"], false],
      ["Veteran Resume Coach", "Help veterans turn military experience into civilian resumes.", ["Writing", "Career coaching"], true],
      ["Military Family Game Night Host", "Host a game night for kids of deployed parents.", ["Creativity", "Patience"], false],
    ],
  },
  {
    tags: ["Immigrants & Refugees", "Advocacy & Human Rights"],
    orgs: ["New Roots Welcome Center", "Common Ground Refugee Partners"],
    activities: [
      ["Welcome Kit Volunteer", "Assemble home starter kits for newly arrived refugee families.", ["Organization", "Teamwork"], false],
      ["Citizenship Class Assistant", "Help adults study for the civics part of the citizenship test.", ["Tutoring", "Patience"], false],
      ["Interpreter Volunteer", "Interpret at appointments for families who speak Spanish, Arabic, Dari or French.", ["Bilingual", "Communication"], true],
    ],
  },
  {
    tags: ["People with Disabilities", "Community"],
    orgs: ["Inclusive Play Foundation", "Abilities First Network"],
    activities: [
      ["Adaptive Sports Buddy", "Partner with an athlete with a disability at weekly adaptive sports practice.", ["Coaching", "Empathy"], false],
      ["Audio Book Reader", "Record chapters of books for people with print disabilities.", ["Reading", "Public speaking"], true],
      ["Sensory-Friendly Event Helper", "Help run a quiet, sensory-friendly movie morning.", ["Patience", "Customer service"], false],
    ],
  },
  {
    tags: ["Disaster Relief", "Crisis Support"],
    orgs: ["Ready Neighbors Relief Corps", "First Response Community Aid"],
    activities: [
      ["Emergency Supply Kit Packer", "Pack emergency kits with water, flashlights and first aid supplies.", ["Organization", "Teamwork"], false],
      ["Disaster Preparedness Educator", "Teach neighbors how to make a household emergency plan.", ["Public speaking", "Teaching"], false],
      ["Crisis Text Line Volunteer", "After training, support people in crisis by text from home.", ["Empathy", "Active listening"], true],
    ],
  },
  {
    tags: ["Women", "Employment"],
    orgs: ["Rise Together Women's Network", "Next Step Career Closet"],
    activities: [
      ["Interview Outfit Stylist", "Help job seekers pick a professional outfit from donated clothing.", ["Customer service", "Fashion"], false],
      ["Mock Interview Partner", "Run practice interviews and give friendly feedback.", ["Career coaching", "Communication"], true],
      ["Financial Literacy Workshop Helper", "Help run a budgeting workshop for women starting over.", ["Teaching", "Finance"], false],
    ],
  },
];

const REQUIREMENTS = [
  "Must be at least 16 years old", "Must be at least 18 years old", "No experience needed; training provided",
  "Background check required", "Comfortable standing for 2 to 3 hours", "Closed-toe shoes required",
  "Commit to at least 4 sessions", "Reliable internet and a quiet space (virtual)", "Bring a water bottle",
  "Orientation session required before your first shift",
];
const TIMES = ["9:00 AM - 12:00 PM", "10:00 AM - 1:00 PM", "1:00 PM - 4:00 PM", "4:00 PM - 6:00 PM", "6:00 PM - 8:00 PM"];

// Opportunity dates fall between Jan 5 and Jun 30, 2027 (all in the future when generated).
const START = Date.UTC(2027, 0, 5);
const SPAN_DAYS = 176;

// Each fictional organization gets one home city.
const orgCity = new Map();
for (const cause of CAUSES) for (const org of cause.orgs) orgCity.set(org, pick(CITIES));

const seen = new Set();
const opportunities = [];
let guard = 0;
while (opportunities.length < COUNT && guard++ < COUNT * 50) {
  const cause = pick(CAUSES);
  const [title, blurb, skills, remoteOk] = pick(cause.activities);
  const organizationName = pick(cause.orgs);
  const remote = remoteOk && random() < 0.6;
  const city = orgCity.get(organizationName);
  const name = `${title}${remote ? " (Virtual)" : ` in ${city.split(",")[0]}`}`;
  const key = `${name}|${organizationName}`;
  if (seen.has(key)) continue;
  seen.add(key);

  const day = new Date(START + Math.floor(random() * SPAN_DAYS) * 86400000);
  const time = pick(TIMES);
  const needed = 2 + Math.floor(random() * 24);
  opportunities.push({
    name,
    organizationName,
    orgTags: [cause.tags],
    orgLocation: [city],
    tags: cause.tags,
    requirements: pickSome(REQUIREMENTS.filter((r) => remote || !r.includes("virtual")), 1, 3),
    description: `${blurb} ${organizationName} needs ${needed} volunteers for this one. ` +
      `[Date: ${day.toDateString()}, Time: ${time}]`,
    volunteerLocation: remote ? REMOTE : city,
    skills,
    imageUrl: null,
    status: "active",
    points: 10 + 5 * Math.floor(random() * 9), // 10 to 50
    volunteersNeeded: needed,
    date: day.toISOString(),
  });
}

if (opportunities.length < COUNT) {
  throw new Error(`Only ${opportunities.length} unique opportunities possible; add activities or cities.`);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(opportunities, null, 2) + "\n");
console.log(`Wrote ${opportunities.length} opportunities from ${orgCity.size} organizations to ${path.relative(process.cwd(), OUT)}`);
