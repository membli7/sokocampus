import { GoodsInput, GoodsResponse, parseGoods } from "./goods";
import { Inject, Body, Post, HttpCode, Controller, Get, Req, Query, Res } from "@nestjs/common";
import { ApiBody, ApiHeader, ApiOkResponse, ApiProperty, ApiQuery } from "@nestjs/swagger";
import { incomingDeliveries, recordGoods } from "@soko/db";
import { BrowserSession, fail, session, type Request } from "./identity";
import type { ServerResponse } from "node:http";
class IncomingLine {
  @ApiProperty() id!: string;
  @ApiProperty() reference!: string;
  @ApiProperty() supplier!: string;
  @ApiProperty() product!: string;
  @ApiProperty() grade!: string;
  @ApiProperty() unit!: string;
  @ApiProperty() ordered!: number;
  @ApiProperty() received!: number;
  @ApiProperty() refunded!: number;
  @ApiProperty() outstanding!: number;
}

@Controller("shop")
export class ShopController {
  constructor(@Inject(BrowserSession) private readonly browser: BrowserSession) {}
  @Post("receiving")
  @HttpCode(200)
  @ApiHeader({ name: "X-CSRF", required: true })
  @ApiBody({ type: GoodsInput })
  @ApiOkResponse({ type: GoodsResponse })
  async receiving(@Req() req: Request, @Body() body: GoodsInput): Promise<GoodsResponse> {
    const { raw } = this.browser.verify(req);
    const result = await recordGoods(raw, parseGoods(req, body));
    if (typeof result !== "string") return result;
    const status =
      result === "SIGN_IN"
        ? 401
        : result === "DENIED"
          ? 403
          : result === "LINE_NOT_FOUND"
            ? 404
            : result === "INVALID_QUANTITY" || result === "INVALID_INPUT"
              ? 400
              : 409;
    fail(req, status, result);
  }

  @Get("incoming")
  @ApiQuery({ name: "cursor", required: false, type: String })
  @ApiOkResponse({
    type: IncomingLine,
    isArray: true,
    headers: {
      "X-Next-Cursor": {
        description: "Last line ID when more deliveries are due",
        schema: { type: "string" },
      },
    },
  })
  async incoming(
    @Req() req: Request,
    @Query("cursor") cursor: unknown,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<IncomingLine[]> {
    const result = await incomingDeliveries(session(req), cursor);
    if (result === "INVALID_CURSOR")
      fail(req, 400, result, { cursor: "Use the cursor supplied by the previous page." });
    if (typeof result === "string") fail(req, result === "SIGN_IN" ? 401 : 403, result);
    if (result.next) response.setHeader("X-Next-Cursor", result.next);
    return result.items;
  }
}
