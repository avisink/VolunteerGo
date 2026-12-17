// Daily backup script (jobs/backup.sh, D-API-015). Runs the real script with
// stand-in pg_dump and pg_restore programs on PATH, so it needs no database:
// it checks the encryption, the clean-up and the failure paths. Needs bash
// and gpg, which the CI runner has.
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const script = path.join(__dirname, "..", "jobs", "backup.sh");
const passphrase = "test passphrase, not a real one";

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "backup-test-"));
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

// A fake bin directory: pg_dump prints a marker, pg_restore --list prints the
// given table-of-contents lines.
function fakeTools(tocLines) {
  const bin = path.join(tmp, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "pg_dump"), "#!/bin/sh\nprintf 'FAKE-DUMP-CONTENTS'\n", { mode: 0o755 });
  const toc = tocLines.map((l) => `echo '${l}'`).join("\n");
  fs.writeFileSync(path.join(bin, "pg_restore"), `#!/bin/sh\ncat > /dev/null\n${toc}\n`, { mode: 0o755 });
  return bin;
}

function run(env, bin) {
  const out = path.join(tmp, "out");
  const result = spawnSync("bash", [script, out], {
    encoding: "utf8",
    env: {
      PATH: bin ? `${bin}:${process.env.PATH}` : process.env.PATH,
      HOME: tmp,
      ...env,
    },
  });
  const files = fs.existsSync(out) ? fs.readdirSync(out) : [];
  return { ...result, out, files };
}

const decrypt = (file, pass) =>
  spawnSync(
    "gpg",
    ["--homedir", fs.mkdtempSync(path.join(tmp, "gpg-")), "--batch", "--quiet",
      "--pinentry-mode", "loopback", "--passphrase", pass, "--decrypt", file],
    { encoding: "utf8" },
  );

describe("jobs/backup.sh", () => {
  test("fails clearly when the database URL is missing", () => {
    const r = run({ BACKUP_PASSPHRASE: passphrase });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/BACKUP_DATABASE_URL is not set/);
  });

  test("fails clearly when the passphrase is missing", () => {
    const r = run({ BACKUP_DATABASE_URL: "postgresql://example" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/BACKUP_PASSPHRASE is not set/);
  });

  test("writes only an encrypted file, which the passphrase decrypts", () => {
    const bin = fakeTools(["215; 1259 16390 TABLE public Opportunity postgres"]);
    const r = run({ BACKUP_DATABASE_URL: "postgresql://example", BACKUP_PASSPHRASE: passphrase }, bin);

    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/has 1 tables/);
    expect(r.files).toHaveLength(1);
    expect(r.files[0]).toMatch(/^volunteergo-.*\.dump\.gpg$/);

    const file = path.join(r.out, r.files[0]);
    expect(fs.readFileSync(file, "latin1")).not.toContain("FAKE-DUMP-CONTENTS");
    expect(decrypt(file, passphrase).stdout).toBe("FAKE-DUMP-CONTENTS");
    expect(decrypt(file, "wrong").status).not.toBe(0);
  });

  test("refuses a dump with no tables and leaves no file behind", () => {
    const bin = fakeTools(["1; 0 0 ENCODING - ENCODING"]);
    const r = run({ BACKUP_DATABASE_URL: "postgresql://example", BACKUP_PASSPHRASE: passphrase }, bin);

    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/contains no tables/);
    expect(r.files).toEqual([]);
  });

  test("leaves no file behind when pg_dump fails", () => {
    const bin = fakeTools([]);
    fs.writeFileSync(path.join(bin, "pg_dump"), "#!/bin/sh\necho 'connection refused' >&2\nexit 1\n", { mode: 0o755 });
    const r = run({ BACKUP_DATABASE_URL: "postgresql://example", BACKUP_PASSPHRASE: passphrase }, bin);

    expect(r.status).not.toBe(0);
    expect(r.files).toEqual([]);
  });

  test("never prints the database URL", () => {
    const bin = fakeTools(["215; 1259 16390 TABLE public Opportunity postgres"]);
    const url = "postgresql://user:s3cret-pw@db.example:5432/postgres";
    const r = run({ BACKUP_DATABASE_URL: url, BACKUP_PASSPHRASE: passphrase }, bin);

    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).not.toContain("s3cret-pw");
  });
});
