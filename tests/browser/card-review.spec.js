import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "fixture" } }),
  );
});
const card = {
  id: "one",
  message: "What does FIFO mean?",
  author: "peer",
  courseCode: "CSC101",
  saved: true,
  needsReview: true,
};
const second = { ...card, id: "two", message: "Which structure uses FIFO?" };

test("review practice preserves course and advances without revealing the next answer", async ({
  page,
}, info) => {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const section = page.getByRole("region", { name: "Saved revision cards" });
  const queries = [],
    writes = [];
  await page.route("**/api/v1/board*", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      writes.push({ ...body, csrf: req.headers()["x-csrf"] });
      return r.fulfill({ json: { id: body.id } });
    }
    const q = Object.fromEntries(new URL(req.url()).searchParams);
    queries.push(q);
    if (q.thread)
      return r.fulfill({
        json: {
          items: [
            {
              ...(q.thread === "one" ? card : second),
              cardAnswer: q.thread === "one" ? "First in, first out" : "Queue",
            },
          ],
          next: null,
        },
      });
    return r.fulfill({
      json: { items: [q.cursor ? second : card], next: q.cursor ? null : card.id },
    });
  });
  await page.goto("/campus#study");
  await page.getByLabel(/Practice course/).fill("csc-101");
  await page.getByLabel("Only cards marked for review").check();
  await section.screenshot({ path: info.outputPath("filter.png") });
  await button("Practise saved cards").press("Enter");
  await expect(section).toContainText(card.message);
  await expect(button("Remove from review")).toHaveCount(0);
  await button("Show shared answer").press("Enter");
  await expect(section).toContainText("First in, first out");
  await section.screenshot({ path: info.outputPath("practice.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button("Remove from review").press("Enter");
  await expect(section).toContainText(second.message);
  await expect(section).not.toContainText("First in, first out");
  await expect(section).not.toContainText("Queue");
  await expect(section.getByRole("heading", { level: 2 })).toBeFocused();
  await button("Show shared answer").click();
  await expect(section).toContainText("Queue");
  await button("Remove from review").click();
  await expect(page.getByLabel("Only cards marked for review")).toBeChecked();
  await expect(section).not.toContainText(second.message);
  expect(writes).toEqual(
    ["one", "two"].map((id) => ({
      id,
      action: "unmarkCard",
      key: expect.any(String),
      csrf: "fixture",
    })),
  );
  expect(queries).toEqual(
    [{}, { thread: "one" }, { cursor: "one" }, { thread: "two" }].map((q) => ({
      view: "reviewCards",
      course: "CSC101",
      ...q,
    })),
  );
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    card.message,
  );
});

test("lost access during marking clears the answer and never announces success", async ({
  page,
}) => {
  await page.route("**/api/v1/board*", (r) => {
    if (r.request().method() === "POST")
      return r.fulfill({ status: 403, json: { code: "BOARD_VERIFICATION_REQUIRED" } });
    const reveal = new URL(r.request().url()).searchParams.has("thread");
    return r.fulfill({
      json: {
        items: [
          { ...card, needsReview: false, cardAnswer: reveal ? "Hidden solution" : undefined },
        ],
        next: null,
      },
    });
  });
  await page.goto("/campus#study");
  for (const name of ["Practise saved cards", "Show shared answer", "Mark for review"])
    await page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByText(/Sign in with an eligible/)).toBeVisible();
  await expect(page.getByText("Hidden solution")).toHaveCount(0);
  await expect(page.getByText(card.message)).toHaveCount(0);
  await expect(page.getByText(/Marked for review on your account/)).toHaveCount(0);
});
