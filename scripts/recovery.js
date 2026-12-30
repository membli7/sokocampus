// Disposable MySQL only. No URL, password, port or database is accepted from the caller.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { checkBookmarks, checkLedger } from "./recovery-checks.js";

const image = "mysql:8.4.11";
const source = "soko_integration";
const restored = "soko_restored";
const target = "202612290001_card_review";
const password = randomBytes(24).toString("hex");
const work = mkdtempSync(join(tmpdir(), "soko-drill-"));
let container;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    timeout: 120000,
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
  // Never include a dump, child environment or SQL containing private rows in errors.
  if (result.error || result.status !== 0) {
    const operation = command === "docker" ? (args[0] === "exec" ? args[7] : args[0]) : "node";
    const mysql = result.stderr?.toString().match(/ERROR [0-9]{4}/)?.[0];
    throw Error(`${operation} failed (${mysql ?? result.error?.code ?? result.status})`);
  }
  return result.stdout;
}
function node(...args) {
  run(process.execPath, args, {
    cwd: work,
    stdio: "inherit",
    env: { PATH: process.env.PATH, HOME: work, CI: "true", TZ: "UTC" },
  });
}
function inside(args, input) {
  return run(
    "docker",
    [
      "exec",
      "-i",
      container,
      "sh",
      "-c",
      'export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"; exec "$@"',
      "drill",
      ...args,
    ],
    { input },
  );
}
function sql(db, input) {
  const out = inside(
    ["mysql", "--protocol=socket", "-uroot", "-BN", "--default-character-set=utf8mb4", db],
    input,
  );
  return out
    .toString()
    .trimEnd()
    .split("\n")
    .filter(Boolean)
    .map((row) => row.split("\t"));
}
function dump(db, ...options) {
  return inside([
    "mysqldump",
    "-uroot",
    "--single-transaction",
    "--order-by-primary",
    "--skip-comments",
    "--no-tablespaces",
    "--set-gtid-purged=OFF",
    "--hex-blob",
    ...options,
    db,
  ]);
}
function fingerprint(db, ...options) {
  return createHash("sha256")
    .update(dump(db, "--no-create-info", ...options))
    .digest("hex");
}
function verify(db, marked) {
  const journal = sql(db, "SELECT kind,debit,credit,amount FROM Journal");
  const funds = sql(db, "SELECT cash,advances,inventory,deposits FROM Fund");
  assert.equal(funds.length, 1);
  checkLedger(journal, funds[0]);
  assert.deepEqual(sql(db, "SELECT onHand,reserved FROM Batch"), [["10", "0"]]);
  assert.deepEqual(sql(db, "SELECT eventRevision FROM CampusPost WHERE id='event'"), [["3"]]);
  assert.deepEqual(
    sql(db, "SELECT accountId,cooperativeId,postId FROM CampusReplyRead"),
    marked ? [["learner-b", "campus", "reply"]] : [],
  );
  checkBookmarks(
    sql(
      db,
      "SELECT accountId,postId,seenEventRevision,needsReview FROM CampusBookmark ORDER BY accountId,postId",
    ),
    marked,
  );
}

