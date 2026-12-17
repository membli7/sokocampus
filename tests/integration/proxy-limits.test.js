import "./environment.js";
import { createApi } from "../support/api.js";
import { database, digest, manage, token } from "@soko/db";
import { proxy } from "../../apps/web/app/api/v1/proxy.js";
test("proxy isolates browser limits and preserves the shared account limit", async () => {
    const { app } = await createApi();
    const saved = { ...process.env };
    const path = "/api/v1/identity";
    const origin = "http://127.0.0.1:3100";
    const password = token();
    const username = "limits-" + token().slice(0, 10);
    try {
        
        process.env.API_PORT = new URL(app.getHttpServer()).port;
        process.env.WEB_PORT = "3100";
        delete process.env.GOOGLE_CLIENT_ID;
        await manage("tests", "create", username, ["BUYER"], password);
        async function browser() {
            const response = await proxy(new Request(origin + path), path);
            const cookie = response.headers.getSetCookie()[0]?.split(";")[0];
            if (!cookie)
                throw Error("Missing browser cookie");
            const { csrf } = await response.json();
            return (body, forwarded = "192.0.2.1") => proxy(new Request(origin + path, {
                method: "POST",
                headers: {
                    origin,
                    cookie,
                    "x-csrf": csrf,
                    "content-type": "application/json",
                    "x-forwarded-for": forwarded,
                },
                body: JSON.stringify(body),
            }), path);
        }
        const a = await browser();
        const b = await browser();
        const signup = { action: "signup", username: "staff", password };
        const google = { action: "google", credential: "disabled" };
        for (let i = 0; i < 6; i++) {
            expect((await a(signup)).status).toBe(409);
            expect((await a(google)).status).toBe(503);
        }
        expect((await a(signup, "192.0.2.2")).status).toBe(429);
        expect((await a(google)).status).toBe(429);
        expect((await b(signup)).status).toBe(409);
        expect((await b(google)).status).toBe(503);
        const change = { action: "password", password, newPassword: token() };
        for (let i = 0; i < 16; i++)
            expect((await a(change)).status).toBe(401);
        const login = { action: "login", username, password };
        expect((await a(login)).status).toBe(429);
        expect((await b(login)).status).toBe(200);
        const c = await browser();
        for (let i = 0; i < 5; i++)
            expect((await c({ ...login, password: token() })).status).toBe(401);
        const d = await browser();
        expect((await d(login)).status).toBe(429);
        const fake = token();
        const invalid = await proxy(new Request(origin + path, {
            method: "POST",
            headers: {
                origin,
                cookie: "nonce=" + fake,
                "x-csrf": digest(fake + ":"),
                "content-type": "application/json",
            },
            body: JSON.stringify(signup),
        }), path);
        expect(invalid.status).toBe(403);
    }
    finally {
        process.env = saved;
        await app.close();
        await database.$disconnect();
    }
}, 60000);
