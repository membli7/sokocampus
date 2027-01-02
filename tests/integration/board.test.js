import "./environment.js";
import { availableParallelism, cpus } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { database, digest, manage, token } from "@soko/db";
import request from "supertest";
import { createApi } from "../support/api.js";

const board = "/api/v1/board";
const uuid = () => crypto.randomUUID();
let api;
beforeAll(async () => {
  api = await createApi();
});
afterAll(async () => {
  await api.app.close();
  await database.$disconnect();
});

// Independent cookie jars and sessions, including parallel sessions of one account.
async function session(account, server = api) {
  const raw = token();
  await database.session.create({
    data: { accountId: account.id, digest: digest(raw), expiresAt: new Date(Date.now() + 300000) },
  });
  const http = request.agent(server.app.getHttpServer());
  const cookie = "soko=" + raw;
  const {
    body: { csrf },
  } = await http.get("/api/v1/identity").set("Cookie", cookie).expect(200);
  return {
    account,
    get: (query = "") => http.get(board + query).set("Cookie", cookie),
    send: (body) =>
      http
        .post(board)
        .set("Cookie", cookie)
        .set("Origin", "http://127.0.0.1:3100")
        .set("X-CSRF", csrf)
        .send({ key: uuid(), ...body }),
  };
}
async function actor(roles = ["BUYER"], server = api) {
  const account = await database.account.create({
    data: {
      username: "case-" + token().slice(0, 16),
      passwordHash: "disabled",
      memberships: {
        create: {
          cooperative: { connectOrCreate: { where: { id: "campus" }, create: { id: "campus" } } },
          grants: { create: roles.map((role) => ({ role })) },
        },
      },
    },
  });
  return session(account, server);
}
const publish = (message = "Maths revision") => ({ action: "publish", topic: "Study", message });
const report = (id) => ({ action: "report", category: "Scam", id });
const decision = (action, id, reason = "Reviewed the offer") => ({ action, id, reason });
async function post(user, body = publish()) {
  return (await user.send(body).expect(200)).body.id;
}
async function items(user, query = "") {
  return (await user.get(query).expect(200).expect("Cache-Control", "no-store")).body.items;
}
const thread = (id) => "?thread=" + id;
const outcomes = async (...requests) => (await Promise.all(requests)).map((r) => r.status).sort();

test("deduplicates and throttles reports across sessions independently of publishing", async () => {
  const author = await actor(),
    first = await actor(),
    second = await session(first.account),
    peer = await actor(),
    staff = await actor(["STAFF"]);
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(await post(author));
  const [id, b, c, d] = ids;
  await author.send(report(id)).expect(404);
  await first.send({ ...report(id), reporterId: peer.account.id }).expect(400);
  await first.send({ ...report(id), category: "" }).expect(400);
  const command = { ...report(id), key: uuid() };
  expect(await outcomes(first.send(command), second.send(command))).toEqual([200, 200]);
  await first.send({ ...command, category: "Safety" }).expect(409);
  await first.send(report(id)).expect(409);
  await peer.send(report(id)).expect(200);
  expect(await items(staff, "?review=1")).toContainEqual(
    expect.objectContaining({ id, reportCount: 2, categories: "Scam" }),
  );
  const [ordinary] = await items(peer, thread(id));
  expect(ordinary.id).toBe(id);
  for (const key of ["reportCount", "categories", "reason", "reporterId", "state"])
    expect(ordinary).not.toHaveProperty(key);
  await staff.send(decision("restore", id)).expect(200);
  await first.send(report(id)).expect(409);
  expect(await database.campusReport.count({ where: { postId: id, closedAt: null } })).toBe(0);
  await first.send(report(b)).expect(200);
  expect(await outcomes(first.send(report(c)), second.send(report(d)))).toEqual([200, 429]);
  await first.send(command).expect(200);
  expect(await database.campusReport.count({ where: { reporterId: first.account.id } })).toBe(3);
  await first.send(publish()).expect(200);
  await database.campusReport.updateMany({
    where: { reporterId: first.account.id },
    data: { createdAt: new Date(Date.now() - 601000) },
  });
  await first.send(report(ids[4])).expect(200);
  await author.send(publish()).expect(429);
});

test("block prevents feed, thread, report and reply access both ways, including indirect replies", async () => {
  const owner = await actor(),
    peer = await actor(),
    other = await actor();
  const root = await post(owner),
    theirs = await post(peer);
  const child = await post(other, { action: "reply", parentId: root, message: "Meet at noon" });
  const reply = await post(owner, { action: "reply", parentId: theirs, message: "At the library" });
  await owner.send({ action: "block", id: root }).expect(404);
  const block = await post(peer, { action: "block", id: root });
  expect(await items(peer, thread(root))).toEqual([]);
  expect((await items(peer)).some((p) => [child, root, reply].includes(p.id))).toBe(false);
  expect(await items(owner, thread(theirs))).toEqual([]);
  expect((await items(other, thread(root))).map((p) => p.id)).toEqual([root, child]);
  for (const [user, id] of [
    [peer, root],
    [owner, theirs],
    [peer, child],
    [peer, reply],
  ]) {
    await user.send(report(id)).expect(404);
    await user.send({ action: "reply", parentId: id, message: "hidden" }).expect(404);
  }
  expect(await items(peer, "?view=blocked")).toEqual([
    { id: block, author: owner.account.username },
  ]);
  expect(await items(owner, "?view=blocked")).toEqual([]);
  await owner.send({ action: "unblock", id: block }).expect(404);
  await peer.send({ action: "unblock", id: block }).expect(200);
  expect(await items(peer, thread(root))).toHaveLength(2);
});

test("only independent staff decide reports and appeals, with private ordered audit and one final outcome", async () => {
  const author = await actor(["BUYER", "STAFF"]),
    peer = await actor(["BUYER", "STAFF"]),
    outsider = await actor(),
    mod = await actor(["STAFF"]),
    reviewer = await actor(["STAFF"]);
  const id = await post(author);
  await outsider.get("?view=audit").expect(403);
  await outsider.get("?review=1").expect(403);
  await mod.get("?view=blocked").expect(403);
  await mod.get("?review=1&view=audit").expect(400);
  await mod.send(decision("remove", id)).expect(409);
  await peer.send(report(id)).expect(200);
  await author.send(decision("remove", id)).expect(404);
  await peer.send(decision("restore", id)).expect(403);
  await mod.send(decision("remove", id, "   ")).expect(400);
  const remove = { ...decision("remove", id, "False offer"), key: uuid() };
  await mod.send(remove).expect(200);
  await mod.send(remove).expect(200);
  await reviewer.send(decision("restore", id)).expect(409);
  expect(await items(outsider, thread(id))).toEqual([]);
  expect(await items(outsider, "?view=decisions")).toEqual([]);
  expect(await items(author, "?view=decisions")).toContainEqual(
    expect.objectContaining({ id, state: "HIDDEN", reason: "False offer" }),
  );
  const appeal = decision("appeal", id, "No payment involved");
  await outsider.send(appeal).expect(404);
  await author.send(appeal).expect(200);
  await author.send(appeal).expect(409);
  await mod.send(decision("reinstate", id)).expect(403);
  expect(await items(reviewer, "?review=1")).toContainEqual(
    expect.objectContaining({ id, appeal: appeal.reason }),
  );
  const another = await actor(["STAFF"]);
  expect(
    await outcomes(reviewer.send(decision("uphold", id)), another.send(decision("uphold", id))),
  ).toEqual([200, 409]);
  await author.send(appeal).expect(409);
  const audit = (await items(mod, "?view=audit")).filter((e) => e.postId === id);
  expect(audit.map((e) => [e.action, e.previous, e.outcome])).toEqual([
    ["uphold", "APPEALED", "UPHELD"],
    ["appeal", "HIDDEN", "APPEALED"],
    ["remove", "VISIBLE", "HIDDEN"],
  ]);
  expect(audit[2]).toMatchObject({ actor: mod.account.username, reason: remove.reason });
  await author.send({ action: "withdraw", id }).expect(200);
  expect(await database.campusPost.findUnique({ where: { id } })).toMatchObject({
    state: "REMOVED",
    message: "",
  });
  await reviewer.send(decision("reinstate", id)).expect(409);
});

test("verified mode requires trusted campus verification, revokes sessions and filters old threads", async () => {
  const previous = process.env.SOKO_BOARD_ACCESS;
  process.env.SOKO_BOARD_ACCESS = "verified";
  const strict = await createApi();
  if (previous === undefined) delete process.env.SOKO_BOARD_ACCESS;
  else process.env.SOKO_BOARD_ACCESS = previous;
  try {
    const owner = await actor(),
      unverified = await actor(["BUYER"], strict);
    const legacy = await post(owner);
    await unverified.get().expect(403);
    await unverified.get("?view=saved").expect(403);
    await unverified.get("?view=openGigs").expect(403);
    await unverified.get("?view=gigSummary").expect(403);
    await unverified.send({ action: "markApplied", id: legacy }).expect(403);
    await unverified.get("?view=replies").expect(403);
    const mixed = await actor(["BUYER", "STAFF"], strict);
    await mixed.get("?view=replies").expect(403);
    await mixed.get("?view=unreadReplies").expect(403);
    await mixed.get("?view=mentions").expect(403);
    await mixed.get("?view=activity").expect(403);
    await mixed.get("?view=activityTopics").expect(403);
    await unverified.get("?view=activityTopics").expect(403);
    await mixed.get("?view=activity&topic=Study").expect(403);
    await unverified.get("?view=unreadMentions").expect(403);
    await unverified.send({ action: "readMention", id: legacy }).expect(403);
    await mixed.get("?view=appliedGigs").expect(403);
    await mixed.get("?view=gigSummary").expect(403);
    await mixed.get("?view=savedUpcoming").expect(403);
    await unverified.get("?view=savedUpcoming").expect(403);
    await unverified.send({ action: "readReply", id: legacy }).expect(403);
    await unverified.get("?view=mine").expect(403);
    await mixed.get("?view=mine&topic=Gigs").expect(403);
    await unverified.get("?view=savedCards").expect(403);
    await mixed.get("?view=reviewCards").expect(403);
    await mixed.get("?view=cardCourses").expect(403);
    await unverified.get("?view=cardCourses").expect(403);
    await unverified.send({ action: "markCard", id: legacy }).expect(403);
    await unverified.send({ ...publish(), cardAnswer: "Example" }).expect(403);
    await unverified.get("?view=eventUpdates").expect(403);
    await unverified.get("?topic=Study").expect(403);
    await unverified.send({ action: "closeListing", id: legacy }).expect(403);
    await unverified.send({ action: "readEvent", id: legacy, eventRevision: 1 }).expect(403);
    await unverified.send({ action: "save", id: legacy }).expect(403);
    await unverified.send(publish()).expect(403);
    await unverified.send({ ...publish(), boardVerified: true }).expect(400);
    await unverified.send(report(legacy)).expect(403);
    await manage("registrar", "verify-board", unverified.account.username);
    await unverified.get().expect(401);
    const student = await session(unverified.account, strict);
    expect(await items(student, thread(legacy))).toEqual([]);
    const olderCard = await post(owner, {
      ...publish(),
      cardAnswer: "Example",
      courseCode: "CSC101",
    });
    const openReader = await session(student.account);
    await openReader.send({ action: "save", id: olderCard }).expect(200);
    expect(await items(openReader, "?view=cardCourses")).toHaveLength(1);
    expect(await items(student, "?view=cardCourses")).toEqual([]);
    await student.send(report(legacy)).expect(404);
    await student.send({ action: "save", id: legacy }).expect(404);
    await student.send({ action: "reply", parentId: legacy, message: "Hi" }).expect(404);
    const id = await post(student, publish("@" + owner.account.username + " study group"));
    expect(await database.campusMention.count({ where: { postId: id } })).toBe(0);
    expect(await items(student, thread(id))).toHaveLength(1);
    const hidden = await post(owner, {
      action: "reply",
      parentId: id,
      message: "@" + student.account.username + " Unverified response",
    });
    expect(await items(student, "?view=mentions")).toEqual([]);
    await student.send({ action: "readMention", id: hidden }).expect(404);
    expect(await items(student, "?view=replies")).toEqual([]);
    await manage("registrar", "unverify-board", student.account.username);
    await student.get().expect(401);
    const revoked = await session(student.account, strict);
    await revoked.get().expect(403);
    expect(
      await database.identityAudit.count({ where: { subject: student.account.username } }),
    ).toBe(2);
  } finally {
    await strict.app.close();
  }
});

