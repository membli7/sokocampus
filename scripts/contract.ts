import { readFileSync, writeFileSync } from "node:fs";
import openapiTS, { astToString } from "openapi-typescript";
import { createApi } from "@soko/api";
async function generate() {
  const { app, schema } = await createApi();
  try {
    const json = JSON.stringify(schema, null, 2) + "\n";
    const types = astToString(await openapiTS(JSON.parse(json)));
    for (const [file, content] of Object.entries({
      "packages/client/openapi.json": json,
      "packages/client/schema.ts": types,
    })) {
      if (process.argv.includes("--check")) {
        if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== content)
          throw Error(file + " differs. Run pnpm contract:generate.");
      } else writeFileSync(file, content);
    }
  } finally {
    await app.close();
  }
}
void generate();
