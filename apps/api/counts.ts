import { Body, Controller, Get, HttpCode, Inject, Post, Query, Req } from "@nestjs/common";
import {
  ApiBody,
  ApiHeader,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
} from "@nestjs/swagger";
import { shopBatches, changeStock, type CountCommand } from "@soko/db";
import { BrowserSession, fail, session, type Request } from "./identity";

class PendingCount {
  @ApiProperty() id!: string;
  @ApiProperty() expected!: number;
  @ApiProperty() observed!: number;
  @ApiProperty() spoiled!: number;
  @ApiProperty() reason!: string;
  @ApiProperty() createdAt!: string;
}
class BatchRow {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() reference!: string;
  @ApiProperty() unit!: string;
  @ApiProperty() createdAt!: string;
  @ApiProperty() version!: number;
  @ApiProperty() onHand!: number;
  @ApiProperty() reserved!: number;
  @ApiProperty() blocked!: boolean;
  @ApiPropertyOptional({ type: PendingCount }) pending?: PendingCount;
  @ApiPropertyOptional() lossCost?: string;
  @ApiPropertyOptional() issue?: string;
}
class BatchList {
  @ApiProperty({ type: BatchRow, isArray: true }) items!: BatchRow[];
  @ApiPropertyOptional() next?: string;
}
class CountInput {
  @ApiProperty() batchId!: string;
  @ApiProperty() version!: number;
  @ApiProperty() key!: string;
  @ApiProperty({ enum: ["count", "approve"] }) action!: "count" | "approve";
  @ApiPropertyOptional() expected?: number;
  @ApiPropertyOptional() observed?: number;
  @ApiPropertyOptional() spoiled?: number;
  @ApiPropertyOptional() reason?: string;
  @ApiPropertyOptional() countId?: string;
}
class CountResult {
  @ApiProperty() countId!: string;
  @ApiProperty() onHand!: number;
  @ApiProperty() blocked!: boolean;
  @ApiPropertyOptional() lossId?: string;
  @ApiPropertyOptional() cost?: string;
  @ApiPropertyOptional() units?: number;
}
function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
}
function quantity(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2147483647;
}
function parse(req: Request, body: CountInput): CountCommand {
  if (!body || !["count", "approve"].includes(body.action)) fail(req, 400, "INVALID_ACTION");
  const { action, batchId, version, key, countId, expected, observed, spoiled, reason = "" } = body;
  if (!uuid(batchId) || !uuid(key) || !quantity(version)) fail(req, 400, "INVALID_INPUT");
  const fields = [
    "batchId",
    "version",
    "key",
    "action",
    ...(action === "count" ? ["expected", "observed", "spoiled", "reason"] : ["countId"]),
  ];
  if (Object.keys(body).some((k) => !fields.includes(k))) fail(req, 400, "UNKNOWN_FIELD");
  if (action === "approve") {
    if (!uuid(countId)) fail(req, 400, "INVALID_INPUT");
    return { action, batchId, version, key, countId };
  }
  if (!quantity(expected) || !quantity(observed) || !quantity(spoiled) || spoiled > observed)
    fail(req, 400, "INVALID_QUANTITY", {
      observed: "Include spoiled units in the physical total.",
    });
  if (typeof reason !== "string" || reason.trim().length > 500)
    fail(req, 400, "INVALID_REASON", { reason: "Use up to 500 characters." });
  return { action, batchId, version, key, expected, observed, spoiled, reason: reason.trim() };
}
@Controller("shop/counts")
export class CountsController {
  constructor(@Inject(BrowserSession) private readonly browser: BrowserSession) {}
  @Get()
  @ApiQuery({ name: "cursor", required: false, type: String })
  @ApiOkResponse({ type: BatchList })
  async batches(@Req() req: Request, @Query("cursor") cursor?: string) {
    if (cursor !== undefined && !uuid(cursor)) fail(req, 400, "INVALID_CURSOR");
    const result = await shopBatches(session(req), cursor);
    if (typeof result === "string") fail(req, result === "SIGN_IN" ? 401 : 403, result);
    return result;
  }
  @Post()
  @HttpCode(200)
  @ApiHeader({ name: "X-CSRF", required: true })
  @ApiBody({ type: CountInput })
  @ApiOkResponse({ type: CountResult })
  async change(@Req() req: Request, @Body() body: CountInput) {
    const { raw } = this.browser.verify(req);
    const result = await changeStock(raw, parse(req, body));
    if (typeof result !== "string") return result;
    if (result === "EVIDENCE_REQUIRED")
      fail(req, 400, result, { reason: "Explain the discrepancy or recount." });
    fail(
      req,
      result === "SIGN_IN"
        ? 401
        : result === "DENIED"
          ? 403
          : result === "BATCH_NOT_FOUND"
            ? 404
            : result === "INVALID_QUANTITY"
              ? 400
              : 409,
      result,
    );
  }
}