test("legacy flags stay quarantined and a foreign cooperative never enters campus queues", async () => {
  const staff = await actor(["STAFF"]),
    writer = await actor(),
    peer = await actor();
  const foreign = "other-" + token().slice(0, 10);
  await database.membership.create({
    data: {
      account: { connect: { id: writer.account.id } },
      cooperative: { create: { id: foreign } },
      active: true,
      boardVerified: true,
    },
  });
  const [legacy, away, hidden] = [uuid(), uuid(), uuid()];
  await database.campusPost.createMany({
    data: [
      { id: legacy, cooperativeId: "campus", state: "FLAGGED" },
      { id: away, cooperativeId: foreign, state: "VISIBLE" },
      { id: hidden, cooperativeId: foreign, state: "FLAGGED" },
    ].map((p) => ({ ...p, authorId: writer.account.id, message: "Old workshop", topic: "Study" })),
  });
  expect(await items(peer, thread(legacy))).toEqual([]);
  expect(await items(peer, thread(away))).toEqual([]);
  await peer.send(report(away)).expect(404);
  await peer.send({ action: "save", id: away }).expect(404);
  await peer.send({ action: "block", id: away }).expect(404);
  await staff.send(decision("remove", hidden)).expect(404);
  const queue = await items(staff, "?review=1");
  expect(queue.some((p) => p.id === hidden)).toBe(false);
  expect(queue).toContainEqual(
    expect.objectContaining({ id: legacy, state: "FLAGGED", reportCount: 0 }),
  );
  await staff.send(decision("restore", legacy)).expect(200);
  expect(await items(peer, thread(legacy))).toHaveLength(1);
  await manage("registrar", "suspend", writer.account.username);
  expect(await items(peer, thread(legacy))).toEqual([]);
  await peer.send(report(legacy)).expect(404);
});

test("staff can page audit entries with tied timestamps without exposing withdrawn text", async () => {
  const staff = await actor(["STAFF"]),
    writer = await actor();
  const ids = Array.from({ length: 22 }, uuid);
  await database.campusPost.createMany({
    data: ids.map((id) => ({
      id,
      cooperativeId: "campus",
      authorId: writer.account.id,
      topic: "Study",
      message: "Private draft",
      state: "REMOVED",
    })),
  });
  await database.campusAction.createMany({
    data: ids.map((postId) => ({
      id: uuid(),
      cooperativeId: "campus",
      actorId: writer.account.id,
      postId,
      action: "withdraw",
      reason: "Withdrawn by author",
      previous: "VISIBLE",
      outcome: "REMOVED",
      createdAt: new Date("2026-12-20T09:00:00Z"),
    })),
  });
  const first = (await staff.get("?view=audit").expect(200)).body;
  expect(first.items).toHaveLength(20);
  const second = await items(staff, "?view=audit&cursor=" + first.next);
  const rows = [...first.items, ...second].slice(0, 22);
  expect(new Set(rows.map((e) => e.postId))).toEqual(new Set(ids));
  expect(JSON.stringify(rows)).not.toContain("Private draft");
});

test("bookmarks follow the viewer across sessions and never override moderation or a block", async () => {
  const owner = await actor(),
    reader = await actor(),
    second = await session(reader.account),
    peer = await actor(),
    staff = await actor(["STAFF"]);
  const id = await post(owner),
    child = await post(peer, { action: "reply", parentId: id, message: "See you there" });
  const save = { action: "save", id },
    query = "?view=saved";
  await staff.get(query).expect(403);
  await staff.send(save).expect(403);
  await reader.get(query + "&thread=" + id).expect(400);
  await reader.send({ ...save, accountId: peer.account.id }).expect(400);
  expect(await outcomes(reader.send(save), second.send(save))).toEqual([200, 200]);
  const [saved] = await items(second, query);
  expect(saved).toMatchObject({ id, saved: true });
  for (const field of ["reason", "state", "reportCount", "accountId"])
    expect(saved).not.toHaveProperty(field);
  expect(await items(owner, query)).toEqual([]);
  expect((await items(owner, thread(id)))[0].saved).toBe(false);
  await peer.send({ action: "unsave", id }).expect(200);
  await reader.send({ action: "save", id: child }).expect(200);
  expect(await items(second, query)).toHaveLength(2);
  const block = await post(owner, { action: "block", id: await post(reader) });
  expect(await items(second, query)).toEqual([]);
  await reader.send({ action: "save", id: child }).expect(404);
  await owner.send({ action: "unblock", id: block }).expect(200);
  expect(await items(second, query)).toHaveLength(2);
  await peer.send(report(id)).expect(200);
  await staff.send(decision("remove", id)).expect(200);
  expect(await items(reader, query)).toEqual([]);
  await reader.send(save).expect(404);
  await reader.send({ action: "clearSaved", accountId: peer.account.id }).expect(400);
  await second.send({ action: "clearSaved" }).expect(200);
  expect(await database.campusBookmark.count({ where: { accountId: reader.account.id } })).toBe(0);
});

test("saved posts page without duplicates and clearing one account leaves another intact", async () => {
  const owner = await actor(),
    reader = await actor(),
    peer = await actor();
  const ids = Array.from({ length: 22 }, uuid);
  await database.campusPost.createMany({
    data: ids.map((id) => ({
      id,
      authorId: owner.account.id,
      cooperativeId: "campus",
      topic: "Gigs",
      message: "Tutoring",
      createdAt: new Date("2026-12-22T10:00:00Z"),
    })),
  });
  await database.campusBookmark.createMany({
    data: ids.map((postId) => ({ postId, accountId: reader.account.id, cooperativeId: "campus" })),
  });
  await peer.send({ action: "save", id: ids[0] }).expect(200);
  const query = "?view=saved";
  const first = (await reader.get(query).expect(200)).body;
  expect(first.items).toHaveLength(20);
  const last = await items(reader, query + "&cursor=" + first.next);
  expect(last).toHaveLength(2);
  expect(new Set([...first.items, ...last].map((p) => p.id))).toEqual(new Set(ids));
  const open = "?view=openGigs";
  const gigs = (await reader.get(open).expect(200)).body;
  expect(gigs.next).toBe(first.next);
  expect((await items(reader, open + "&cursor=" + gigs.next)).map((p) => p.id)).toEqual(
    last.map((p) => p.id),
  );
  await reader.send({ action: "markApplied", id: last[1].id }).expect(200);
  expect(await items(reader, "?view=appliedGigs")).toEqual([
    expect.objectContaining({ id: last[1].id }),
  ]);
  expect(await items(reader, open + "&cursor=" + gigs.next)).toHaveLength(1);
  await reader.send({ action: "clearSaved" }).expect(200);
  expect(await items(reader, "?view=appliedGigs")).toEqual([]);
  expect(await items(reader, query)).toEqual([]);
  expect(await items(peer, query)).toHaveLength(1);
  await peer.send({ action: "unsave", id: ids[0] }).expect(200);
  expect(await items(peer, query)).toEqual([]);
});

test("upcoming activities enforce time, scope, visibility and replay across accounts", async () => {
  const author = await actor(),
    reader = await actor(),
    moderator = await actor(["STAFF"]);
  const future = (minutes) =>
    new Date((Math.floor(Date.now() / 60000) + minutes) * 60000)
      .toISOString()
      .replace(".000Z", "Z");
  const query = "?view=upcoming";
  const sessionPost = { ...publish(), topic: "Events", eventAt: future(90), key: uuid() };
  for (const eventAt of [future(-10), "2027-02-29T09:00:00Z", "2099-01-01T10:00:31Z", null]) {
    await author.send({ ...sessionPost, eventAt }).expect(400);
  }
  await author.send({ ...sessionPost, topic: "Exchange" }).expect(400);
  const later = await post(author, sessionPost);
  expect(await post(author, sessionPost)).toBe(later);
  await author.send({ ...sessionPost, eventAt: future(120) }).expect(409);
  const start = future(50);
  const sooner = await post(author, { ...publish(), eventAt: start });
  const normal = await post(author);
  await reader
    .send({ action: "reply", parentId: later, message: "Hi", eventAt: start })
    .expect(400);
  await reader.get(query + "&thread=" + later).expect(400);
  const ids = async () =>
    (await items(reader, query))
      .map((p) => p.id)
      .filter((id) => [normal, sooner, later].includes(id));
  expect(await ids()).toEqual([sooner, later]);
  expect((await items(reader, thread(sooner)))[0].eventAt).toBe(start);
  const block = await post(reader, { action: "block", id: later });
  expect(await ids()).toEqual([]);
  await reader.send({ action: "unblock", id: block }).expect(200);
  await reader.send(report(later)).expect(200);
  await moderator.send(decision("remove", later)).expect(200);
  expect(await ids()).toEqual([sooner]);
  await database.campusPost.update({
    where: { id: sooner },
    data: { eventAt: new Date("2020-01-01T12:00:00Z") },
  });
  expect(await ids()).toEqual([]);
  expect(await items(reader, thread(sooner))).toHaveLength(1);
  await author.send({ action: "withdraw", id: sooner }).expect(200);
  expect(
    (await database.campusPost.findUniqueOrThrow({ where: { id: sooner } })).eventAt,
  ).toBeNull();
});

test("activities with equal start times paginate exactly once in stable order", async () => {
  const author = await actor(),
    reader = await actor(),
    ids = Array.from({ length: 22 }, uuid).sort();
  const eventAt = new Date(Date.now() + 86400000);
  await database.campusPost.createMany({
    data: ids.map((id) => ({
      id,
      authorId: author.account.id,
      cooperativeId: "campus",
      topic: "Study",
      message: "Workshop",
      eventAt,
    })),
  });
  try {
    const query = "?view=upcoming";
    const first = (await reader.get(query).expect(200)).body;
    expect(first.items).toHaveLength(20);
    const second = await items(reader, query + "&cursor=" + first.next);
    expect([...first.items, ...second].map((p) => p.id).filter((id) => ids.includes(id))).toEqual(
      ids,
    );
    // Skip the first event to prove bookmark selection happens before LIMIT.
    await database.campusBookmark.createMany({
      data: ids
        .slice(1)
        .map((postId) => ({ accountId: reader.account.id, cooperativeId: "campus", postId })),
    });
    const schedule = "?view=savedUpcoming";
    const page = (await reader.get(schedule).expect(200)).body;
    expect(page.items.map((p) => p.id)).toEqual(ids.slice(1, 21));
    expect(page.next).toBe(ids[20]);
    expect((await items(reader, schedule + "&cursor=" + page.next)).map((p) => p.id)).toEqual(
      ids.slice(21),
    );
  } finally {
    await database.campusPost.deleteMany({
      where: { id: { in: ids }, authorId: author.account.id },
    });
  }
});

