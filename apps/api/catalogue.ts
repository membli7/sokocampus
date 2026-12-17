import { Body, Controller, Get, HttpCode, Inject, Post, Req } from "@nestjs/common";
import {
  ApiBody,
  ApiHeader,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
} from "@nestjs/swagger";
import { shopProducts, updateProduct, type CatalogueChange, producePhotos } from "@soko/db";
import { BrowserSession, fail, session, type Request } from "./identity";

class ProductCard {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() grade!: string;
  @ApiProperty() unit!: string;
  @ApiProperty() farm!: string;
  @ApiProperty() photo!: string;
  @ApiProperty() version!: number;
  @ApiProperty() onHand!: number;
  @ApiProperty() reserved!: number;
  @ApiProperty() available!: number;
  @ApiProperty({ type: String, nullable: true }) price!: string | null;
  @ApiProperty() published!: boolean;
}
class ProductInput {
  @ApiProperty() productId!: string;
  @ApiProperty() version!: number;
  @ApiProperty() key!: string;
  @ApiProperty({ enum: ["price", "details"] }) action!: "price" | "details";
  @ApiPropertyOptional() name?: string;
  @ApiPropertyOptional() grade?: string;
  @ApiPropertyOptional() unit?: string;
  @ApiPropertyOptional() farm?: string;
  @ApiPropertyOptional({ enum: ["", ...producePhotos] }) photo?: string;
  @ApiPropertyOptional() price?: string;
  @ApiPropertyOptional() published?: boolean;
}
class SavedProduct {
  @ApiProperty() productId!: string;
  @ApiProperty() version!: number;
  @ApiProperty() published!: boolean;
}
function parseChange(req: Request, body: ProductInput): CatalogueChange {
  if (!body || !["price", "details"].includes(body.action)) fail(req, 400, "INVALID_ACTION");
  const { action, productId, version, key } = body;
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  if (
    typeof productId !== "string" ||
    !uuid.test(productId) ||
    typeof key !== "string" ||
    !uuid.test(key) ||
    !Number.isSafeInteger(version) ||
    version < 0
  )
    fail(req, 400, "INVALID_INPUT");
  const fields = [
    "action",
    "productId",
    "version",
    "key",
    ...(action === "details" ? ["name", "grade", "unit", "farm", "photo"] : ["price", "published"]),
  ];
  if (Object.keys(body).some((k) => !fields.includes(k))) fail(req, 400, "UNKNOWN_FIELD");
  const base = { productId, version, key };
  if (action === "price") {
    if (typeof body.price !== "string" || typeof body.published !== "boolean")
      fail(req, 400, "INVALID_INPUT");
    return { ...base, action, price: body.price, published: body.published };
  }
  function label(field: "name" | "grade" | "unit" | "farm") {
    const value = body[field];
    if (typeof value !== "string" || !value.trim() || value.trim().length > 120)
      fail(req, 400, "INVALID_DETAILS", { [field]: "Enter up to 120 characters." });
    return value.trim();
  }
  if (typeof body.photo !== "string") fail(req, 400, "INVALID_PHOTO");
  return {
    ...base,
    action,
    name: label("name"),
    unit: label("unit"),
    grade: label("grade"),
    farm: label("farm"),
    photo: body.photo,
  };
}
@Controller("shop/products")
export class CatalogueController {
  constructor(@Inject(BrowserSession) private readonly browser: BrowserSession) {}
  @Get()
  @ApiOkResponse({ type: ProductCard, isArray: true })
  async products(@Req() req: Request) {
    const result = await shopProducts(session(req));
    if (typeof result === "string") fail(req, result === "SIGN_IN" ? 401 : 403, result);
    return result;
  }
  @Post()
  @HttpCode(200)
  @ApiHeader({ name: "X-CSRF", required: true })
  @ApiBody({ type: ProductInput })
  @ApiOkResponse({ type: SavedProduct })
  async change(@Req() req: Request, @Body() body: ProductInput) {
    const { raw } = this.browser.verify(req);
    const result = await updateProduct(raw, parseChange(req, body));
    if (typeof result !== "string") return result;
    const status =
      result === "SIGN_IN"
        ? 401
        : result === "DENIED"
          ? 403
          : result === "PRODUCT_NOT_FOUND"
            ? 404
            : result.startsWith("INVALID_")
              ? 400
              : 409;
    fail(
      req,
      status,
      result,
      result === "INVALID_PRICE"
        ? { price: "Enter a positive KSh price with two decimal places." }
        : {},
    );
  }
}
