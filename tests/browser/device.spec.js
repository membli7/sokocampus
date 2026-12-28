import { test, expect } from "@playwright/test";
import { config } from "../../scripts/config.js";

const saved = (page) => page.getByLabel("Save on this device");
const task = (page) => page.getByRole("checkbox", { name: "Private lab" });
async function add(page) {
  await page.getByLabel("Class, event or deadline").fill("Private lab");
  await page.getByRole("button", { name: "Add to planner" }).click();
  await saved(page).check();
  await page.getByRole("link", { name: "Study room", exact: true }).click();
  await page.getByLabel("Question", { exact: true }).fill("My private question");
  await page.getByLabel("Answer", { exact: true }).fill("My answer");
  await page.getByRole("button", { name: "Add card", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My private question" })).toBeVisible();
}

async function switchAccounts(page, visit, info) {
  await visit(0);
  await add(page);
  await visit(1);
  await expect(saved(page)).not.toBeChecked();
  await expect(task(page)).toHaveCount(0);
  await page.getByRole("link", { name: "Study room", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Study cards" })).toBeVisible();
  await expect(page.getByText("My private question")).toHaveCount(0);
  await saved(page).check();
  await visit(0);
  await expect(task(page)).toBeVisible();
  await page.getByRole("link", { name: "Study room", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My private question" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page
    .getByRole("heading", { name: "On this device" })
    .locator("..")
    .screenshot({ path: info.outputPath("device.png") });
  page.once("dialog", (d) => d.accept());
  await saved(page).uncheck();
  await visit(0);
  await expect(task(page)).toHaveCount(0);
  await visit(1);
  await expect(saved(page)).toBeChecked();
}

test("device saves stay separate across real buyer sessions in one browser", async ({
  page,
  baseURL,
}, info) => {
  process.env.DATABASE_URL = config("e2e").DATABASE_URL;
  const { database, digest, token } = await import("@soko/db");
  const sessions = [token(), token()];
  for (const raw of sessions) {
    await database.account.create({
      data: {
        username: "device-" + token().slice(0, 12),
        passwordHash: "disabled",
        memberships: {
          create: {
            cooperative: { connect: { id: "campus" } },
            grants: { create: { role: "BUYER" } },
          },
        },
        sessions: { create: { digest: digest(raw), expiresAt: new Date(Date.now() + 300000) } },
      },
    });
  }
  await switchAccounts(
    page,
    async (i) => {
      await page
        .context()
        .addCookies([
          { name: "soko", value: sessions[i], url: new URL("/", baseURL).href, httpOnly: true },
        ]);
      await page.goto("/campus");
      await expect(saved(page)).toBeVisible();
    },
    info,
  );
});

test("separate scopes isolate plans and cards even if a username is reused", async ({
  page,
}, info) => {
  let index = 0;
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({
      json: {
        username: "learner",
        csrf: "fixture",
        roles: ["BUYER"],
        deviceScope: String(index).repeat(64),
      },
    }),
  );
  await switchAccounts(
    page,
    async (i) => {
      index = i;
      await page.goto("/campus");
      await expect(saved(page)).toBeVisible();
    },
    info,
  );
});

test("an identity outage never opens saved or legacy copies", async ({ page }) => {
  const legacy = JSON.stringify({
    tasks: [],
    cards: [{ question: "Earlier student", answer: "Private" }],
  });
  await page.addInitScript((raw) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("soko.personal.v1", raw);
      sessionStorage.setItem("seeded", "yes");
    }
  }, legacy);
  let connected = true;
  await page.route("**/api/v1/identity", (r) =>
    connected
      ? r.fulfill({
          json: {
            username: "learner",
            csrf: "fixture",
            roles: ["BUYER"],
            deviceScope: "a".repeat(64),
          },
        })
      : r.abort(),
  );
  await page.goto("/campus");
  await expect(page.getByText(/older shared copy/)).toBeVisible();
  await add(page);
  await expect(page.getByText("Earlier student")).toHaveCount(0);
  connected = false;
  await page.reload();
  await expect(page.getByText(/Could not verify device storage/)).toBeVisible();
  await expect(page.getByText("Earlier student")).toHaveCount(0);
  await expect(page.getByText("My private question")).toHaveCount(0);
  await expect(saved(page)).toHaveCount(0);
  await expect(page.getByLabel("Question", { exact: true })).toBeEditable();
  expect(await page.evaluate(() => localStorage.getItem("soko.personal.v1"))).toBe(legacy);
  connected = true;
  await page.reload();
  await expect(page.getByRole("heading", { name: "My private question" })).toBeVisible();
});

test("erasing in one tab prevents a stale editor from recreating the saved copy", async ({
  page,
  context,
}) => {
  await context.route("**/api/v1/identity", (r) =>
    r.fulfill({
      json: { username: "learner", roles: ["BUYER"], csrf: "fixture", deviceScope: "c".repeat(64) },
    }),
  );
  await page.goto("/campus");
  await add(page);
  const other = await context.newPage();
  await other.goto("/campus");
  await expect(task(other)).toBeVisible();
  other.once("dialog", (d) => d.accept());
  await saved(other).uncheck();
  const question = page.getByLabel("Question", { exact: true });
  await question.fill("Still editing");
  await page.getByLabel("Answer", { exact: true }).fill("Unsubmitted");
  await page.getByRole("button", { name: "Add card", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("changed in another tab");
  await expect(question).toHaveValue("Still editing");
  await other.reload();
  await expect(saved(other)).not.toBeChecked();
  await expect(task(other)).toHaveCount(0);
});
