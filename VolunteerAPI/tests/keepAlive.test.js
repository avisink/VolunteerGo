// Supabase keep-alive job (D-API-014). The job takes the Prisma client as an
// argument, so these tests pass a fake one: no database needed.
const { keepAlive } = require("../jobs/keepAlive");

const fakeDb = (...results) => {
  const calls = [];
  return {
    calls,
    $queryRaw: jest.fn((strings) => {
      calls.push(strings.join(""));
      const next = results.shift();
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    }),
  };
};

const quiet = { waitMs: 0, log: () => {} };

describe("keepAlive", () => {
  test("runs SELECT 1 once when the database answers", async () => {
    const db = fakeDb([{ "?column?": 1 }]);
    await expect(keepAlive(db, quiet)).resolves.toBe(1);
    expect(db.calls).toEqual(["SELECT 1"]);
  });

  test("retries after a failure, e.g. while a restored project wakes up", async () => {
    const db = fakeDb(new Error("P1000 auth failed"), [{ "?column?": 1 }]);
    await expect(keepAlive(db, quiet)).resolves.toBe(2);
    expect(db.$queryRaw).toHaveBeenCalledTimes(2);
  });

  test("throws the last error after every attempt fails, so the workflow goes red", async () => {
    const db = fakeDb(new Error("first"), new Error("second"), new Error("last"));
    await expect(keepAlive(db, quiet)).rejects.toThrow("last");
    expect(db.$queryRaw).toHaveBeenCalledTimes(3);
  });

  test("logs the error code and the useful line, not Prisma's generic header", async () => {
    const err = Object.assign(
      new Error("\nInvalid `prisma.$queryRaw()` invocation:\n\n\nCan't reach database server at `host:6543`"),
      { code: "P1001" },
    );
    const lines = [];
    await expect(
      keepAlive(fakeDb(err), { attempts: 1, waitMs: 0, log: (l) => lines.push(l) }),
    ).rejects.toBe(err);
    expect(lines).toEqual(["keep-alive: attempt 1 of 1 failed: P1001: Can't reach database server at `host:6543`"]);
  });
});
