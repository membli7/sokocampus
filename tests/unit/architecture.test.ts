import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { listIncoming, outstanding } from "@soko/db";

test("domain and application imports point inward and controllers do not query Prisma", () => {
  for (const layer of ["domain", "application", "infrastructure", "api"]) {
    const folder = layer === "api" ? "apps/api" : "packages/db/" + layer;
    for (const file of readdirSync(folder).filter((name) => name.endsWith(".ts"))) {
      const source = readFileSync(join(folder, file), "utf8");
      const imports = [
        ...source.matchAll(/(?:from\s+|import\s*\(?\s*|require\s*\(\s*)["']([^"']+)["']/g),
      ].map((m) => m[1]);
      if (layer === "domain") for (const path of imports) expect(path).toMatch(/^\.\/[\w-]+$/);
      if (layer === "application")
        for (const path of imports) expect(path).toMatch(/^(?:\.\/|\.\.\/domain\/)[\w-]+$/);
      if (layer === "infrastructure") expect(imports).not.toContain("../index");
      if (layer === "api")
        expect(source).not.toMatch(/@prisma\/client|\bdatabase\b\s*[.,]|\$transaction\b/);
    }
  }
});

test("supply refuses inconsistent counts and subtracts replacements and refunds", () => {
  expect(outstanding({ ordered: 40, received: 38, refunded: 1 })).toBe(1);
  for (const received of [-1, 0.5, 40, NaN])
    expect(() => outstanding({ ordered: 40, received, refunded: 1 })).toThrow(
      "INVALID_SUPPLY_QUANTITY",
    );
});

test("the incoming use case authorises before reading and hides settled lines", async () => {
  const line = {
    id: "1",
    reference: "paid",
    supplier: "Farm",
    product: "Tomatoes",
    grade: "A",
    unit: "box",
    ordered: 40,
    received: 38,
    refunded: 0,
  };
  const paidLines = jest.fn(async (_scope: string) => [line, { ...line, id: "2", refunded: 2 }]);
  const load = listIncoming({
    session: async (raw) => (raw ? { id: "actor", cooperativeId: "campus", roles: [raw] } : null),
    paidLines,
  });
  expect(await load("")).toBe("SIGN_IN");
  expect(await load("BUYER")).toBe("DENIED");
  expect(paidLines).not.toHaveBeenCalled();
  expect(await load("STAFF", "invalid")).toBe("INVALID_CURSOR");
  expect(await load("STAFF")).toEqual({ items: [{ ...line, outstanding: 2 }] });
  expect(paidLines).toHaveBeenCalledWith("campus", undefined, 21);
});
