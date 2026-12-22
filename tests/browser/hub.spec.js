import { test, expect } from "@playwright/test";
test("student can plan, export and revise without an account", async ({ page }) => {
  await page.goto("/campus");
  await page.getByPlaceholder("e.g. Submit database assignment").fill("Physics");
  await page.locator("input[name=when]").fill("2027-01-04T09:00");
  await page.getByRole("button", { name: "Add to planner" }).click();
  await page.getByLabel("Save on this device").check();
  await page.reload();
  await expect(page.getByText("Physics", { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByText("Calendar (.ics)").click();
  expect((await download).suggestedFilename()).toBe("soko-event.ics");
  await page.getByText("Study room", { exact: true }).click();
  await page.getByLabel("Question").fill("What is 2 + 2?");
  await page.getByLabel("Answer", { exact: true }).fill("Four");
  await page.getByText("Add card").click();
  await page.getByText("Reveal answer").click();
  await expect(page.getByText("Four", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test("reply is an editable public draft until the student submits", async ({ page }) => {
  await page.route("**/api/v1/identity", (route) =>
    route.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "test" } }),
  );
  await page.route("**/api/v1/board*", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            author: "classmate",
            message: "Library at noon?",
            topic: "Study",
            mine: false,
            id: "one",
            createdAt: "2027-01-01T09:00:00Z",
          },
        ],
        next: null,
      },
    }),
  );
  await page.goto("/campus#board");
  await page.getByRole("button", { name: "Reply publicly" }).click();
  await expect(page.locator("textarea")).toHaveValue("@classmate ");
  await expect(page.locator("textarea")).toBeFocused();
  await expect(page.getByText(/Everyone on the board/)).toBeVisible();
});
