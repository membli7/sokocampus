import request from "supertest";
import "./environment";
import { createApi } from "@soko/api";
import { database, heartbeat } from "@soko/db";
let api: Awaited<ReturnType<typeof createApi>>;
beforeAll(async () => {
  api = await createApi();
  await api.app.init();
});
afterAll(async () => {
  await api.app.close();
  await database.$disconnect();
});
test("uses a migrated InnoDB fixture and one heartbeat row", async () => {
  const rows =
    await database.$queryRaw`SELECT TABLE_SCHEMA AS dbName, ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='WorkerHeartbeat'`;
  expect(rows).toEqual([{ dbName: "soko_integration", engine: "InnoDB" }]);
  const columns =
    await database.$queryRaw`SELECT COLUMN_NAME AS fieldName, COLUMN_TYPE AS fieldType,
    IS_NULLABLE AS nullable, COLUMN_KEY AS keyType FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='WorkerHeartbeat' ORDER BY ORDINAL_POSITION`;
  expect(columns).toEqual([
    { fieldName: "name", fieldType: "varchar(64)", nullable: "NO", keyType: "PRI" },
    { fieldName: "lastSeenAt", fieldType: "datetime(3)", nullable: "NO", keyType: "" },
  ]);
  await heartbeat();
  await heartbeat();
  expect(await database.workerHeartbeat.count({ where: { name: "worker" } })).toBe(1);
  const http = request(api.app.getHttpServer());
  await http
    .get("/api/v1/health/ready")
    .expect(200, { status: "ready" })
    .expect("Cache-Control", "no-store");
  await http.get("/api/v1/openapi.json").expect(200, JSON.parse(JSON.stringify(api.schema)));
  await http.get("/health/live").expect(404);
});
test("a missing table fails readiness without exposing diagnostics or breaking liveness", async () => {
  const http = request(api.app.getHttpServer());
  await database.$executeRaw`RENAME TABLE WorkerHeartbeat TO OfflineHeartbeat`;
  try {
    const response = await http.get("/api/v1/health/ready").expect(503);
    expect(response.body).toEqual({
      code: "NOT_READY",
      fieldErrors: {},
      requestId: response.headers["x-request-id"],
    });
    await http.get("/api/v1/health/live").expect(200, { status: "alive" });
  } finally {
    await database.$executeRaw`RENAME TABLE OfflineHeartbeat TO WorkerHeartbeat`;
  }
});
