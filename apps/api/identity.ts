import { googleSubject } from "./google";
import {
  Body,
  Controller,
  Get,
  HttpException,
  Param,
  Post,
  Req,
  Res,
  HttpCode,
} from "@nestjs/common";
import { ApiBody, ApiOkResponse, ApiHeader } from "@nestjs/swagger";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  campus,
  database,
  digest,
  hashPassword,
  lockAccount,
  matches,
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
  return (
    req.headers.cookie
      ?.split(/; */)
      .find((s) => s.startsWith(name + "="))
      ?.slice(name.length + 1) ?? ""
  );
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
@Controller("identity")
export class IdentityController {
  private attempts = new Map<string, number[]>();
  private limit(req: Request, key: string, max: number) {
    const now = Date.now();
    const recent = (this.attempts.get(key) ?? []).filter((time) => time > now - 60000);
    if (recent.length >= max) fail(req, 429, "TRY_LATER");
    this.attempts.set(key, [...recent, now]);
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
    const nonce = cookie(req, "nonce") || token();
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
    if (actor.cooperativeId !== cooperative || !actor.roles.some((value) => value === role))
      fail(req, 403, "DENIED");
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
    const raw = session(req),
      nonce = cookie(req, "nonce");
    if (
      req.headers.origin !== "http://127.0.0.1:" + process.env.WEB_PORT ||
      !nonce ||
      req.headers["x-csrf"] !== digest(nonce + ":" + raw)
    )
      fail(req, 403, "REFRESH");
    const { action, username, password, next } = validate(req, body);
    if (action === "logout") {
      await database.session.deleteMany({ where: { digest: digest(raw) } });
      write(res, "soko", "");
      return { ok: true };
    }
    this.limit(req, "ip:" + req.socket.remoteAddress, 30);
    if (action === "signup") {
      this.limit(req, "signup:" + req.socket.remoteAddress, 6);
      if (await resolveSession(raw)) fail(req, 409, "SIGNED_IN");
      if (!(await registerBuyer(username, password)))
        fail(req, 409, "USERNAME_UNAVAILABLE", { username: "Choose another username." });
      return { ok: true };
    }
    if (action === "login" || action === "google") {
      let account: Awaited<ReturnType<typeof googleBuyer>>;
      if (action === "google") {
        this.limit(req, "google:" + req.socket.remoteAddress, 6);
        const clientId = process.env.GOOGLE_CLIENT_ID;
        if (!clientId) fail(req, 503, "GOOGLE_DISABLED");
        if (await resolveSession(raw)) fail(req, 409, "SIGNED_IN");
        const subject = await googleSubject(
          body.credential ?? "",
          clientId,
          digest("google:" + nonce),
        );
        if (!subject) fail(req, 401, "INVALID_GOOGLE");
        account = await googleBuyer(subject);
      } else {
        this.limit(req, "login:" + username, 6);
        account = await database.account.findUnique({ where: { username } });
        if (
          account?.passwordHash.startsWith("google:") ||
          !(await matches(password, account?.passwordHash))
        )
          fail(req, 401, "INVALID_LOGIN");
      }
      if (!account) fail(req, 401, "INVALID_LOGIN");
      const authenticated = account;
      const value = token();
      await database.$transaction(async (tx) => {
        await lockAccount(tx, authenticated.id);
        const active = await tx.account.findFirst({
          where: {
            id: authenticated.id,
            passwordHash: authenticated.passwordHash,
            memberships: { some: { cooperativeId: campus, active: true, grants: { some: {} } } },
          },
        });
        if (!active) fail(req, 401, "INVALID_LOGIN");
        await tx.session.deleteMany({
          where: { OR: [{ digest: digest(raw) }, { expiresAt: { lte: new Date() } }] },
        });
        await tx.session.create({
          data: {
            digest: digest(value),
            accountId: authenticated.id,
            expiresAt: new Date(Date.now() + 28800000),
          },
        });
      });
      write(res, "soko", value);
    } else {
      const actor = await resolveSession(raw);
      if (!actor) fail(req, 401, "SIGN_IN");
      this.limit(req, "change:" + actor.id, 6);
      const account = await database.account.findUniqueOrThrow({ where: { id: actor.id } });
      if (
        account.passwordHash.startsWith("google:") ||
        !(await matches(password, account.passwordHash))
      )
        fail(req, 401, "CURRENT_PASSWORD");
      if (password === next)
        fail(req, 400, "NEW_PASSWORD", { newPassword: "Choose a different password." });
      const passwordHash = await hashPassword(next);
      await database.$transaction(async (tx) => {
        await lockAccount(tx, actor.id);
        if (!(await resolveSession(raw, tx))) fail(req, 401, "SIGN_IN");
        await tx.account.update({ where: { id: actor.id }, data: { passwordHash } });
        await tx.session.deleteMany({ where: { accountId: actor.id } });
        await tx.identityAudit.create({
          data: { actor: actor.id, subject: actor.username, action: "password" },
        });
      });
      write(res, "soko", "");
    }
    return { ok: true };
  }
}
