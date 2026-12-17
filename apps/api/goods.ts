import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import type { Goods } from "@soko/db";
import { fail, type Request } from "./identity";

export class GoodsInput {
  @ApiProperty({ enum: ["receive", "refund"] }) operation!: "receive" | "refund";
  @ApiProperty() lineId!: string;
  @ApiProperty() reference!: string;
  @ApiProperty() key!: string;
  @ApiPropertyOptional() accepted?: number;
  @ApiPropertyOptional() rejected?: number;
  @ApiPropertyOptional() reason?: string;
  @ApiPropertyOptional() quantity?: number;
  @ApiPropertyOptional({ description: "Omit to preview. Return the preview token to confirm." })
  confirmation?: string;
}
export class GoodsResponse {
  @ApiProperty() amount!: string;
  @ApiProperty() extraCentUnits!: number;
  @ApiProperty() outstanding!: number;
  @ApiProperty() advance!: string;
  @ApiProperty() confirmation!: string;
  @ApiPropertyOptional() recordId?: string;
  @ApiPropertyOptional() batchId?: string;
}

export function parseGoods(req: Request, body: GoodsInput): Goods {
  if (!body || !["receive", "refund"].includes(body.operation)) fail(req, 400, "INVALID_ACTION");
  const { lineId, key, confirmation, operation } = body;
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  const fields = [
    "lineId",
    "key",
    "confirmation",
    "operation",
    "reference",
    ...(operation === "receive" ? ["accepted", "rejected", "reason"] : ["quantity"]),
  ];
  if (Object.keys(body).some((k) => !fields.includes(k))) fail(req, 400, "UNKNOWN_FIELD");
  if (
    typeof lineId !== "string" ||
    !uuid.test(lineId) ||
    typeof key !== "string" ||
    !uuid.test(key) ||
    (confirmation !== undefined &&
      (typeof confirmation !== "string" || !/^[a-f0-9]{64}$/.test(confirmation)))
  )
    fail(req, 400, "INVALID_INPUT");
  const reference = typeof body.reference === "string" ? body.reference.trim() : "";
  if (!reference || reference.length > 120)
    fail(req, 400, "INVALID_INPUT", { reference: "Enter a reference of up to 120 characters." });
  const counts = operation === "receive" ? [body.accepted, body.rejected] : [body.quantity];
  if (!counts.every((n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0))
    fail(req, 400, "INVALID_QUANTITY");
  const base = { lineId, key, reference, confirmation };
  if (operation === "refund") return { ...base, operation, quantity: body.quantity ?? -1 };
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (
    (body.reason !== undefined && typeof body.reason !== "string") ||
    reason.length > 500 ||
    ((body.rejected ?? 0) > 0 && !reason)
  )
    fail(req, 400, "INVALID_INPUT", { reason: "Explain rejected units in up to 500 characters." });
  return {
    ...base,
    operation,
    accepted: body.accepted ?? -1,
    rejected: body.rejected ?? -1,
    reason,
  };
}