test("organiser edits are revision guarded, replayable and visible to readers who saved the event", async () => {
  const organiser = await actor(),
    other = await session(organiser.account),
    reader = await actor();
  const start = (minutes) =>
    new Date((Math.floor(Date.now() / 60000) + minutes) * 60000)
      .toISOString()
      .replace(".000Z", "Z");
  const original = start(60);
  const id = await post(organiser, { ...publish(), eventAt: original });
  await reader.send({ action: "save", id }).expect(200);
  const cancel = { action: "cancelEvent", id, eventRevision: 0 };
  const move = { ...cancel, action: "reschedule", eventAt: start(90) };
  await reader.send(move).expect(404);
  await reader.send(cancel).expect(404);
  await organiser.send({ ...cancel, authorId: reader.account.id }).expect(400);
  await organiser.send({ ...cancel, eventAt: start(100) }).expect(400);
  for (const eventRevision of [-1, 0.5, "0", undefined]) {
    await organiser.send({ ...move, eventRevision }).expect(400);
  }
  await organiser.send({ ...move, eventAt: "2030-02-31T12:00:00Z" }).expect(400);
  await organiser.send({ ...move, eventAt: start(-10) }).expect(409);
  await organiser.send({ ...move, eventAt: original }).expect(409);
  const a = { ...move, key: uuid() },
    b = { ...move, key: uuid(), eventAt: start(120) };
  expect(await outcomes(organiser.send(a), other.send(b))).toEqual([200, 409]);
  const [changed] = await items(reader, "?view=saved");
  expect(changed).toMatchObject({ id, eventRevision: 1 });
  expect([a.eventAt, b.eventAt]).toContain(changed.eventAt);
  const winner = changed.eventAt === a.eventAt ? a : b;
  await organiser.send(winner).expect(200);
  await organiser.send(cancel).expect(409);
  const stop = { ...cancel, key: uuid(), eventRevision: 1 };
  await other.send(stop).expect(200);
  await organiser.send(stop).expect(200);
  await organiser.send(winner).expect(200);
  await other.send({ ...move, eventRevision: 2, eventAt: start(200) }).expect(409);
  await organiser.send({ ...cancel, eventRevision: 2 }).expect(409);
  for (const query of [thread(id), "?view=saved"]) {
    expect((await items(reader, query))[0]).toMatchObject({
      id,
      eventRevision: 2,
      eventAt: winner.eventAt,
      cancelledAt: expect.any(String),
    });
  }
  expect((await items(reader, "?view=upcoming")).map((p) => p.id)).not.toContain(id);
});

test("event controls reject unscheduled posts, replies, started and moderated events", async () => {
  const author = await actor(),
    reader = await actor(),
    moderator = await actor(["STAFF"]);
  const cancel = (id) => author.send({ action: "cancelEvent", id, eventRevision: 0 });
  const normal = await post(author);
  const reply = await post(author, {
    action: "reply",
    parentId: normal,
    message: "Meet at the library",
  });
  await cancel(normal).expect(404);
  await cancel(reply).expect(404);
  const eventAt = new Date((Math.floor(Date.now() / 60000) + 60) * 60000)
    .toISOString()
    .replace(".000Z", "Z");
  const started = await post(author, { ...publish(), eventAt });
  await database.campusPost.update({
    where: { id: started },
    data: { eventAt: new Date("2020-01-01T12:00:00Z") },
  });
  await cancel(started).expect(409);
  const hidden = await post(author, { ...publish(), eventAt });
  await reader.send(report(hidden)).expect(200);
  await moderator.send(decision("remove", hidden)).expect(200);
  await cancel(hidden).expect(404);
});

test("saved changes are private across accounts and stale acknowledgements cannot hide a cancellation", async () => {
  const host = await actor(),
    reader = await actor(),
    device = await session(reader.account),
    peer = await actor(),
    staff = await actor(["STAFF"]);
  const start = (m) =>
    new Date((Math.floor(Date.now() / 60000) + m) * 60000).toISOString().replace(".000Z", "Z");
  const id = await post(host, { ...publish(), eventAt: start(60) });
  const query = "?view=eventUpdates",
    save = { action: "save", id, eventRevision: 0 };
  const read = { action: "readEvent", id, eventRevision: 1, key: uuid() };
  await staff.get(query).expect(403);
  await staff.send(read).expect(403);
  await reader.get(query + "&thread=" + id).expect(400);
  await reader.send(save).expect(200);
  expect(await items(device, query)).toEqual([]);
  await host.send({ action: "reschedule", id, eventRevision: 0, eventAt: start(120) }).expect(200);
  await peer.send(save).expect(409);
  await peer.send(read).expect(409);
  await peer.send({ ...save, eventRevision: 1 }).expect(200);
  expect(await items(peer, query)).toEqual([]);
  await reader.send({ action: "save", id }).expect(200);
  const [change] = await items(device, query);
  expect(change).toMatchObject({ id, eventRevision: 1, saved: true });
  for (const k of ["seenEventRevision", "accountId", "reason", "state"])
    expect(change).not.toHaveProperty(k);
  await device.send({ ...read, accountId: peer.account.id }).expect(400);
  await reader.send({ action: "readEvent", id }).expect(400);
  expect(await outcomes(reader.send(read), device.send(read))).toEqual([200, 200]);
  expect(await items(device, query)).toEqual([]);
  expect((await items(device, "?view=saved"))[0].id).toBe(id);
  await host.send({ action: "cancelEvent", id, eventRevision: 1 }).expect(200);
  await reader.send(read).expect(200);
  await device.send({ ...read, key: uuid() }).expect(409);
  const current = { ...read, key: uuid(), eventRevision: 2 };
  expect((await items(reader, query))[0]).toMatchObject({
    id,
    eventRevision: 2,
    cancelledAt: expect.any(String),
  });
  await device.send(current).expect(200);
  expect(await items(reader, query)).toEqual([]);
  expect(await items(host, query)).toEqual([]);
  expect(await items(peer, query)).toHaveLength(1);
  const block = await post(peer, { action: "block", id });
  expect(await items(peer, query)).toEqual([]);
  await peer.send({ ...current, key: uuid() }).expect(404);
  await peer.send({ action: "unblock", id: block }).expect(200);
  expect(await items(peer, query)).toHaveLength(1);
  await peer.send(report(id)).expect(200);
  await staff.send(decision("remove", id)).expect(200);
  expect(await items(peer, query)).toEqual([]);
  await peer.send({ ...current, key: uuid() }).expect(404);
});

test("unread updates filter before paging and are removed with bookmarks", async () => {
  const host = await actor(),
    reader = await actor(),
    ids = Array.from({ length: 24 }, uuid);
  await database.campusPost.createMany({
    data: ids.map((id, i) => ({
      id,
      authorId: host.account.id,
      cooperativeId: "campus",
      topic: "Study",
      message: "Workshop",
      createdAt: new Date("2026-12-20T09:00:00Z"),
      eventAt: new Date("2026-12-21T09:00:00Z"),
      eventRevision: i < 2 ? 0 : 1,
    })),
  });
  await database.campusBookmark.createMany({
    data: ids.map((postId) => ({ postId, accountId: reader.account.id, cooperativeId: "campus" })),
  });
  const q = "?view=eventUpdates";
  const first = (await reader.get(q).expect(200)).body;
  expect(first.items).toHaveLength(20);
  await reader.send({ action: "readEvent", id: first.next, eventRevision: 1 }).expect(200);
  const last = await items(reader, q + "&cursor=" + first.next);
  expect(last).toHaveLength(2);
  expect(new Set([...first.items, ...last].map((p) => p.id))).toEqual(new Set(ids.slice(2)));
  await reader.send({ action: "unsave", id: last[0].id }).expect(200);
  expect(await items(reader, q + "&cursor=" + first.next)).toHaveLength(1);
  await reader.send({ action: "clearSaved" }).expect(200);
  expect(await items(reader, q)).toEqual([]);
});

test("topic discovery filters before paging and respects audience, blocks and moderation", async () => {
  const author = await actor(),
    reader = await actor(),
    staff = await actor(["STAFF"]);
  const ids = Array.from({ length: 23 }, uuid).sort().reverse();
  const query = "?topic=Exchange";
  for (const invalid of [
    "?topic=Other",
    "?topic=",
    "?topic=Study&topic=Events",
    query + "&view=saved",
    query + "&review=1",
    query + "&thread=" + ids[0],
  ])
    await reader.get(invalid).expect(400);
  // Newer unrelated posts and a same-topic reply must not consume the first page.
  const fixture = {
    authorId: author.account.id,
    cooperativeId: "campus",
    message: "Used textbook",
    topic: "Exchange",
    createdAt: new Date("2020-01-01T09:00:00Z"),
  };
  await database.campusPost.createMany({
    data: ids.map((id, i) => ({
      ...fixture,
      id,
      ...(i === 0 ? { listingClosedAt: fixture.createdAt } : {}),
    })),
  });
  const newer = { ...fixture, createdAt: new Date("2020-01-02T09:00:00Z") };
  await database.campusPost.createMany({
    data: Array.from({ length: 22 }, () => ({ ...newer, id: uuid(), topic: "Study" })),
  });
  await database.campusPost.create({ data: { ...newer, id: uuid(), parentId: ids[1] } });
  // Bound this page with a historical cursor so the fixtures cannot displace
  // new posts in other suites sharing the integration database.
  const anchor = uuid();
  await database.campusPost.create({
    data: { ...fixture, id: anchor, createdAt: new Date("2020-01-03T09:00:00Z") },
  });
  const historical = query + "&cursor=" + anchor;
  const first = (await reader.get(historical).expect(200)).body;
  expect(first.items.map((p) => p.id)).toEqual(ids.slice(1, 21));
  const next = await items(reader, query + "&cursor=" + first.next);
  expect(next.slice(0, 2).map((p) => p.id)).toEqual(ids.slice(21));
  const block = await post(reader, { action: "block", id: ids[1] });
  expect((await items(reader, historical)).some((p) => ids.includes(p.id))).toBe(false);
  await reader.send({ action: "unblock", id: block }).expect(200);
  await reader.send(report(ids[1])).expect(200);
  await staff.send(decision("remove", ids[1])).expect(200);
  expect((await items(reader, historical))[0].id).toBe(ids[2]);
  await author.send({ action: "closeListing", id: ids[1] }).expect(404);
});

