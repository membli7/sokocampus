import { config } from "../../scripts/config.js";
// Parallel account fixtures use connectOrCreate on the same cooperative.
// Initialise that single row once, before launching the browser workers.
export default async function prepareCampus() {
  process.env.DATABASE_URL = config("e2e").DATABASE_URL;
  const { database, campus } = await import("@soko/db");
  try {
    const [row] = await database.$queryRaw`SELECT DATABASE() AS name`;
    if (row.name !== "soko_e2e") throw Error("Expected disposable browser database");
    await database.cooperative.upsert({
      where: { id: campus },
      create: { id: campus },
      update: {},
    });
  } finally {
    await database.$disconnect();
  }
}
