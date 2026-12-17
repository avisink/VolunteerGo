// Supabase keep-alive (SRS TE-04, DD-06, R-16; D-API-014).
//
// Supabase pauses a free project after about 7 days without activity, which
// takes the API down (see CONTEXT.md). This job runs one tiny query so the
// project counts as active. GitHub Actions runs it twice a week from
// .github/workflows/scheduled-jobs.yml; run it by hand with
// `npm run job:keepalive`.
//
// It reads nothing and writes nothing: `SELECT 1` only proves the database
// answered. It never prints the connection string.

const ATTEMPTS = 3;
const WAIT_MS = 15000; // a just-restored project can refuse logins for a minute

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs the query, retrying a few times. Returns the number of attempts used;
// throws the last error if every attempt failed.
async function keepAlive(db, { attempts = ATTEMPTS, waitMs = WAIT_MS, log = console.log } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await db.$queryRaw`SELECT 1`;
      log(`keep-alive: database answered (attempt ${attempt} of ${attempts})`);
      return attempt;
    } catch (err) {
      lastError = err;
      // Prisma errors carry a code (P1000 bad credentials, P1001 unreachable)
      // and a message with the host but never the password, so they're safe to log.
      const code = err.code || err.errorCode || err.name;
      // Skip Prisma's generic "Invalid `prisma.$queryRaw()` invocation:" header.
      const firstLine =
        String(err.message)
          .split("\n")
          .map((l) => l.trim())
          .find((l) => l && !l.startsWith("Invalid `prisma")) || "";
      log(`keep-alive: attempt ${attempt} of ${attempts} failed: ${code}: ${firstLine}`);
      if (attempt < attempts) await sleep(waitMs);
    }
  }
  throw lastError;
}

async function main() {
  require("dotenv").config(); // local runs read VolunteerAPI/.env; Actions passes the variable directly
  if (!process.env.DATABASE_URL) {
    console.error("keep-alive: DATABASE_URL is not set (in GitHub Actions it comes from the SUPABASE_DB_URL secret)");
    process.exitCode = 1;
    return;
  }
  const db = require("../db/db");
  try {
    await keepAlive(db);
  } catch {
    console.error("keep-alive: every attempt failed. Is the Supabase project paused, or the password out of date? See CONTEXT.md.");
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}

if (require.main === module) main();

module.exports = { keepAlive };