test("only the listing author can close a visible root and replies remain readable but locked", async () => {
  const owner = await actor(),
    other = await session(owner.account),
    peer = await actor(),
    staff = await actor(["STAFF"]);
  const id = await post(owner, { ...publish("Tutor needed"), topic: "Gigs" });
  const reply = { action: "reply", parentId: id, message: "Is this available?" };
  const child = await post(peer, reply);
  const close = { action: "closeListing", id, key: uuid() };
  await peer.send({ action: "save", id }).expect(200);
  await peer.send({ action: "save", id: child }).expect(200);
  await peer.send({ ...close, id: child }).expect(404);
  await peer.send(close).expect(404);
  await staff.send(close).expect(403);
  await peer.send({ ...close, authorId: owner.account.id }).expect(400);
  await owner.send({ ...close, listingClosedAt: new Date().toISOString() }).expect(400);
  expect((await items(peer, "?topic=Gigs")).map((p) => p.id)).toContain(id);
  expect(await outcomes(owner.send(close), other.send(close))).toEqual([200, 200]);
  await owner.send({ ...close, key: uuid() }).expect(404);
  await peer.send(reply).expect(404);
  expect((await items(peer, "?topic=Gigs")).map((p) => p.id)).not.toContain(id);
  for (const q of [thread(id), "?view=saved"]) {
    const rows = await items(peer, q);
    expect(rows).toHaveLength(2);
    expect(rows[0].listingClosedAt).toEqual(expect.any(String));
    expect(rows[1].listingClosedAt).toBe(rows[0].listingClosedAt);
  }
  await peer.send(report(id)).expect(200);
  const study = await post(owner);
  await owner.send({ action: "closeListing", id: study }).expect(404);
  for (const topic of ["Exchange", "Lost & found"]) {
    const listing = await post(owner, { ...publish(), topic });
    expect(
      await outcomes(
        owner.send({ action: "closeListing", id: listing }),
        other.send({ action: "closeListing", id: listing }),
      ),
    ).toEqual([200, 404]);
  }
});

test("scheduled topic results omit cancelled and started events but keep announcements", async () => {
  const author = await actor(),
    reader = await actor();
  const eventAt = new Date((Math.floor(Date.now() / 60000) + 60) * 60000)
    .toISOString()
    .replace(".000Z", "Z");
  const announcement = await post(author, { ...publish(), topic: "Events" });
  const scheduled = await post(author, { ...publish(), topic: "Events", eventAt });
  const started = await post(author, { ...publish(), topic: "Events", eventAt });
  await database.campusPost.update({
    where: { id: started },
    data: { eventAt: new Date("2020-01-01T10:00:00Z") },
  });
  const list = async () =>
    (await items(reader, "?topic=Events"))
      .map((p) => p.id)
      .filter((id) => [started, scheduled, announcement].includes(id));
  expect((await list()).sort()).toEqual([announcement, scheduled].sort());
  await author.send({ action: "cancelEvent", id: scheduled, eventRevision: 0 }).expect(200);
  expect(await list()).toEqual([announcement]);
});

test("saved revision cards recheck bookmarks, blocks and moderation on reveal", async () => {
  const author = await actor(),
    reader = await actor(),
    device = await session(reader.account),
    peer = await actor(),
    staff = await actor(["STAFF"]);
  const query = "?view=savedCards";
  const command = {
    ...publish("How many bits make an octet?"),
    cardAnswer: " Eight ",
    key: uuid(),
  };
  const id = await post(author, command);
  expect(await post(author, command)).toBe(id);
  await author.send({ ...command, cardAnswer: "Seven" }).expect(409);
  const reveal = query + "&thread=" + id;
  await staff.get(query).expect(403);
  await reader.get(reveal + "&cursor=" + id).expect(400);
  await reader.get(query + "&topic=Study").expect(400);
  expect((await items(peer, thread(id)))[0].cardAnswer).toBe("Eight");
  expect(await items(peer, reveal)).toEqual([]);
  await reader.send({ action: "save", id }).expect(200);
  expect(await items(peer, query)).toEqual([]);
  const [question] = await items(device, query);
  expect(question).toMatchObject({ id, message: command.message, saved: true });
  expect(question).not.toHaveProperty("cardAnswer");
  expect((await items(device, reveal))[0].cardAnswer).toBe("Eight");
  await reader.send({ action: "unsave", id }).expect(200);
  expect(await items(device, reveal)).toEqual([]);
  await reader.send({ action: "save", id }).expect(200);
  const block = await post(reader, { action: "block", id });
  expect(await items(device, reveal)).toEqual([]);
  await reader.send({ action: "unblock", id: block }).expect(200);
  expect(await items(device, query)).toHaveLength(1);
  await peer.send(report(id)).expect(200);
  expect(await items(staff, "?review=1")).toContainEqual(
    expect.objectContaining({ id, cardAnswer: "Eight" }),
  );
  await staff.send(decision("remove", id)).expect(200);
  expect(await items(device, reveal)).toEqual([]);
  expect(await items(reader, query)).toEqual([]);
  await author.send({ action: "withdraw", id }).expect(200);
  expect(await database.campusPost.findUniqueOrThrow({ where: { id } })).toMatchObject({
    message: "",
    cardAnswer: null,
    state: "REMOVED",
  });
});

test("revision cards are unscheduled Study roots and paginate privately past normal saved posts", async () => {
  const owner = await actor(),
    reader = await actor();
  const card = { ...publish("Queue order?"), cardAnswer: "FIFO" };
  for (const bad of [
    { topic: "Exchange" },
    { message: "x".repeat(181) },
    { eventAt: "2030-01-04T10:00:00Z" },
    ...[" ", "a\u0000b", null, 42, "x".repeat(401)].map((cardAnswer) => ({ cardAnswer })),
  ]) {
    await owner.send({ ...card, ...bad }).expect(400);
  }
  const a = await post(owner, card);
  await reader
    .send({ action: "reply", parentId: a, message: "Hello", cardAnswer: "Extra" })
    .expect(400);
  const b = await post(owner, { ...publish("Stack order?"), cardAnswer: "LIFO" });
  const plain = await post(owner);
  for (const id of [plain, b, a]) await reader.send({ action: "save", id }).expect(200);
  const query = "?view=savedCards";
  const first = (await reader.get(query).expect(200)).body;
  expect(first.items).toHaveLength(1);
  expect(first.next).toBe(first.items[0].id);
  const last = (await reader.get(query + "&cursor=" + first.next).expect(200)).body;
  expect(last.next).toBeNull();
  expect([first.next, ...last.items.map((p) => p.id)].sort()).toEqual([a, b].sort());
  await reader.send({ action: "clearSaved" }).expect(200);
  expect(await items(reader, query)).toEqual([]);
});

test("course codes normalise before replay and filter only visible Study sessions", async () => {
  const author = await actor(),
    reader = await actor(),
    moderator = await actor(["STAFF"]);
  const eventAt = new Date((Math.floor(Date.now() / 60000) + 90) * 60000)
    .toISOString()
    .replace(".000Z", "Z");
  const cmd = { ...publish("Graphs workshop"), eventAt, courseCode: "csc-001a", key: uuid() };
  for (const courseCode of [
    "",
    "  ",
    "abc",
    "123",
    "CSC--101",
    "CS101/",
    "a@b.edu",
    "AB12345",
    false,
    null,
  ]) {
    await author.send({ ...cmd, courseCode }).expect(400);
  }
  await author.send({ ...cmd, topic: "Events" }).expect(400);
  const id = await post(author, cmd);
  expect(await post(author, { ...cmd, courseCode: "CSC 001A" })).toBe(id);
  await author.send({ ...cmd, courseCode: "CSC001B" }).expect(409);
  await reader
    .send({ action: "reply", message: "Thanks", parentId: id, courseCode: "CSC001A" })
    .expect(400);
  const other = await post(author, { ...cmd, key: uuid(), courseCode: "CSC001B" });
  const topic = "?topic=Study&course=CSC001a",
    upcoming = "?view=upcoming&course=csc%20001A";
  for (const query of [
    "?course=CS101",
    "?topic=Gigs&course=CS101",
    "?view=saved&course=CS101",
    topic + "&course=CS101",
    thread(id) + "&course=CS101",
    "?topic=Study&course=CS%25",
    "?topic=Study&course=",
  ]) {
    await reader.get(query).expect(400);
  }
  for (const query of [topic, upcoming]) {
    const rows = await items(reader, query);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, courseCode: "CSC001A", eventAt });
  }
  const block = await post(reader, { action: "block", id });
  expect(await items(reader, topic)).toEqual([]);
  expect(await items(reader, upcoming)).toEqual([]);
  await reader.send({ action: "unblock", id: block }).expect(200);
  await reader.send(report(id)).expect(200);
  expect(await items(moderator, "?review=1")).toContainEqual(
    expect.objectContaining({ id, courseCode: "CSC001A" }),
  );
  await moderator.send(decision("remove", id)).expect(200);
  expect(await items(reader, topic)).toEqual([]);
  expect(await items(reader, upcoming)).toEqual([]);
  await author.send({ action: "withdraw", id }).expect(200);
  expect((await database.campusPost.findUniqueOrThrow({ where: { id } })).courseCode).toBeNull();
  await author.send({ action: "cancelEvent", id: other, eventRevision: 0 }).expect(200);
  expect(await items(reader, "?topic=Study&course=CSC001B")).toEqual([]);
});

test("course practice filters before paging without revealing other courses or bookmarks", async () => {
  const owner = await actor(),
    reader = await actor(),
    other = await actor();
  const rows = [];
  for (const courseCode of ["MAT201", "HIS321", "mat 201", undefined]) {
    const id = await post(owner, { ...publish("Practice"), courseCode, cardAnswer: "Example" });
    rows.push(id);
    await reader.send({ action: "save", id }).expect(200);
  }
  const q = "?view=savedCards&course=mat-201";
  const first = (await reader.get(q).expect(200)).body;
  expect(first.items).toHaveLength(1);
  expect(first.items[0]).toMatchObject({ courseCode: "MAT201", id: first.next, saved: true });
  expect(first.items[0]).not.toHaveProperty("cardAnswer");
  const last = (await reader.get(q + "&cursor=" + first.next).expect(200)).body;
  expect(last.next).toBeNull();
  expect([first.next, last.items[0].id].sort()).toEqual([rows[0], rows[2]].sort());
  const reveal = q + "&thread=" + first.next;
  expect((await items(reader, reveal))[0].cardAnswer).toBe("Example");
  expect(await items(other, reveal)).toEqual([]);
  expect(await items(reader, q + "&thread=" + rows[1])).toEqual([]);
  expect(await items(reader, q + "&thread=" + rows[3])).toEqual([]);
  await reader.send({ action: "unsave", id: first.next }).expect(200);
  expect(await items(reader, reveal)).toEqual([]);
});