async function drill() {
  console.log("Starting an isolated MySQL container for the recovery drill.");
  const id = run(
    "docker",
    [
      "run",
      "--detach",
      "--rm",
      "--pull=never",
      "--tmpfs",
      "/var/lib/mysql:rw",
      "--publish",
      "127.0.0.1::3306",
      "-e",
      "MYSQL_ROOT_PASSWORD",
      "-e",
      "MYSQL_PASSWORD",
      "-e",
      "MYSQL_USER=soko",
      "-e",
      `MYSQL_DATABASE=${source}`,
      image,
      "--default-time-zone=+00:00",
    ],
    {
      env: {
        ...process.env,
        MYSQL_ROOT_PASSWORD: randomBytes(24).toString("hex"),
        MYSQL_PASSWORD: password,
      },
    },
  )
    .toString()
    .trim();
  assert.match(id, /^[0-9a-f]{64}$/);
  container = id;
  const address = run("docker", ["port", container, "3306/tcp"]).toString().trim();
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  const port = address.split(":")[1];
  for (let i = 0; i < 60; i++) {
    // The entrypoint's temporary bootstrap server does not listen on TCP.
    try {
      inside(["mysql", "--protocol=tcp", "-h127.0.0.1", "-uroot", source, "-e", "SELECT 1"]);
      break;
    } catch {
      if (i === 59) throw Error("Disposable MySQL did not become ready");
      await sleep(1000);
    }
  }
  // Reuse the real migration runner and market fixture in their own working
  // directory. The repository's .env and actual integration DB stay untouched.
  for (const file of [
    "package.json",
    "jest.config.json",
    "scripts/config.js",
    "scripts/database.js",
    "tests/integration/environment.js",
    "tests/integration/workflows.test.js",
    "prisma/schema.prisma",
    "prisma/migrations/migration_lock.toml",
  ]) {
    cpSync(file, join(work, file));
  }
  symlinkSync(resolve("node_modules"), join(work, "node_modules"), "dir");
  writeFileSync(
    join(work, ".env"),
    `MYSQL_PASSWORD=${password}\nMYSQL_PORT=${port}\nAPI_PORT=3101\nWEB_PORT=3100\n`,
    { mode: 0o600 },
  );
  const migrations = readdirSync("prisma/migrations")
    .filter((name) => /^\d+_/.test(name))
    .sort();
  const boundary = migrations.indexOf(target);
  assert.equal(migrations[boundary - 1], "202612270002_study_courses");
  function stage(names) {
    for (const name of names)
      cpSync(join("prisma/migrations", name), join(work, "prisma/migrations", name), {
        recursive: true,
      });
    node("scripts/database.js", "integration", "migrate");
  }
  stage(migrations.slice(0, boundary));
  assert.deepEqual(sql(source, "SHOW COLUMNS FROM CampusBookmark LIKE 'needsReview'"), []);
  node(
    "--experimental-vm-modules",
    "node_modules/jest/bin/jest.js",
    "--runInBand",
    "--runTestsByPath",
    "tests/integration/workflows.test.js",
  );
  console.log("Seeding fictional board records before the upgrade.");
  sql(
    source,
    `
    INSERT INTO Cooperative(id) VALUES ('campus');
    INSERT INTO Account(id,username,passwordHash) VALUES
      ('learner-a','learner-a','disabled'),('learner-b','learner-b','disabled');
    INSERT INTO Membership(accountId,cooperativeId,boardVerified) VALUES
      ('learner-a','campus',1),('learner-b','campus',1);
    INSERT INTO RoleGrant(accountId,cooperativeId,role) VALUES
      ('learner-a','campus','BUYER'),('learner-b','campus','BUYER');
    INSERT INTO CampusPost(id,cooperativeId,authorId,topic,message,cardAnswer,courseCode)
      VALUES ('card','campus','learner-b','Study','Queue order?','FIFO','CSC101');
    INSERT INTO CampusPost(id,cooperativeId,authorId,topic,message,eventAt,eventRevision)
      VALUES ('event','campus','learner-b','Events','Revision group','2030-01-01 12:00:00',3);
    INSERT INTO CampusPost(id,cooperativeId,authorId,topic,message,parentId)
      VALUES ('reply','campus','learner-a','Events','Which room?','event');
    INSERT INTO CampusBookmark(accountId,cooperativeId,postId,seenEventRevision) VALUES
      ('learner-a','campus','card',0),('learner-b','campus','card',0),('learner-a','campus','event',2);
    INSERT INTO CampusReport(postId,reporterId,cooperativeId,category)
      VALUES ('event','learner-a','campus','Other');`,
  );
  const stable = () =>
    fingerprint(
      source,
      `--ignore-table=${source}.CampusBookmark`,
      `--ignore-table=${source}.CampusReplyRead`,
      `--ignore-table=${source}._prisma_migrations`,
    );
  const before = stable();
  stage(migrations.slice(boundary));
  node("scripts/database.js", "integration", "check");
  assert.equal(stable(), before, "Existing non-bookmark records changed on upgrade");
  verify(source, false);
  console.log("Populated upgrade passed. Three bookmarks preserved with no review marks.");
  sql(
    source,
    `UPDATE CampusBookmark SET needsReview=1 WHERE accountId='learner-a' AND postId='card';
     INSERT INTO CampusReplyRead(accountId,cooperativeId,postId) VALUES ('learner-b','campus','reply');`,
  );
  verify(source, true);

  // This small fixture is quiescent. Keep the dump in memory, never in CI artifacts.
  console.log("Testing logical backup and separate-schema restore.");
  const backup = dump(source);
  sql(source, `CREATE DATABASE ${restored}`);
  sql(restored, backup);
  const tables = sql(source, "SHOW TABLES").flat();
  assert.deepEqual(sql(restored, "SHOW TABLES").flat(), tables);
  const counts = tables
    .map((name) => {
      assert.match(name, /^[A-Za-z0-9_]+$/);
      return `SELECT COUNT(*) FROM \`${name}\``;
    })
    .join(";\n");
  const expected = sql(source, counts);
  assert.equal(expected.length, tables.length);
  assert.deepEqual(sql(restored, counts), expected);
  assert.equal(fingerprint(restored), fingerprint(source), "Restored data differs");
  verify(restored, true);
  console.log(
    `Restored ${tables.length} tables. Row counts, data, private marks and A–E ledger checks passed.`,
  );
}
try {
  await drill();
} finally {
  try {
    if (container) run("docker", ["rm", "--force", container]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
