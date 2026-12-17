import "./environment.js";
import { generateKeyPairSync, sign } from "node:crypto";
import { createApi } from "../support/api.js";
import { database, token } from "@soko/db";
import request from "supertest";
test("Google accepts signed, browser-bound buyer identities and rejects invalid claims", async () => {
    const saved = process.env.GOOGLE_CLIENT_ID;
    const aud = "100-demo.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_ID = aud;
    process.env.WEB_PORT = "3100";
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const key = { ...publicKey.export({ format: "jwk" }), kid: "fixture", use: "sig", alg: "RS256" };
    const {app}=await createApi({keys:[key]});
    const path = "/api/v1/identity";
    const http = request.agent(app.getHttpServer());
    const sub = token();
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    try {
        async function attempt(change, status, corrupt = false) {
            const { body } = await http.get(path);
            const iat = Math.floor(Date.now() / 1000);
            const claims = {
                iss: "https://accounts.google.com",
                sub,
                aud,
                iat,
                exp: iat + 600,
                nonce: body.googleNonce,
                ...change,
            };
            const data = encode({ alg: "RS256", kid: key.kid }) + "." + encode(claims);
            const sig = sign("RSA-SHA256", Buffer.from(data), privateKey).toString("base64url");
            await http
                .post(path)
                .set("Origin", "http://127.0.0.1:3100")
                .set("X-CSRF", body.csrf)
                .send({ action: "google", credential: data + "." + (corrupt ? "bad" : sig) })
                .expect(status);
        }
        await attempt({ aud: "other" }, 401);
        await attempt({ exp: 0 }, 401);
        await attempt({ nonce: "wrong" }, 401);
        await attempt({}, 401, true);
        await attempt({}, 200);
        const first = (await http.get(path)).body;
        expect(first.roles).toEqual(["BUYER"]);
        await http.get(path + "/campus/STAFF").expect(403);
        await http
            .post(path)
            .set("Origin", "http://127.0.0.1:3100")
            .set("X-CSRF", first.csrf)
            .send({ action: "logout" })
            .expect(200);
        await attempt({}, 200);
        expect((await http.get(path)).body.username).toEqual(first.username);
    }
    finally {
        
        if (saved === undefined)
            delete process.env.GOOGLE_CLIENT_ID;
        else
            process.env.GOOGLE_CLIENT_ID = saved;
        await app.close();
        await database.$disconnect();
    }
}, 30000);
