import { CountsController } from "./counts";
import { CatalogueController } from "./catalogue";
import "reflect-metadata";
import { MarketController } from "./market";
import { ShopController } from "./shop";
import { BrowserSession, IdentityController } from "./identity";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Controller, Get, Module, ServiceUnavailableException, Req } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import {
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  DocumentBuilder,
  SwaggerModule,
} from "@nestjs/swagger";
import { ready } from "@soko/db";

export { AttemptLimiter } from "./attempts";

const statusSchema = (value: string) => ({
  type: "object",
  required: ["status"],
  properties: { status: { type: "string", enum: [value] } },
});

@Controller("health")
class HealthController {
  @Get("live")
  @ApiOkResponse({ schema: statusSchema("alive") })
  live() {
    return { status: "alive" };
  }

  @Get("ready")
  @ApiOkResponse({ schema: statusSchema("ready") })
  @ApiServiceUnavailableResponse({
    schema: {
      type: "object",
      required: ["code", "fieldErrors", "requestId"],
      properties: {
        code: { type: "string", enum: ["NOT_READY"] },
        fieldErrors: { type: "object" },
        requestId: { type: "string" },
      },
    },
  })
  async readiness(@Req() request: IncomingMessage & { requestId: string }) {
    if (!(await ready()))
      throw new ServiceUnavailableException({
        code: "NOT_READY",
        fieldErrors: {},
        requestId: request.requestId,
      });
    return { status: "ready" };
  }
}

@Module({
  providers: [BrowserSession],
  controllers: [
    CatalogueController,
    CountsController,
    HealthController,
    IdentityController,
    ShopController,
    MarketController,
  ],
})
class ApiModule {}

export async function createApi() {
  const app = await NestFactory.create(ApiModule, { logger: false });
  app.setGlobalPrefix("api/v1");
  app.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const start = performance.now();
    const requestId = randomUUID();
    Object.assign(req, { requestId });
    res.setHeader("X-Request-Id", requestId);
    res.setHeader("Cache-Control", "no-store");
    res.on("finish", () =>
      console.log(
        JSON.stringify({
          requestId,
          operation: req.method,
          outcome: res.statusCode,
          durationMs: Math.round(performance.now() - start),
        }),
      ),
    );
    next();
  });
  const schema = SwaggerModule.createDocument(
    app,
    new DocumentBuilder().setTitle("SokoCampus").setVersion("1").build(),
  );
  SwaggerModule.setup("api/v1/docs", app, schema, { jsonDocumentUrl: "api/v1/openapi.json" });
  return { app, schema };
}
