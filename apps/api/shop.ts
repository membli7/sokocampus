import { Controller, Get, Req } from "@nestjs/common";
import { ApiOkResponse, ApiProperty } from "@nestjs/swagger";
import { incomingDeliveries } from "@soko/db";
import { fail, session, type Request } from "./identity";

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
  @Get("incoming")
  @ApiOkResponse({ type: IncomingLine, isArray: true })
  async incoming(@Req() req: Request): Promise<IncomingLine[]> {
    const result = await incomingDeliveries(session(req));
    if (typeof result === "string") fail(req, result === "SIGN_IN" ? 401 : 403, result);
    return result;
  }
}
