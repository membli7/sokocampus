import { AttemptLimiter } from "./attempts";
import { googleSubject } from "./google";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  Body,
  Injectable,
  Controller,
  Get,
  HttpException,
  Param,
  Post,
  Req,
  Res,
  HttpCode,
  type OnModuleDestroy,
} from "@nestjs/common";
import { ApiBody, ApiOkResponse, ApiHeader } from "@nestjs/swagger";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  hasGrant,
  accounts,
  logout,
  issueSession,
  digest,
  registerBuyer,
  googleBuyer,
  resolveSession,
  Role,
  token,
  validName,
  validPassword,
} from "@soko/db";
export type Request = IncomingMessage & { requestId: string };
export function fail(
  req: Request,
  status: number,
  code: string,
  fieldErrors: Record<string, string> = {},
): never {
  throw new HttpException({ code, fieldErrors, requestId: req.requestId }, status);
}
function cookie(req: Request, name: string) {
  const values =
    req.headers.cookie?.split(/; */).filter((part) => part.startsWith(name + "=")) ?? [];
  const value = values.length === 1 ? values[0]?.slice(name.length + 1) : undefined;
  return value && /^[a-f0-9]{64}$/.test(value) ? value : "";
}
export const session = (req: Request) => cookie(req, "soko");
function write(res: ServerResponse, name: string, value: string) {
  res.setHeader(
    "Set-Cookie",
    name +
      "=" +
      value +
      "; HttpOnly; SameSite=Strict; Path=/api/v1; Max-Age=" +
      (value ? 28800 : 0) +
      (process.env.NODE_ENV === "production" ? "; Secure" : ""),
  );
}
const text = { type: "string" };
const roles = { type: "array", items: { type: "string", enum: Object.values(Role) } };
const ok = {
  schema: { type: "object", required: ["ok"], properties: { ok: { type: "boolean" } } },
};
const actions = ["login", "logout", "password", "signup", "google"];
type Command = {
  credential?: string;
  action: string;
  username?: string;
  password?: string;
  newPassword?: string;
};
function validate(req: Request, body: Command) {
  if (!body || !actions.includes(body.action)) fail(req, 400, "INVALID_ACTION");
  if (body.action === "google") {
    if (Object.keys(body).some((k) => k !== "action" && k !== "credential"))
      fail(req, 400, "UNKNOWN_FIELD");
    if (typeof body.credential !== "string" || !body.credential || body.credential.length > 8192)
      fail(req, 400, "INVALID_INPUT");
    return { action: "google", username: "", password: "", next: "" };
  }
  const fields =
    body.action === "login" || body.action === "signup"
      ? ["action", "username", "password"]
      : body.action === "password"
        ? ["action", "password", "newPassword"]
        : ["action"];
  if (Object.keys(body).some((k) => !fields.includes(k))) fail(req, 400, "UNKNOWN_FIELD");
  for (const field of fields) {
    const value = body[field as keyof Command];
    if (
      typeof value !== "string" ||
      !(field === "action" || (field === "username" ? validName(value) : validPassword(value)))
    )
      fail(req, 400, "INVALID_INPUT", {
        [field]:
          field === "username"
            ? "Start with a lowercase letter. Use 3-40 lowercase letters, numbers or hyphens."
            : "Use 12 to 128 characters.",
      });
  }
  return {
    action: body.action,
    username: body.username ?? "",
    password: body.password ?? "",
    next: body.newPassword ?? "",
  };
}
@Injectable()
export class BrowserSession {
  // The local proxy shares one socket address across browsers. Authenticate the
  // existing nonce before using it as a client key, even on direct API calls.
  private readonly nonceKey = randomBytes(32);
  signNonce(id: string) {
    return id + createHmac("sha256", this.nonceKey).update(id).digest("hex").slice(0, 32);
  }
  browserNonce(req: Request) {
    const value = cookie(req, "nonce");
    if (!value) return "";
    const signed = this.signNonce(value.slice(0, 32));
    return timingSafeEqual(Buffer.from(value), Buffer.from(signed)) ? value : "";
  }