test("replies to my posts follow the signed-in author, visibility and blocks across sessions", async () => {
  const owner = await actor(),
    other = await session(owner.account),
    peer = await actor(),
    outsider = await actor(),
    staff = await actor(["STAFF"]);
  const query = "?view=replies";
  const original = "Discuss revision questions ".repeat(6).trim();
  const root = await post(owner, publish(original));
  const reply = { action: "reply", parentId: root, message: "How about Tuesday?" };
  const id = await post(peer, reply);
  await post(owner, { ...reply, message: "That works for me." });
  await post(peer, { ...reply, parentId: await post(outsider) });
  await request(api.app.getHttpServer())
    .get(board + query)
    .expect(401);
  await staff.get(query).expect(403);
  for (const extra of [
    "view=saved",
    "course=CSC101",
    "review=1",
    "topic=Study",
    "thread=" + root,
    "authorId=" + owner.account.id,
  ]) {
    await peer.get(query + "&" + extra).expect(400);
  }
  expect(await items(peer, query)).toEqual([]);
  const rows = await items(owner, query);
  expect(rows).toEqual([
    expect.objectContaining({
      id,
      parentId: root,
      mine: false,
      saved: false,
      rootPreview: original.slice(0, 120),
    }),
  ]);
  for (const key of ["reason", "state", "reportCount", "categories", "appeal", "authorId"])
    expect(rows[0]).not.toHaveProperty(key);
  expect((await items(peer, thread(root))).find((p) => p.id === id)).not.toHaveProperty(
    "rootPreview",
  );
  await owner.send({ action: "save", id }).expect(200);
  expect(await items(other, query)).toEqual([{ ...rows[0], saved: true }]);
  for (const [user, target] of [
    [owner, id],
    [peer, root],
  ]) {
    const block = await post(user, { action: "block", id: target });
    expect(await items(other, query)).toEqual([]);
    await user.send({ action: "unblock", id: block }).expect(200);
    expect(await items(other, query)).toHaveLength(1);
  }
  await owner.send(report(id)).expect(200);
  await staff.send(decision("remove", id)).expect(200);
  expect(await items(other, query)).toEqual([]);
  await post(peer, { ...reply, message: "What time?" });
  expect(await items(other, query)).toHaveLength(1);
  await owner.send({ action: "withdraw", id: root }).expect(200);
  expect(await items(other, query)).toEqual([]);
});

test("only the original author can manage private reply marks across sessions", async () => {
  const owner = await actor(),
    second = await session(owner.account),
    peer = await actor(),
    stranger = await actor(),
    staff = await actor(["STAFF"]);
  const root = await post(owner);
  const reply = { action: "reply", parentId: root, message: "Tuesday?" };
  const id = await post(peer, reply);
  const self = await post(owner, reply);
  const read = { action: "readReply", id, key: uuid() };
  const unread = { action: "unreadReply", id };
  const query = "?view=unreadReplies";
  await staff.get(query).expect(403);
  await staff.send(read).expect(403);
  await owner.get(query + "&topic=Study").expect(400);
  await owner.get(query + "&thread=" + root).expect(400);
  await owner.send({ ...read, accountId: peer.account.id }).expect(400);
  for (const target of [root, self]) await owner.send({ ...read, id: target }).expect(404);
  for (const user of [peer, stranger]) await user.send(read).expect(404);
  expect(await items(owner, query)).toEqual([expect.objectContaining({ id, replyRead: false })]);
  await Promise.all([
    owner.send(read).expect(200),
    second.send({ ...read, key: uuid() }).expect(200),
  ]);
  expect(await items(second, query)).toEqual([]);
  expect(await items(second, "?view=replies")).toEqual([
    expect.objectContaining({ id, replyRead: true }),
  ]);
  await stranger.send(unread).expect(404);
  for (const user of [peer, owner, stranger, staff]) {
    const row = (await items(user, thread(root))).find((p) => p.id === id);
    expect(row).not.toHaveProperty("replyRead");
  }
  await second.send(unread).expect(200);
  await owner.send(read).expect(200); // A stale replay must not overwrite the later change.
  expect(await items(owner, query)).toHaveLength(1);
  const block = await post(peer, { action: "block", id: root });
  expect(await items(owner, query)).toEqual([]);
  await second.send({ action: "readReply", id }).expect(404);
  await peer.send({ action: "unblock", id: block }).expect(200);
  await owner.send(report(id)).expect(200);
  await staff.send(decision("remove", id)).expect(200);
  await owner.send({ action: "readReply", id }).expect(404);
  const other = await post(peer, reply);
  await owner.send({ action: "withdraw", id: root }).expect(200);
  await second.send({ action: "readReply", id: other }).expect(404);
  expect(await items(second, query)).toEqual([]);
});

test("replies page by stable descending time and ID, preserving closed listing context", async () => {
  const owner = await actor(),
    peer = await actor();
  const root = await post(owner, { ...publish("Tutor wanted"), topic: "Gigs" });
  const ids = Array.from({ length: 22 }, uuid).sort().reverse();
  await database.campusPost.createMany({
    data: ids.map((id) => ({
      id,
      cooperativeId: "campus",
      authorId: peer.account.id,
      topic: "Gigs",
      parentId: root,
      message: "Is this still available?",
      createdAt: new Date("2020-01-02T12:00:00Z"),
    })),
  });
  await post(owner, { action: "reply", parentId: root, message: "Filled." });
  await owner.send({ action: "closeListing", id: root }).expect(200);
  const query = "?view=replies";
  const first = (await owner.get(query).expect(200)).body;
  expect(first.items.map((p) => p.id)).toEqual(ids.slice(0, 20));
  expect(first.next).toBe(ids[19]);
  expect(first.items.every((p) => p.listingClosedAt && p.rootPreview === "Tutor wanted")).toBe(
    true,
  );
  const last = (await owner.get(query + "&cursor=" + first.next).expect(200)).body;
  expect(last.items.map((p) => p.id)).toEqual(ids.slice(20));
  expect(last.next).toBeNull();
  await owner.send({ action: "readReply", id: ids[0] }).expect(200);
  const unread = "?view=unreadReplies";
  const page = (await owner.get(unread).expect(200)).body;
  expect(page.items.map((p) => p.id)).toEqual(ids.slice(1, 21));
  const activity = (await owner.get("?view=activity").expect(200)).body;
  expect(activity.items.map((p) => p.id)).toEqual(ids.slice(1, 21));
  expect(activity.next).toBe(page.next);
  const summary = (await owner.get("?view=activityTopics").expect(200)).body;
  expect(summary.items).toEqual([{ topic: "Gigs", unreadCount: 21 }]);
  expect(summary.next).toBeNull();
  await owner.send({ action: "readReply", id: page.next }).expect(200);
  expect((await items(owner, "?view=activity&cursor=" + activity.next)).map((p) => p.id)).toEqual(
    ids.slice(21),
  );
  expect((await items(owner, unread + "&cursor=" + page.next)).map((p) => p.id)).toEqual(
    ids.slice(21),
  );
});

test("personal posts use the session owner and retain only visible contributions", async () => {
  const owner = await actor(),
    second = await session(owner.account),
    peer = await actor(),
    staff = await actor(["STAFF"]);
  const query = "?view=mine";
  const root = await post(peer);
  const reply = await post(owner, { action: "reply", parentId: root, message: "Thursday works" });
  const listing = await post(owner, { ...publish("Tutor available"), topic: "Gigs" });
  await owner.send({ action: "closeListing", id: listing }).expect(200);
  const event = await post(owner, {
    ...publish("Maths club"),
    topic: "Events",
    eventAt: "2099-01-01T10:00:00Z",
  });
  await owner.send({ action: "cancelEvent", id: event, eventRevision: 0 }).expect(200);
  await request(api.app.getHttpServer())
    .get(board + query)
    .expect(401);
  await staff.get(query).expect(403);
  for (const extra of [
    "authorId=" + owner.account.id,
    "thread=" + root,
    "topic=Study&course=CSC101",
    "review=1",
    "view=saved",
    "topic=Study&topic=Events",
  ]) {
    await peer.get(query + "&" + extra).expect(400);
  }
  expect((await items(peer, query)).map((p) => p.id)).toEqual([root]);
  const all = await items(second, query);
  expect(all.map((p) => p.id).sort()).toEqual([listing, reply, event].sort());
  for (const p of all) {
    expect(p.mine).toBe(true);
    for (const key of [
      "reason",
      "state",
      "reportCount",
      "categories",
      "appeal",
      "authorId",
      "rootPreview",
    ])
      expect(p).not.toHaveProperty(key);
  }
  expect((await items(second, query + "&topic=Gigs"))[0].listingClosedAt).toBeTruthy();
  expect((await items(second, query + "&topic=Events"))[0].cancelledAt).toBeTruthy();
  const study = query + "&topic=Study";
  expect(await items(second, study)).toEqual([
    expect.objectContaining({ id: reply, parentId: root }),
  ]);
  const block = await post(peer, { action: "block", id: reply });
  expect(await items(second, study)).toEqual([]);
  await peer.send({ action: "unblock", id: block }).expect(200);
  expect(await items(second, study)).toHaveLength(1);
  await peer.send({ action: "withdraw", id: root }).expect(200);
  expect(await items(second, study)).toEqual([]);
  await peer.send(report(listing)).expect(200);
  await staff.send(decision("remove", listing)).expect(200);
  expect((await items(second, query)).map((p) => p.id)).toEqual([event]);
  await owner.send({ action: "withdraw", id: event }).expect(200);
  expect(await items(second, query)).toEqual([]);
});

test("personal topic selection precedes pagination and breaks timestamp ties by ID", async () => {
  const owner = await actor(),
    peer = await actor();
  const ids = Array.from({ length: 22 }, uuid).sort().reverse();
  const row = {
    authorId: owner.account.id,
    cooperativeId: "campus",
    topic: "Exchange",
    message: "Used textbooks",
    createdAt: new Date("2020-02-01T12:00:00Z"),
  };
  await database.campusPost.createMany({
    data: [
      ...ids.map((id) => ({ ...row, id })),
      {
        ...row,
        id: uuid(),
        authorId: peer.account.id,
        createdAt: new Date("2020-02-02T12:00:00Z"),
      },
      { ...row, id: uuid(), topic: "Gigs", createdAt: new Date("2020-02-02T12:00:00Z") },
    ],
  });
  const query = "?view=mine&topic=Exchange";
  const first = (await owner.get(query).expect(200)).body;
  expect(first.items.map((p) => p.id)).toEqual(ids.slice(0, 20));
  expect(first.next).toBe(ids[19]);
  const last = (await owner.get(query + "&cursor=" + first.next).expect(200)).body;
  expect(last.items.map((p) => p.id)).toEqual(ids.slice(20));
  expect(last.next).toBeNull();
});

test("review marks belong only to the learner and follow bookmark and audience changes", async () => {
  const author = await actor(),
    learner = await actor(),
    device = await session(learner.account),
    peer = await actor(),
    staff = await actor(["STAFF"]);
  const id = await post(author, { ...publish("Queue order?"), cardAnswer: "FIFO" });
  const plain = await post(author);
  const mark = { action: "markCard", id, key: uuid() };
  const unmark = { action: "unmarkCard", id };
  const review = "?view=reviewCards",
    reveal = review + "&thread=" + id;
  const saved = "?view=savedCards";
  await request(api.app.getHttpServer())
    .get(board + review)
    .expect(401);
  await staff.get(review).expect(403);
  await staff.send(mark).expect(403);
  await learner.send({ ...mark, accountId: peer.account.id }).expect(400);
  await learner.send({ action: "markCard", id }).expect(404);
  await learner.send({ action: "save", id: plain }).expect(200);
  await learner.send({ action: "markCard", id: plain }).expect(404);
  for (const user of [learner, peer]) await user.send({ action: "save", id }).expect(200);
  expect(await items(learner, review)).toEqual([]);
  expect((await items(learner, saved))[0].needsReview).toBe(false);
  expect(await outcomes(learner.send(mark), device.send(mark))).toEqual([200, 200]);
  await learner.send({ ...unmark, key: mark.key }).expect(409);
  await learner.send({ action: "save", id }).expect(200);
  const [question] = await items(device, review);
  expect(question).toMatchObject({ id, saved: true, needsReview: true });
  expect(question).not.toHaveProperty("cardAnswer");
  expect((await items(device, reveal))[0].cardAnswer).toBe("FIFO");
  expect(await items(peer, reveal)).toEqual([]);
  expect((await items(peer, saved))[0].needsReview).toBe(false);
  for (const user of [author, learner, peer])
    expect((await items(user, thread(id)))[0]).not.toHaveProperty("needsReview");
  expect((await items(device, "?view=saved")).find((p) => p.id === id)).not.toHaveProperty(
    "needsReview",
  );
  await device.send(unmark).expect(200);
  await learner.send(mark).expect(200);
  expect(await items(device, reveal)).toEqual([]);
  expect((await items(learner, saved))[0].needsReview).toBe(false);
  await learner.send({ action: "markCard", id }).expect(200);
  await learner.send({ action: "unsave", id }).expect(200);
  await learner.send({ action: "save", id }).expect(200);
  expect(await items(device, review)).toEqual([]);
  await learner.send({ action: "markCard", id }).expect(200);
  const block = await post(learner, { action: "block", id });
  expect(await items(device, reveal)).toEqual([]);
  await device.send(unmark).expect(404);
  await learner.send({ action: "unblock", id: block }).expect(200);
  expect(await items(device, review)).toHaveLength(1);
  await peer.send(report(id)).expect(200);
  expect((await items(staff, "?review=1")).find((p) => p.id === id)).not.toHaveProperty(
    "needsReview",
  );
  await staff.send(decision("remove", id)).expect(200);
  expect(await items(device, reveal)).toEqual([]);
  await device.send({ action: "markCard", id }).expect(404);
});

