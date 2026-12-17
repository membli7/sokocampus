import request from "supertest";
import { database as db, manage, token } from "@soko/db";
import { createApi } from "./api.js";

export async function buyerApi(clock) {
  process.env.WEB_PORT = "3100";
  const { app } = await createApi(undefined, clock);
  const path = "/api/v1/basket",
    identity = "/api/v1/identity";
  const password = token();
  async function signed(role) {
    const username = "pk-" + token().slice(0, 12);
    await manage("tests", "create", username, [role], password);
    return loginAs(username, app);
  }
  async function loginAs(username, server) {
    const http = request.agent(server.getHttpServer());
    const origin = "http://127.0.0.1:3100";
    const anonymous = await http.get(identity).expect(200);
    const login = await http
      .post(identity)
      .set("Origin", origin)
      .set("X-CSRF", anonymous.body.csrf)
      .send({ action: "login", username, password })
      .expect(200);
    const csrf = login.body.csrf ?? (await http.get(identity)).body.csrf;
    const { id } = await db.account.findUniqueOrThrow({ where: { username } });
    return {
      username,
      id,
      http,
      shop: (route, body) =>
        http
          .post("/api/v1/shop/" + route)
          .set("Origin", origin)
          .set("X-CSRF", csrf)
          .send(body),
      command: (body) =>
        http.post("/api/v1/orders").set("Origin", origin).set("X-CSRF", csrf).send(body),
      save: (body) => http.post(path).set("Origin", origin).set("X-CSRF", csrf).send(body),
    };
  }

  return { app, signed, path, loginAs };
}
