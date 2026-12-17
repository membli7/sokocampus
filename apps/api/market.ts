import { Controller, Get, Req } from "@nestjs/common";
import { ApiOkResponse, ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { campus, publishedStock } from "@soko/db";
import { fail, type Request } from "./identity";

class MarketListing {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() grade!: string;
  @ApiProperty() unit!: string;
  @ApiProperty() price!: string;
  @ApiProperty() available!: number;
  @ApiPropertyOptional() farm?: string;
  @ApiPropertyOptional() photo?: string;
}

@Controller("market")
export class MarketController {
  @Get()
  @ApiOkResponse({ type: MarketListing, isArray: true })
  async browse(@Req() req: Request): Promise<MarketListing[]> {
    try {
      return await publishedStock(campus);
    } catch {
      fail(req, 503, "MARKET_UNAVAILABLE");
    }
  }
}