test("review practice filters by course and marker before paging and rechecks on reveal", async () => {
  const learner = await actor(),
    author = await actor(),
    ids = [];
  for (const courseCode of ["CSC101", "MAT201", "CSC101", "CSC101"]) {
    const id = await post(author, { ...publish("Example"), cardAnswer: "Solution", courseCode });
    await learner.send({ action: "save", id }).expect(200);
    if (ids.length < 3) await learner.send({ action: "markCard", id }).expect(200);
    ids.push(id);
  }
  const q = "?view=reviewCards&course=csc-101";
  await learner.get(q + "&topic=Study").expect(400);
  await learner.get(q + "&thread=" + ids[0] + "&cursor=" + ids[2]).expect(400);
  const first = (await learner.get(q).expect(200)).body;
  expect(first.items).toHaveLength(1);
  expect(first.next).toBe(first.items[0].id);
  await learner.send({ action: "unmarkCard", id: first.next }).expect(200);
  for (const id of [first.next, ids[1], ids[3]])
    expect(await items(learner, q + "&thread=" + id)).toEqual([]);
  const last = (await learner.get(q + "&cursor=" + first.next).expect(200)).body;
  expect(last.next).toBeNull();
  expect([first.next, last.items[0].id].sort()).toEqual([ids[0], ids[2]].sort());
  await learner.send({ action: "clearSaved" }).expect(200);
  expect(await items(learner, "?view=reviewCards")).toEqual([]);
});

test("gig marks are private to a buyer and follow bookmark and moderation rules", async () => {
  const owner = await actor(),
    reader = await actor(),
    second = await session(reader.account),
    peer = await actor(),
    staff = await actor(["STAFF"]);
  const id = await post(owner, { ...publish("Weekend tutor"), topic: "Gigs" });
  const reply = await post(peer, { action: "reply", parentId: id, message: "How many hours?" });
  const study = await post(owner);
  const mark = { action: "markApplied", id },
    undo = { action: "unmarkApplied", id },
    save = { action: "save", id };
  const all = "?view=savedGigs",
    applied = "?view=appliedGigs",
    open = "?view=openGigs";
  const summary = "?view=gigSummary";
  async function checkCounts(user, savedCount, openCount, appliedCount) {
    const { body } = await user.get(summary).expect(200);
    expect(body.items).toEqual([{ savedCount, openCount, appliedCount }]);
    expect(body.next).toBeNull();
  }
  await request(api.app.getHttpServer())
    .get(board + summary)
    .expect(401);
  await reader.get(summary + "&cursor=" + id).expect(400);
  await reader.get(summary + "&accountId=" + peer.account.id).expect(400);
  for (const view of [all, applied, open, summary]) {
    await staff.get(view).expect(403);
    for (const extra of ["&topic=Gigs", "&course=CSC101", "&thread=" + id, "&view=saved"])
      await reader.get(view + extra).expect(400);
  }
  await staff.send(mark).expect(403);
  await reader.send({ ...mark, accountId: peer.account.id }).expect(400);
  await reader.send(mark).expect(404);
  await owner.send(save).expect(200);
  await owner.send(mark).expect(404);
  expect(await items(owner, all)).toEqual([]);
  await checkCounts(owner, 0, 0, 0);
  for (const target of [reply, study]) {
    await reader.send({ ...save, id: target }).expect(200);
    await reader.send({ ...mark, id: target }).expect(404);
  }
  expect(await items(reader, all)).toEqual([]);
  await peer.send(save).expect(200);
  await checkCounts(reader, 0, 0, 0);
  await reader.send(save).expect(200);
  const command = { ...mark, key: uuid() };
  expect(await outcomes(reader.send(command), second.send(command))).toEqual([200, 200]);
  await reader.send(save).expect(200);
  expect(await items(second, applied)).toEqual([
    expect.objectContaining({ id, saved: true, gigApplied: true }),
  ]);
  expect(await items(reader, open)).toEqual([]);
  expect(await items(peer, open)).toEqual([expect.objectContaining({ id, gigApplied: false })]);
  await checkCounts(peer, 1, 1, 0);
  await checkCounts(second, 1, 0, 1);
  for (const user of [reader, owner, peer, staff]) {
    expect((await items(user, thread(id))).find((p) => p.id === id)).not.toHaveProperty(
      "gigApplied",
    );
  }
  expect((await items(reader, "?view=saved")).find((p) => p.id === id)).not.toHaveProperty(
    "gigApplied",
  );
  await second.send(undo).expect(200);
  await reader.send(command).expect(200);
  expect(await items(reader, open)).toHaveLength(1);
  await owner.send({ action: "closeListing", id }).expect(200);
  await checkCounts(reader, 1, 0, 0);
  expect(await items(reader, open)).toEqual([]);
  await reader.send(mark).expect(200);
  expect((await items(second, applied))[0].listingClosedAt).toBeTruthy();
  await checkCounts(second, 1, 0, 1);
  await reader.send({ action: "unsave", id }).expect(200);
  await checkCounts(second, 0, 0, 0);
  await second.send(save).expect(200);
  expect((await items(reader, all))[0].gigApplied).toBe(false);
  await reader.send(mark).expect(200);
  const block = await post(reader, { action: "block", id });
  await checkCounts(second, 0, 0, 0);
  expect(await items(second, applied)).toEqual([]);
  await second.send(undo).expect(404);
  await reader.send({ action: "unblock", id: block }).expect(200);
  expect(await items(second, applied)).toHaveLength(1);
  await peer.send(report(id)).expect(200);
  await staff.send(decision("remove", id)).expect(200);
  await checkCounts(reader, 0, 0, 0);
  expect(await items(reader, all)).toEqual([]);
  await reader.send(mark).expect(404);
});

test("gig summary spans pages and respects a block by the listing author", async () => {
  const host = await actor(),
    reader = await actor();
  const ids = Array.from({ length: 24 }, uuid);
  await database.campusPost.createMany({
    data: ids.map((id, i) => ({
      id,
      cooperativeId: "campus",
      authorId: host.account.id,
      topic: "Gigs",
      message: "Tutoring shift " + i,
      listingClosedAt: i < 2 ? new Date() : null,
    })),
  });
  await database.campusBookmark.createMany({
    data: ids.map((postId, i) => ({
      postId,
      cooperativeId: "campus",
      accountId: reader.account.id,
      gigApplied: i === 0 || i === 2,
    })),
  });
  const view = "?view=gigSummary";
  expect(await items(reader, "?view=savedGigs")).toHaveLength(20);
  expect(await items(reader, view)).toEqual([{ savedCount: 24, openCount: 21, appliedCount: 2 }]);
  const other = await post(reader);
  await host.send({ action: "block", id: other }).expect(200);
  expect(await items(reader, view)).toEqual([{ savedCount: 0, openCount: 0, appliedCount: 0 }]);
});

test("saved schedule follows the buyer across sessions without clearing event changes", async () => {
  const host = await actor(),
    reader = await actor(),
    phone = await session(reader.account),
    peer = await actor(),
    staff = await actor(["STAFF"]);
  const start = (m) =>
    new Date((Math.floor(Date.now() / 60000) + m) * 60000).toISOString().replace(".000Z", "Z");
  const early = await post(host, {
    ...publish("Workshop"),
    courseCode: "MAT201",
    eventAt: start(60),
  });
  const late = await post(host, {
    ...publish("Career fair"),
    topic: "Events",
    eventAt: start(120),
  });
  const plain = await post(host),
    unsaved = await post(host, { ...publish("Club"), eventAt: start(45) });
  const schedule = "?view=savedUpcoming",
    changes = "?view=eventUpdates";
  const ids = async (who = phone, query = schedule) => (await items(who, query)).map((p) => p.id);
  await staff.get(schedule).expect(403);
  for (const arg of [
    "topic=Study",
    "thread=" + early,
    "view=saved",
    "accountId=" + peer.account.id,
  ]) {
    await reader.get(schedule + "&" + arg).expect(400);
  }
  for (const id of [early, late, plain]) await reader.send({ action: "save", id }).expect(200);
  await peer.send({ action: "save", id: unsaved }).expect(200);
  expect(await ids(peer)).toEqual([unsaved]);
  expect(await ids(host)).toEqual([]);
  expect(await ids()).toEqual([early, late]);
  expect(await items(reader, schedule + "&course=mat-201")).toEqual([
    expect.objectContaining({ id: early, saved: true }),
  ]);
  await host
    .send({ action: "reschedule", id: late, eventRevision: 0, eventAt: start(30) })
    .expect(200);
  expect(await ids()).toEqual([late, early]);
  expect(await ids(reader, changes)).toEqual([late]);
  await host.send({ action: "cancelEvent", id: late, eventRevision: 1 }).expect(200);
  expect(await ids()).toEqual([early]);
  expect(await ids(reader, changes)).toEqual([late]);
  const block = await post(reader, { action: "block", id: early });
  expect(await ids()).toEqual([]);
  await reader.send({ action: "unblock", id: block }).expect(200);
  expect(await ids()).toEqual([early]);
  await peer.send(report(early)).expect(200);
  await staff.send(decision("remove", early)).expect(200);
  expect(await ids()).toEqual([]);
  await database.campusPost.update({
    where: { id: unsaved },
    data: { eventAt: new Date("2020-01-01T08:00:00Z") },
  });
  expect(await ids(peer)).toEqual([]);
});

