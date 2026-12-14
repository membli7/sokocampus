import { createApi } from "./app";
import { database } from "@soko/db";
async function start() {
  const { app } = await createApi();
  await app.listen(Number(process.env.API_PORT), "127.0.0.1");
  async function close() {
    await app.close();
    await database.$disconnect();
  }
  process.once("SIGTERM", close);
  process.once("SIGINT", close);
}
start().catch(() => {
  console.error("API startup failed. Check the configured port.");
  process.exit(1);
});
