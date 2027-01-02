import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import request from "supertest";
import { createApi } from "../tests/support/api.js";
import { backend } from "./backend.js";
import { checkLearnerViews } from "./recovery-checks.js";

const identity = "/api/v1/identity";
const board = "/api/v1/board";

async function login(server, username, password) {
  const browser = request.agent(server);
  const { body } = await browser.get(identity).expect(200);
  const login = await browser
    .post(identity)
    .set("Origin", "http://127.0.0.1:3100")
    .set("X-CSRF", body.csrf)
    .send({ action: "login", username, password })
    .expect(200);
  const cookie = login.headers["set-cookie"]?.[0]?.split(";")[0];
  assert.ok(/^soko=[a-f0-9]{64}$/.test(cookie), "Missing session cookie");
  return cookie;
}

async function views(server, cookie) {
  const result = {};
  for (const name of [
    "mentions",
    "unreadMentions",
    "activity",
    "activityTopics",
    "appliedGigs",
    "cardCourses",
    "savedCards",
    "reviewCards",
    "eventUpdates",
    "replies",
    "unreadReplies",
  ]) {
    const { body } = await request(server)
      .get(`${board}?view=${name}`)
      .set("Cookie", cookie)
      .expect("Cache-Control", /no-store/)
      .expect(200);
    assert.equal(body.verifiedOnly, true);
    assert.equal(body.next, null);
    result[name] = body.items;
  }
  return result;
}

export async function captureSession(env, password) {
  const { app } = await createApi(undefined, undefined, env);
  try {
    const server = app.getHttpServer();
    const prior = await login(server, "learner-a", password);
    checkLearnerViews(await views(server, prior), "learner-a");
    return prior;
  } finally {
    await app.close();
  }
}

async function withReadyWorker(server, env, check) {
  const ready = "/api/v1/health/ready";
  await request(server).get(ready).expect(503);
  const worker = backend("worker", env, "ignore");
  const exit = once(worker, "exit");
  try {
    await once(worker, "spawn");
    for (let i = 0; i < 50; i++) {
      const { status } = await request(server).get(ready);
      if (status === 200) {
        await check();
        assert.equal(worker.exitCode, null);
        return;
      }
      assert.equal(status, 503);
      await delay(100);
    }
    throw Error("Restored worker did not become ready");
  } finally {
    worker.kill();
    await exit;
  }
}

export async function checkRestoredApi(env, learners, prior) {
  const { app } = await createApi(undefined, undefined, env);
  try {
    const server = app.getHttpServer();
    await request(server).get(`${board}?view=reviewCards`).set("Cookie", prior).expect(401);
    await withReadyWorker(server, env, async () => {
      for (const [i, name] of ["learner-a", "learner-b"].entries()) {
        const cookie = await login(server, name, learners[i]);
        checkLearnerViews(await views(server, cookie), name);
      }
    });
    console.log(
      "Old session rejected. Fresh worker heartbeat and both learners' private views verified.",
    );
  } finally {
    await app.close();
  }
}