test("mentions resolve once, keep independent private marks and respect blocks and moderation", async () => {
  const owner = await actor(),
    phone = await session(owner.account),
    author = await actor(),
    peer = await actor(),
    other = await actor(),
    staff = await actor(["STAFF"]);
  const tag = "@" + owner.account.username;
  const all = "?view=mentions",
    unread = "?view=unreadMentions";
  const ids = async (who, view = all) => (await items(who, view)).map((p) => p.id);
  const root = await post(owner, publish("Seminar " + tag));
  const message =
    "Thanks (" +
    tag.toUpperCase() +
    "), " +
    tag +
    " @" +
    peer.account.username +
    " @" +
    staff.account.username;
  const body = { action: "reply", parentId: root, message, key: uuid() };
  const id = await post(author, body);
  expect((await author.send(body).expect(200)).body).toEqual({ id });
  await post(author, publish("mail" + tag + " " + tag + "-long " + tag + ".edu"));
  await post(author, { ...publish("Revision question"), cardAnswer: tag });
  expect(await database.campusMention.count({ where: { postId: id } })).toBe(2);
  const mark = { action: "readMention", id, key: uuid() },
    undo = { action: "unreadMention", id };
  await staff.get(all).expect(403);
  await staff.send(mark).expect(403);
  for (const arg of [
    "accountId=" + peer.account.id,
    "topic=Study",
    "course=CSC101",
    "thread=" + root,
    "view=mine",
  ]) {
    await owner.get(unread + "&" + arg).expect(400);
  }
  await owner.send({ ...mark, accountId: peer.account.id }).expect(400);
  await other.send(mark).expect(404);
  await author.send(mark).expect(404);
  expect(await ids(author)).toEqual([]);
  expect(await ids(owner, unread)).toEqual([id]);
  expect(await outcomes(owner.send(mark), phone.send(mark))).toEqual([200, 200]);
  await phone.send({ ...mark, key: uuid() }).expect(200);
  expect(await ids(phone, unread)).toEqual([]);
  expect(await items(phone, all)).toEqual([expect.objectContaining({ id, mentionRead: true })]);
  expect(await ids(peer, unread)).toEqual([id]);
  expect(await ids(owner, "?view=unreadReplies")).toEqual([id]);
  for (const user of [owner, peer, author, staff]) {
    const row = (await items(user, thread(root))).find((p) => p.id === id);
    expect(row).not.toHaveProperty("mentionRead");
  }
  await owner.send(undo).expect(200);
  await phone.send(mark).expect(200);
  expect(await ids(phone, unread)).toEqual([id]);
  const block = await post(owner, { action: "block", id });
  expect(await ids(phone)).toEqual([]);
  await phone.send({ ...mark, key: uuid() }).expect(404);
  await post(author, publish(tag + " while blocked"));
  await owner.send({ action: "unblock", id: block }).expect(200);
  expect(await ids(owner)).toEqual([id]);
  const rootBlock = await post(peer, { action: "block", id: root });
  expect(await ids(peer)).toEqual([]);
  expect(await items(peer, "?view=activity")).toEqual([]);
  await peer.send(undo).expect(404);
  await peer.send({ action: "unblock", id: rootBlock }).expect(200);
  await other.send(report(id)).expect(200);
  await staff.send(decision("remove", id)).expect(200);
  expect(await ids(phone)).toEqual([]);
  expect(await items(phone, "?view=activity")).toEqual([]);
  await peer.send(undo).expect(404);
  await author.send({ action: "withdraw", id }).expect(200);
  expect(await database.campusMention.count({ where: { postId: id } })).toBe(0);
});

test("mention pagination keeps exact recipients and filters unread before the page limit", async () => {
  const reader = await actor(),
    author = await actor(),
    peer = await actor();
  const ids = Array.from({ length: 23 }, uuid).sort().reverse();
  await database.campusPost.createMany({
    data: ids.map((id, i) => ({
      id,
      authorId: author.account.id,
      cooperativeId: "campus",
      message: "@" + (i ? reader : peer).account.username,
      topic: "Study",
      createdAt: new Date("2026-12-01T08:00:00Z"),
    })),
  });
  await database.campusMention.createMany({
    data: ids.map((postId, i) => ({
      postId,
      accountId: (i ? reader : peer).account.id,
      cooperativeId: "campus",
      isRead: i <= 21,
    })),
  });
  const page = (await reader.get("?view=mentions").expect(200)).body;
  expect(page.items.map((p) => p.id)).toEqual(ids.slice(1, 21));
  expect(page.next).toBe(ids[20]);
  expect((await items(reader, "?view=mentions&cursor=" + page.next)).map((p) => p.id)).toEqual(
    ids.slice(21),
  );
  expect(await items(reader, "?view=unreadMentions")).toEqual([
    expect.objectContaining({ id: ids[22], mentionRead: false }),
  ]);
});

test("a new owner of an old username does not inherit earlier mentions", async () => {
  const original = await actor(),
    author = await actor(),
    other = await actor();
  const name = original.account.username;
  const id = await post(author, publish("@" + name + " study group"));
  expect(await items(original, "?view=mentions")).toEqual([expect.objectContaining({ id })]);
  await database.account.update({
    where: { id: original.account.id },
    data: { username: "changed-" + token().slice(0, 12) },
  });
  await database.account.update({ where: { id: other.account.id }, data: { username: name } });
  expect(await items(other, "?view=mentions")).toEqual([]);
  await other.send({ action: "readMention", id }).expect(404);
});

test("activity groups unread reasons by post and keeps marks private across devices", async () => {
  const owner = await actor(),
    phone = await session(owner.account),
    author = await actor(),
    peer = await actor(),
    staff = await actor(["STAFF"]);
  const view = "?view=activity";
  const summary = "?view=activityTopics";
  const study = { topic: "Study", unreadCount: 1 };
  const events = { topic: "Events", unreadCount: 1 };
  await request(api.app.getHttpServer())
    .get(board + summary)
    .expect(401);
  await staff.get(summary).expect(403);
  for (const extra of [
    "topic=Study",
    "course=CS101",
    "thread=" + uuid(),
    "cursor=" + uuid(),
    "accountId=" + peer.account.id,
    "view=activity",
    "review=1",
  ]) {
    await owner.get(summary + "&" + extra).expect(400);
  }
  const root = await post(owner);
  const eventAt = new Date((Math.floor(Date.now() / 60000) + 60) * 60000)
    .toISOString()
    .replace(".000Z", "Z");
  const event = await post(author, {
    ...publish("Workshop @" + owner.account.username),
    topic: "Events",
    eventAt,
  });
  await owner.send({ action: "save", id: event, eventRevision: 0 }).expect(200);
  const reply = await post(author, {
    action: "reply",
    parentId: root,
    message: "Join us @" + owner.account.username + " @" + peer.account.username,
  });
  await author.send({ action: "cancelEvent", id: event, eventRevision: 0 }).expect(200);
  await staff.get(view).expect(403);
  for (const arg of [
    "accountId=" + peer.account.id,
    "thread=" + root,
    "topic=Study&topic=Events",
    "topic=Study&course=CSC101",
    "topic=Unknown",
    "course=CSC101",
    "view=mine",
  ]) {
    await owner.get(view + "&" + arg).expect(400);
  }
  const expected = (id, pendingMention, pendingReply, pendingEvent) =>
    expect.objectContaining({ id, pendingMention, pendingReply, pendingEvent });
  expect(await items(author, summary)).toEqual([]);
  expect(await items(peer, summary)).toEqual([study]);
  expect(await items(phone, summary)).toEqual([events, study]);
  expect(await items(author, view)).toEqual([]);
  expect(await items(peer, view)).toEqual([expected(reply, true, false, false)]);
  expect(await items(phone, view)).toEqual([
    expected(reply, true, true, false),
    expected(event, true, false, true),
  ]);
  expect(await items(phone, view + "&topic=Study")).toEqual([expected(reply, true, true, false)]);
  expect(await items(phone, view + "&topic=Events")).toEqual([expected(event, true, false, true)]);
  expect(await items(peer, view + "&topic=Events")).toEqual([]);
  expect(await items(phone, view + "&topic=Gigs")).toEqual([]);
  for (const p of await items(owner, thread(root))) {
    for (const key of ["pendingMention", "pendingReply", "pendingEvent"])
      expect(p).not.toHaveProperty(key);
  }
  await owner.send({ action: "readMention", id: reply }).expect(200);
  await phone.send({ action: "readEvent", id: event, eventRevision: 0 }).expect(409);
  expect(await items(phone, view)).toEqual([
    expected(reply, false, true, false),
    expected(event, true, false, true),
  ]);
  expect(await items(phone, summary)).toEqual([events, study]);
  await phone.send({ action: "readReply", id: reply }).expect(200);
  expect(await items(owner, summary)).toEqual([events]);
  await owner.send({ action: "readEvent", id: event, eventRevision: 1 }).expect(200);
  expect(await items(phone, view)).toEqual([expected(event, true, false, false)]);
  await phone.send({ action: "readMention", id: event }).expect(200);
  expect(await items(owner, view)).toEqual([]);
  expect(await items(phone, summary)).toEqual([]);
  expect(await items(peer, summary)).toEqual([study]);
  expect(await items(peer, view)).toEqual([expected(reply, true, false, false)]);
  await owner.send({ action: "unreadReply", id: reply }).expect(200);
  expect(await items(phone, view)).toEqual([expected(reply, false, true, false)]);
  expect(await items(phone, summary)).toEqual([study]);
  await author.send({ action: "block", id: root }).expect(200);
  expect(await items(phone, summary)).toEqual([]);
  expect(await items(phone, view + "&topic=Study")).toEqual([]);
  expect(await items(phone, view)).toEqual([]);
});

