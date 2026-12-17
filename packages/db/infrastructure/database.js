import { PrismaClient } from "@prisma/client";
export const database = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL });
export const heartbeatIntervalMs = 15_000;
const maxHeartbeatAgeMs = 3 * heartbeatIntervalMs;
export async function ready() {
    try {
        // Use the same database clock as heartbeat(), including millisecond precision.
        const rows = await database.$queryRaw `
      SELECT name FROM WorkerHeartbeat
      WHERE name = 'worker'
        AND lastSeenAt <= UTC_TIMESTAMP(3)
        AND TIMESTAMPDIFF(MICROSECOND, lastSeenAt, UTC_TIMESTAMP(3)) < ${maxHeartbeatAgeMs * 1000}`;
        return rows.length === 1;
    }
    catch {
        return false;
    }
}
export async function heartbeat() {
    await database.$executeRaw `INSERT INTO WorkerHeartbeat (name,lastSeenAt) VALUES ('worker', UTC_TIMESTAMP(3))
 ON DUPLICATE KEY UPDATE lastSeenAt=UTC_TIMESTAMP(3)`;
}
export const disconnect = () => database.$disconnect();
