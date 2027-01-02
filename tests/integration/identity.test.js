import { jest } from "@jest/globals";
import "./environment.js";
import request from "supertest";
import { createApi } from "../support/api.js";
import { accounts, digest, fixtures, Role, database, manage, token, hashPassword } from "@soko/db";
jest.setTimeout(60000);
const password = token(),
  prefix = "test-" + token().slice(0, 8);
let api;
beforeAll(async () => {
  process.env.WEB_PORT = "3100";
  api = await createApi();
});
afterAll(async () => {
  await api.app.close();
  await database.$disconnect();
});
const path = "/api/v1/identity";
function client() {
  const http = request.agent(api.app.getHttpServer());
  async function command(body, status = 200) {
    const me = await http.get(path).expect(200).expect("Cache-Control", "no-store");
    return http
      .post(path)
      .set("Origin", "http://127.0.0.1:3100")
      .set("X-CSRF", me.body.csrf)
      .send(body)
      .expect(status);
  }
  return {
    http,
    command,
    login: (username, secret = password, status = 200) =>
      command({ action: "login", username, password: secret }, status),
  };
}
test("visitor, all grants, cross-cooperative and forged role requests", async () => {
  const guest = client();
  for (const role of Object.values(Role))
    await guest.http.get(path + "/campus/" + role).expect(401);
  await guest.http.post(path).send({ action: "logout" }).expect(403);
  const csrf = (await guest.http.get(path)).body.csrf;
  await guest.http
    .post(path)
    .set("Origin", "https://wrong.invalid")
    .set("X-CSRF", csrf)
    .send({ action: "logout" })
    .expect(403);
  await guest.command({ action: "login", username: "buyer", password, role: "STAFF" }, 400);
  for (const role of Object.values(Role)) {
    const username = prefix + role.toLowerCase();
    await manage("operator", "create", username, [role], password);
    const actor = client();
    await actor.login(username);
    for (const grant of Object.values(Role))
      await actor.http.get(path + "/campus/" + grant).expect(grant === role ? 200 : 403);
    await actor.http.get(path + "/other/" + role).expect(403);
    await actor.http.get(path + "/campus/ADMIN").expect(403);
    await actor.command({ action: "logout" });
    await actor.http.get(path + "/campus/" + role).expect(401);
  }
  const username = prefix + "other";
  await database.account.create({
    data: {
      username,
      passwordHash: await hashPassword(password),
      memberships: {
        create: {
          cooperative: { connectOrCreate: { where: { id: "other" }, create: { id: "other" } } },
          grants: { create: { role: "STAFF" } },
        },
      },
    },
  });
  await guest.login(username, password, 401);
});
test("revocation, expiry, recovery and independent grants", async () => {
  const name = prefix + "multi",
    changed = token(),
    actor = client(),
    second = client();
  await manage("operator", "create", name, ["MEMBER", "BUYER"], password);
  await actor.login(name);
  await second.login(name);
  const scope = (await actor.http.get(path).expect(200)).body.deviceScope;
  expect(scope).toMatch(/^[a-f0-9]{64}$/);
  expect((await second.http.get(path).expect(200)).body.deviceScope).toBe(scope);
  const allowed = (role, status) => actor.http.get(path + "/campus/" + role).expect(status);
  await allowed("MEMBER", 200);
  await allowed("BUYER", 200);
  await allowed("STAFF", 403);
  await actor.command({ action: "password", password: token(), newPassword: changed }, 401);
  await actor.command({ action: "password", password, newPassword: changed });
  await allowed("MEMBER", 401);
  await second.http.get(path + "/campus/MEMBER").expect(401);
  expect((await second.http.get(path).expect(200)).body).not.toHaveProperty("deviceScope");
  await actor.login(name, changed);
  expect((await actor.http.get(path).expect(200)).body.deviceScope).toBe(scope);
  await manage("operator", "recover", name, [], password);
  await allowed("MEMBER", 401);
  await actor.login(name);
  await manage("operator", "roles", name, ["FARMER"]);
  await allowed("MEMBER", 401);
  await actor.login(name);
  await allowed("FARMER", 200);
  await allowed("MEMBER", 403);
  await manage("operator", "suspend", name);
  await allowed("FARMER", 401);
  await actor.login(name, password, 401);
  await manage("operator", "resume", name);
  expect(await database.identityAudit.count({ where: { subject: name } })).toBe(6);
});
test("expired sessions and throttling", async () => {
  const name = prefix + "expire",
    actor = client();
  await manage("operator", "create", name, ["STAFF"], password);
  await actor.login(name);
  await database.session.updateMany({
    where: { account: { username: name } },
    data: { expiresAt: new Date(0) },
  });
  await actor.http.get(path + "/campus/STAFF").expect(401);
  for (let i = 0; i < 5; i++) await actor.login(name, token(), 401);
  await actor.login(name, password, 429);
});
test("demo includes only market and shop accounts", () => {
  expect(fixtures).toEqual({ buyer: ["BUYER"], staff: ["STAFF"], treasurer: ["TREASURER"] });
});
test("public registration grants only buyer access and preserves existing credentials", async () => {
  const guest = client();
  const username = prefix + "new";
  const body = { action: "signup", username, password };
  await guest.http.post(path).send(body).expect(403);
  await guest.command({ ...body, role: "STAFF" }, 400);
  await guest.command({ ...body, password: "short" }, 400);
  await guest.command({ ...body, username: "Bad name" }, 400);
  await guest.command({ ...body, username: "treasurer" }, 409);
  await guest.command(body);
  await guest.command({ ...body, password: token() }, 409);
  await guest.login(username);
  await guest.http.get(path + "/campus/BUYER").expect(200);
  await guest.http.get(path + "/campus/STAFF").expect(403);
  await guest.http.get(path + "/campus/TREASURER").expect(403);
  await guest.command({ ...body, username: prefix + "other" }, 409);
  await guest.command({ action: "logout" });
});
test("credential change is bound to the session owner before the account lookup", async () => {
  const username = prefix + "own",
    other = prefix + "target";
  await manage("tests", "create", username, ["STAFF"], password);
  await manage("tests", "create", other, ["BUYER"], password);
  const raw = token();
  const account = await database.account.findUniqueOrThrow({ where: { username } });
  const target = await database.account.findUniqueOrThrow({ where: { username: other } });
  await database.session.create({
    data: { digest: digest(raw), accountId: account.id, expiresAt: new Date(Date.now() + 60000) },
  });
  const lookup = jest.spyOn(database.account, "findUnique");
  try {
    expect(await accounts.change(target.id, raw, password, token())).toBe("SIGN_IN");
    expect(lookup).not.toHaveBeenCalled();
  } finally {
    lookup.mockRestore();
  }
  await request(api.app.getHttpServer())
    .get(path + "/campus/STAFF")
    .set("Cookie", "soko=" + raw + "; soko=" + token())
    .expect(401);
  const result = await database.account.findUniqueOrThrow({ where: { id: target.id } });
  expect(result.passwordHash === target.passwordHash).toBe(true);
});