// Exercise the listening server and disposable MySQL with overlapping inboxes.
// Seed history directly so this measures reads independently of publishing quotas.
test("concurrent activity pages isolate private marks across 1,000 posts and topic filters", async () => {
  const url = new URL(process.env.DATABASE_URL);
  expect([url.hostname, url.pathname]).toEqual(["127.0.0.1", "/soko_integration"]);
  const author = await actor();
  const readers = [];
  for (let i = 0; i < 8; i++) readers.push(await actor());
  const message = readers.map((r) => "@" + r.account.username).join(" ");
  const topics = ["Study", "Events", "Exchange", "Gigs", "Lost & found"];
  const cooperativeId = "campus";
  const ids = Array.from({ length: 1000 }, uuid).sort().reverse();
  // Equal publication times force the ID tie-breaker on every single page.
  const rows = ids.map((id, i) => ({
    id,
    cooperativeId,
    authorId: author.account.id,
    message,
    topic: topics[i % topics.length],
    createdAt: new Date("2026-12-01T09:00:00Z"),
    ...(topics[i % topics.length] === "Events"
      ? { eventAt: new Date("2027-01-01T09:00:00Z"), eventRevision: 1 }
      : {}),
  }));
  const histories = [];
  try {
    await database.campusPost.createMany({ data: rows });
    for (const [index, reader] of readers.entries()) {
      const accountId = reader.account.id;
      const mentions = [],
        bookmarks = [],
        expected = [];
      for (const [i, { id, topic }] of rows.entries()) {
        const pendingMention = (i + index) % 4 !== 0;
        const saved = topic === "Events";
        const pendingEvent = saved && (i + index) % 3 !== 0;
        mentions.push({ cooperativeId, accountId, postId: id, isRead: !pendingMention });
        if (saved)
          bookmarks.push({
            cooperativeId,
            accountId,
            postId: id,
            seenEventRevision: pendingEvent ? 0 : 1,
          });
        if (pendingMention || pendingEvent)
          expected.push({ id, topic, pendingMention, pendingEvent, pendingReply: false, saved });
      }
      await database.campusMention.createMany({ data: mentions });
      await database.campusBookmark.createMany({ data: bookmarks });
      histories.push(expected);
    }
    for (const [i, reader] of readers.entries()) {
      const counts = topics.map((topic) => ({
        topic,
        unreadCount: histories[i].filter((p) => p.topic === topic).length,
      }));
      counts.sort((a, b) => b.unreadCount - a.unreadCount || a.topic.localeCompare(b.topic));
      expect(await items(reader, "?view=activityTopics")).toEqual(counts);
    }
    for (const filtered of [false, true]) {
      const samples = [];
      const start = performance.now();
      const results = await Promise.allSettled(
        readers.map(async (reader, index) => {
          for (const topic of filtered ? topics : [""]) {
            const expected = histories[index].filter((p) => !topic || p.topic === topic);
            const query = "?view=activity" + (topic ? "&topic=" + encodeURIComponent(topic) : "");
            let cursor = "";
            for (let offset = 0; offset < expected.length; offset += 20) {
              const began = performance.now();
              const response = await reader.get(query + cursor);
              samples.push(performance.now() - began);
              expect(response.status).toBe(200);
              expect(response.headers["cache-control"]).toBe("no-store");
              const page = expected.slice(offset, offset + 20);
              const actual = response.body.items.map(
                ({ id, topic, pendingMention, pendingEvent, pendingReply, saved }) => ({
                  id,
                  topic,
                  pendingMention,
                  pendingEvent,
                  pendingReply,
                  saved,
                }),
              );
              expect(actual).toEqual(page);
              const next = offset + 20 < expected.length ? page.at(-1).id : null;
              expect(response.body.next).toBe(next);
              cursor = "&cursor=" + next;
            }
          }
        }),
      );
      const failure = results.find((r) => r.status === "rejected");
      if (failure) throw failure.reason;
      const durationMs = Math.round(performance.now() - start);
      samples.sort((a, b) => a - b);
      console.log(
        JSON.stringify({
          operation: "activity-baseline",
          filtered,
          readers: readers.length,
          posts: rows.length,
          requests: samples.length,
          durationMs,
          p95Ms: Number(samples[Math.ceil(samples.length * 0.95) - 1].toFixed(2)),
        }),
      );
    }
  } finally {
    // Post foreign keys cascade to only these fixtures' marks and bookmarks.
    await database.campusPost.deleteMany({
      where: { cooperativeId, authorId: author.account.id, id: { in: ids } },
    });
  }
}, 120000);

test("course shortcuts count only the caller's visible saved questions and private marks", async () => {
  const learner = await actor(),
    device = await session(learner.account),
    peer = await actor(),
    writer = await actor(),
    staff = await actor(["STAFF"]);
  const q = "?view=cardCourses";
  await request(api.app.getHttpServer())
    .get(board + q)
    .expect(401);
  await staff.get(q).expect(403);
  for (const extra of [
    "course=CSC101",
    "topic=Study",
    "review=1",
    "view=savedCards",
    "cursor=" + uuid(),
    "thread=" + uuid(),
    "accountId=" + peer.account.id,
  ]) {
    await learner.get(q + "&" + extra).expect(400);
  }
  const card = { ...publish("Example question"), cardAnswer: "Private practice answer" };
  const a = await post(writer, { ...card, courseCode: "csc-101" });
  const b = await post(writer, { ...card, courseCode: "CSC101" });
  const c = await post(writer, { ...card, courseCode: "MAT201" });
  const plain = await post(writer, { ...publish(), courseCode: "BIO201" });
  const unlabelled = await post(writer, card);
  for (const id of [a, b, c, plain, unlabelled])
    await learner.send({ action: "save", id }).expect(200);
  await peer.send({ action: "save", id: a }).expect(200);
  const csc = { courseCode: "CSC101", savedCount: 2, reviewCount: 0 };
  const mat = { courseCode: "MAT201", savedCount: 1, reviewCount: 0 };
  expect(await items(device, q)).toEqual([csc, mat]);
  await learner.send({ action: "markCard", id: c }).expect(200);
  await learner.send({ action: "markCard", id: unlabelled }).expect(200);
  expect(await items(device, q)).toEqual([{ ...mat, reviewCount: 1 }, csc]);
  expect(await items(peer, q)).toEqual([{ ...csc, savedCount: 1 }]);
  expect(await items(writer, q)).toEqual([]);
  const block = await post(learner, { action: "block", id: c });
  expect(await items(device, q)).toEqual([]);
  await learner.send({ action: "unblock", id: block }).expect(200);
  await peer.send(report(c)).expect(200);
  await staff.send(decision("remove", c)).expect(200);
  expect(await items(device, q)).toEqual([csc]);
  await device.send({ action: "unsave", id: a }).expect(200);
  expect(await items(learner, q)).toEqual([{ ...csc, savedCount: 1 }]);
  await learner.send({ action: "clearSaved" }).expect(200);
  expect(await items(device, q)).toEqual([]);
});

test("course shortcuts are bounded and break count ties by code without truncating practice", async () => {
  const reader = await actor(),
    author = await actor();
  const rows = Array.from({ length: 14 }, (_, index) => ({
    id: uuid(),
    authorId: author.account.id,
    cooperativeId: "campus",
    topic: "Study",
    message: "Question",
    cardAnswer: "Solution",
    courseCode: "CS" + (100 + index),
  }));
  await database.campusPost.createMany({ data: rows });
  await database.campusBookmark.createMany({
    data: rows.map(({ id }, index) => ({
      accountId: reader.account.id,
      cooperativeId: "campus",
      postId: id,
      needsReview: index === 13,
    })),
  });
  const result = (await reader.get("?view=cardCourses").expect(200)).body;
  expect(result.next).toBeNull();
  expect(result.items.map((c) => c.courseCode)).toEqual(
    [rows[13], ...rows.slice(0, 11)].map((p) => p.courseCode),
  );
  expect(await items(reader, "?view=savedCards&course=CS112")).toEqual([
    expect.objectContaining({ id: rows[12].id }),
  ]);
});

// Use separate writer and reader sessions. Every read below follows its own
// committed change while the other students are still using the same rows.
test("sustained study and inbox traffic keeps private marks separate across devices", async () => {
  const url = new URL(process.env.DATABASE_URL);
  expect([url.protocol, url.hostname, url.pathname]).toEqual([
    "mysql:",
    "127.0.0.1",
    "/soko_integration",
  ]);
  const author = await actor();
  const learners = [];
  for (let i = 0; i < 8; i++) {
    const writer = await actor();
    learners.push({ writer, reader: await session(writer.account) });
  }
  const rounds = 60;
  const cooperativeId = "campus";
  const authorId = author.account.id;
  const courses = Array.from({ length: 10 }, (_, i) => "CS" + (100 + i));
  const cards = Array.from({ length: 1000 }, (_, i) => ({
    id: uuid(),
    cooperativeId,
    authorId,
    topic: "Study",
    message: "Review question " + i,
    cardAnswer: "Example answer",
    courseCode: courses[i % courses.length],
    createdAt: new Date(Date.UTC(2026, 11, 1) - 1000 * i),
  }));
  const target = cards[0].id;
  const samples = { write: [], replay: [], practice: [], courses: [], activity: [] };
  async function timed(kind, request) {
    const start = performance.now();
    const response = await request.timeout({ deadline: 10000 });
    samples[kind].push(performance.now() - start);
    expect(response.status).toBe(200);
    if (kind === "write" || kind === "replay") return response.body.id;
    expect(response.headers["cache-control"]).toBe("no-store");
    return response.body.items;
  }
  const ids = cards.map((c) => c.id);
  try {
    const notice = await post(
      author,
      publish(learners.map(({ writer }) => "@" + writer.account.username).join(" ")),
    );
    ids.push(notice);
    await database.campusPost.createMany({ data: cards });
    for (const [index, { writer }] of learners.entries()) {
      // Give each student a distinct number of older marks in every course.
      await database.campusBookmark.createMany({
        data: cards.map(({ id }, i) => ({
          cooperativeId,
          accountId: writer.account.id,
          postId: id,
          needsReview: i >= courses.length && i < courses.length * (2 * index + 1),
        })),
      });
    }

    const start = performance.now();
    const results = await Promise.allSettled(
      learners.map(async ({ writer, reader }, index) => {
        let previous;
        for (let round = 0; round < rounds; round++) {
          const began = performance.now();
          const marked = (round + index) % 2 === 0;
          const read = (round + Math.floor(index / 2)) % 2 === 0;
          const card = { action: marked ? "markCard" : "unmarkCard", id: target, key: uuid() };
          const mention = {
            action: read ? "readMention" : "unreadMention",
            id: notice,
            key: uuid(),
          };
          expect(await timed("write", writer.send(card))).toBe(target);
          // An old successful command arriving on the second device must not
          // undo a later decision, even when many people mark the same card.
          if (round % 10 === 9) expect(await timed("replay", reader.send(previous))).toBe(target);
          previous = card;
          const practice = await timed("practice", reader.get("?view=savedCards&course=CS100"));
          expect(practice).toHaveLength(1);
          expect(practice[0]).toMatchObject({ id: target, needsReview: marked, saved: true });
          expect(Object.hasOwn(practice[0], "cardAnswer")).toBe(false);

          expect(await timed("write", writer.send(mention))).toBe(notice);
          const inbox = await timed("activity", reader.get("?view=activity&topic=Study"));
          expect(
            inbox.map((p) => [p.id, p.pendingMention, p.pendingReply, p.pendingEvent]),
          ).toEqual(read ? [] : [[notice, true, false, false]]);
          const summary = await timed("courses", reader.get("?view=cardCourses"));
          expect(summary).toEqual(
            courses.map((courseCode) => ({
              courseCode,
              savedCount: 100,
              reviewCount: 2 * index + Number(marked && courseCode === "CS100"),
            })),
          );
          // One cycle per second at most. Never catch up with a burst.
          await delay(Math.max(0, 1000 - (performance.now() - began)));
        }
      }),
    );
    const durationMs = Math.round(performance.now() - start);
    const failure = results.find((r) => r.status === "rejected");
    if (failure) throw failure.reason;
    for (const { writer } of learners) {
      const accountId = writer.account.id;
      expect(
        await database.commandResult.count({
          where: { cooperativeId, actorId: accountId, operation: "board" },
        }),
      ).toBe(rounds * 2);
      expect(await database.campusBookmark.count({ where: { cooperativeId, accountId } })).toBe(
        cards.length,
      );
    }
    const metrics = {};
    for (const [kind, times] of Object.entries(samples)) {
      times.sort((a, b) => a - b);
      expect(times).toHaveLength(
        learners.length *
          (kind === "replay" ? rounds / 10 : kind === "write" ? rounds * 2 : rounds),
      );
      metrics[kind] = {
        requests: times.length,
        p95Ms: Number(times[Math.ceil(times.length * 0.95) - 1].toFixed(2)),
      };
    }
    const [mysql] = await database.$queryRaw`SELECT VERSION() AS version`;
    console.log(
      JSON.stringify({
        operation: "study-mixed",
        learners: learners.length,
        rounds,
        bookmarks: learners.length * cards.length,
        durationMs,
        metrics,
        node: process.version,
        mysql: mysql.version,
        cpu: cpus()[0]?.model,
        parallelism: availableParallelism(),
      }),
    );
  } finally {
    await database.campusPost.deleteMany({ where: { cooperativeId, authorId, id: { in: ids } } });
  }
}, 150000);
