import { PrismaClient } from "@prisma/client";
export const database = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });

export async function ready() {
  try {
    await database.workerHeartbeat.findFirst({ select: { lastSeenAt: true } });
    return true;
  } catch {
    return false;
  }
}

export async function heartbeat() {
  await database.$executeRaw`INSERT INTO WorkerHeartbeat (name,lastSeenAt) VALUES ('worker', UTC_TIMESTAMP(3))
 ON DUPLICATE KEY UPDATE lastSeenAt=UTC_TIMESTAMP(3)`;
}
export * from "./identity";
export * from "./posting";
export * from "./ledger";
export * from "./supply";