test("campus board scopes posts, retries and moderation to authenticated roles", async () => {
  const board = "/api/v1/board";
  const student = client(),
    peer = client(),
    moderator = client();
  await student.http.get(board).expect(401);
  for (const [actor, name, role] of [
    [student, "first", "BUYER"],
    [peer, "second", "BUYER"],
    [moderator, "reviewer", "STAFF"],
  ]) {
    await manage("operator", "create", prefix + name, [role], password);
    await actor.login(prefix + name);
  }
  async function write(actor, body, status = 200) {
    const me = await actor.http.get(path).expect(200);
    return actor.http
      .post(board)
      .set("Origin", "http://127.0.0.1:3100")
      .set("X-CSRF", me.body.csrf)
      .send({ key: crypto.randomUUID(), ...body })
      .expect(status);
  }
  const post = {
    action: "publish",
    key: crypto.randomUUID(),
    topic: "Study",
    message: "Revision group",
  };
  await student.http.post(board).send(post).expect(403);
  await write(student, { ...post, authorId: "other" }, 400);
  const { id } = (await write(student, post)).body;
  expect((await write(student, post)).body.id).toBe(id);
  await write(student, { ...post, message: "changed" }, 409);
  expect((await peer.http.get(board).expect(200)).body.items).toContainEqual(
    expect.objectContaining({ id, mine: false }),
  );
  const discussion = board + "?thread=" + id;
  await student.http.get(board + "?thread=bad").expect(400);
  await moderator.http.get(discussion + "&review=1").expect(400);
  const reply = {
    action: "reply",
    parentId: id,
    key: crypto.randomUUID(),
    message: "Meet in the library",
  };
  await write(peer, { ...reply, topic: "Gigs" }, 400);
  const child = (await write(peer, reply)).body.id;
  expect((await write(peer, reply)).body.id).toBe(child);
  await write(student, { action: "reply", parentId: child, message: "Nested" }, 404);
  await write(student, { action: "withdraw", id: child }, 404);
  const read = async () => (await peer.http.get(discussion).expect(200)).body.items;
  expect(await read()).toEqual([
    expect.objectContaining({ id, parentId: null }),
    expect.objectContaining({
      id: child,
      parentId: id,
      mine: true,
      topic: "Study",
      message: reply.message,
    }),
  ]);
  await write(student, { action: "report", id: child, category: "Spam" });
  expect((await read()).map((p) => p.id)).toEqual([id, child]);
  await write(moderator, { action: "restore", id: child, reason: "Relevant reply" });
  await write(peer, { action: "withdraw", id }, 404);
  await write(peer, { action: "report", id, category: "Scam" });
  expect((await read()).map((p) => p.id)).toEqual([id, child]);
  expect((await moderator.http.get(board + "?review=1")).body.items.some((p) => p.id === id)).toBe(
    true,
  );
  await write(moderator, { action: "remove", id, reason: "Suspicious offer" });
  expect(await read()).toEqual([]);
  expect((await peer.http.get(board)).body.items.some((p) => p.id === child)).toBe(false);
  await write(peer, { action: "reply", parentId: id, message: "Hidden" }, 404);
  await peer.http.get(board + "?review=1").expect(403);
  await write(peer, { action: "restore", id, reason: "Not staff" }, 403);
  expect((await student.http.get(board)).body.items.some((p) => p.id === id)).toBe(false);
  await write(student, { action: "appeal", id, reason: "Study group, no fee" });
  const secondModerator = client();
  await manage("operator", "create", prefix + "appeals", ["STAFF"], password);
  await secondModerator.login(prefix + "appeals");
  await write(secondModerator, { action: "reinstate", id, reason: "No fee" });
  expect((await read()).map((p) => p.id)).toEqual([id, child]);
  // Same timestamps exercise the compound key when a thread exceeds a page.
  const author = await database.account.findUniqueOrThrow({
    where: { username: prefix + "second" },
  });
  await database.campusPost.createMany({
    data: Array.from({ length: 21 }, (_, i) => ({
      id: crypto.randomUUID(),
      cooperativeId: "campus",
      authorId: author.id,
      parentId: id,
      createdAt: new Date("2026-01-01T12:00:00Z"),
      message: "reply " + i,
      topic: "Study",
    })),
  });
  const first = (await peer.http.get(discussion).expect(200)).body;
  expect(first.items[0].id).toBe(id);
  expect(first.items).toHaveLength(20);
  const last = (await peer.http.get(discussion + "&cursor=" + first.next).expect(200)).body;
  expect(last.next).toBeNull();
  expect(last.items).toHaveLength(3);
  expect(new Set([...first.items, ...last.items].map((p) => p.id)).size).toBe(23);
  await write(student, { action: "withdraw", id });
  expect(await read()).toEqual([]);
  await write(peer, { action: "reply", parentId: id, message: "Removed" }, 404);
});