  verify(req: Request) {
    const raw = session(req),
      nonce = this.browserNonce(req);
    if (
      req.headers.origin !== "http://127.0.0.1:" + process.env.WEB_PORT ||
      !nonce ||
      req.headers["x-csrf"] !== digest(nonce + ":" + raw)
    )
      fail(req, 403, "REFRESH");
    return { raw, nonce };
  }
}
@Controller("identity")
export class IdentityController implements OnModuleDestroy {
  constructor(private readonly browser: BrowserSession) {}
  private readonly attempts = new AttemptLimiter();
  onModuleDestroy() {
    this.attempts.close();
  }
  private limit(req: Request, key: string, max: number) {
    if (!this.attempts.allow(key, max)) fail(req, 429, "TRY_LATER");
  }
  @Get()
  @ApiOkResponse({
    schema: {
      type: "object",
      required: ["csrf", "roles"],
      properties: { csrf: text, username: text, roles, googleClientId: text, googleNonce: text },
    },
  })
  async me(
    @Req() req: Request,
    @Res({ passthrough: true }) res: ServerResponse,
  ): Promise<{
    googleClientId?: string;
    googleNonce?: string;
    csrf: string;
    username?: string;
    roles: Role[];
  }> {
    const account = await resolveSession(session(req));
    const nonce = this.browser.browserNonce(req) || this.browser.signNonce(token().slice(0, 32));
    write(res, "nonce", nonce);
    return {
      ...(process.env.GOOGLE_CLIENT_ID && !account
        ? { googleClientId: process.env.GOOGLE_CLIENT_ID, googleNonce: digest("google:" + nonce) }
        : {}),
      csrf: digest(nonce + ":" + session(req)),
      username: account?.username,
      roles: account?.roles ?? [],
    };
  }

  @Get(":cooperative/:role")
  @ApiOkResponse(ok)
  async access(
    @Req() req: Request,
    @Param("cooperative") cooperative: string,
    @Param("role") role: string,
  ) {
    const actor = await resolveSession(session(req));
    if (!actor) fail(req, 401, "SIGN_IN");
    if (!hasGrant(actor, cooperative, role)) fail(req, 403, "DENIED");
    return { ok: true };
  }

  @Post()
  @HttpCode(200)
  @ApiHeader({ name: "X-CSRF", required: true })
  @ApiBody({
    schema: {
      type: "object",
      required: ["action"],
      additionalProperties: false,
      properties: {
        action: { type: "string", enum: actions },
        credential: text,
        username: text,
        password: text,
        newPassword: text,
      },
    },
  })
  @ApiOkResponse(ok)
  async command(
    @Req() req: Request,
    @Res({ passthrough: true }) res: ServerResponse,
    @Body() body: Command,
  ) {
    const { raw, nonce } = this.browser.verify(req);
    const { action, username, password, next } = validate(req, body);
    if (action === "logout") {
      await logout(raw);
      write(res, "soko", "");
      return { ok: true };
    }
    const client = digest(nonce);
    this.limit(req, "browser:" + client, 30);
    if (action === "signup") {
      this.limit(req, "signup:" + client, 6);
      if (await resolveSession(raw)) fail(req, 409, "SIGNED_IN");
      if (!(await registerBuyer(username, password)))
        fail(req, 409, "USERNAME_UNAVAILABLE", { username: "Choose another username." });
      return { ok: true };
    }
    if (action === "login" || action === "google") {
      let value: string | null;
      if (action === "google") {
        this.limit(req, "google:" + client, 6);
        const clientId = process.env.GOOGLE_CLIENT_ID;
        if (!clientId) fail(req, 503, "GOOGLE_DISABLED");
        if (await resolveSession(raw)) fail(req, 409, "SIGNED_IN");
        const subject = await googleSubject(
          body.credential ?? "",
          clientId,
          digest("google:" + nonce),
        );
        if (!subject) fail(req, 401, "INVALID_GOOGLE");
        const account = await googleBuyer(subject);
        value = account ? await issueSession(account, raw) : null;
      } else {
        this.limit(req, "login:" + username, 6);
        value = await accounts.login(username, password, raw);
      }
      if (!value) fail(req, 401, "INVALID_LOGIN");
      write(res, "soko", value);
    } else {
      const actor = await resolveSession(raw);
      if (!actor) fail(req, 401, "SIGN_IN");
      this.limit(req, "change:" + actor.id, 6);
      const result = await accounts.change(actor.id, raw, password, next);
      if (result === "NEW_PASSWORD")
        fail(req, 400, result, { newPassword: "Choose a different password." });
      if (result !== "OK") fail(req, 401, result);
      write(res, "soko", "");
    }
    return { ok: true };
  }
}
