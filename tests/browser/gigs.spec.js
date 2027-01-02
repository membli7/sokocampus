import { expect, test } from "@playwright/test";

test("private gig filters, keyboard controls and stale access", async ({ page }, info) => {
  const gig = {
    id: "gig",
    topic: "Gigs",
    author: "peer",
    saved: true,
    mine: false,
    message: "Weekend maths tutor for first-year students",
    createdAt: "2026-12-30T07:30:00Z",
  };
  let applied = false;
  let revoked = false;
  const actions = [];
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "student", roles: ["BUYER"], csrf: "fixture" } }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const req = r.request();
    if (req.method() === "POST") {
      if (revoked) return r.fulfill({ status: 403, json: { code: "BOARD_VERIFICATION_REQUIRED" } });
      const { action } = req.postDataJSON();
      expect(req.postDataJSON()).toEqual({ action, id: gig.id, key: expect.any(String) });
      actions.push(action);
      applied = action === "markApplied";
      return r.fulfill({ json: { id: gig.id } });
    }
    const params = new URL(req.url()).searchParams;
    const view = params.get("view");
    if (!view) return r.fulfill({ json: { items: [gig], next: null } });
    expect([...params.keys()]).toEqual(["view"]);
    const visible =
      view === "savedGigs" ||
      (view === "appliedGigs" && applied) ||
      (view === "openGigs" && !applied);
    return r.fulfill({
      json: { items: visible ? [{ ...gig, gigApplied: applied }] : [], next: null },
    });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("/campus#board");
  await page.getByLabel("Browse board").selectOption("Gigs");
  await expect(button("Gig tracker")).toBeEnabled();
  await button("Gig tracker").press("Enter");
  const heading = page.getByRole("heading", { name: "Gig tracker", exact: true });
  await expect(heading).toBeFocused();
  const filter = page.getByLabel("Filter saved gigs");
  await expect(page.getByText(/does not send an application/)).toBeVisible();
  await expect(button("Mark as applied")).toBeEnabled();
  await button("Mark as applied").press("Enter");
  await expect(button("Undo applied mark")).toBeFocused();
  await expect(page.getByText("Marked as applied. Nothing was sent.")).toBeVisible();
  await page
    .locator("section")
    .filter({ has: heading })
    .last()
    .screenshot({ path: info.outputPath("gigs.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await filter.selectOption("openGigs");
  await expect(page.getByText(/No open gigs/)).toBeVisible();
  await filter.selectOption("appliedGigs");
  await button("View discussion").click();
  await expect(page.getByText(gig.message)).toBeVisible();
  await expect(button("Undo applied mark")).toHaveCount(0);
  await button("Back to gig tracker").click();
  await expect(filter).toHaveValue("appliedGigs");
  page.once("dialog", async (d) => {
    expect(d.message()).toContain("application mark");
    await d.dismiss();
  });
  await button("Remove from saved").click();
  await button("Undo applied mark").click();
  await expect(page.getByText(/No visible gigs marked/)).toBeVisible();
  expect(actions).toEqual(["markApplied", "unmarkApplied"]);
  await filter.selectOption("openGigs");
  revoked = true;
  await button("Mark as applied").click();
  await expect(page.getByText(gig.message)).toHaveCount(0);
  await expect(filter).toHaveCount(0);
});

test("planner checks private gig counts on demand and opens the selected filter", async ({
  page,
}, info) => {
  const queries = [];
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "student", roles: ["BUYER"], csrf: "fixture" } }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const req = r.request();
    expect(req.method()).toBe("GET");
    const query = Object.fromEntries(new URL(req.url()).searchParams);
    queries.push(query);
    const items =
      query.view === "gigSummary" ? [{ savedCount: 29, openCount: 21, appliedCount: 5 }] : [];
    return r.fulfill({ json: { items, next: null } });
  });
  await page.goto("/campus#planner");
  const region = page.getByRole("group", { name: "My opportunities" });
  const check = region.getByRole("button", { name: "Check saved gigs" });
  await expect(check).toBeVisible();
  expect(queries).toEqual([]);
  await check.press("Enter");
  await expect(region).toContainText(
    "29 saved · 21 open to apply · 5 marked as applied · 3 closed without a mark",
  );
  await expect(region.getByRole("button", { name: "Hide gig counts" })).toBeFocused();
  await region.screenshot({ path: info.outputPath("opportunities.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(region).not.toContainText("29 saved");
  for (const [name, view] of [
    ["Open · not applied", "openGigs"],
    ["Applied", "appliedGigs"],
    ["All saved gigs", "savedGigs"],
  ]) {
    await check.press("Enter");
    await region.getByRole("button", { name, exact: true }).press("Enter");
    await expect(page.getByRole("heading", { name: "Gig tracker", exact: true })).toBeFocused();
    await expect(page.getByLabel("Filter saved gigs")).toHaveValue(view);
    await expect(page.getByLabel("Filter saved gigs")).toBeEnabled();
    expect(page.url()).toMatch(/\/campus#board$/);
    expect(queries.slice(-2)).toEqual([{ view: "gigSummary" }, { view }]);
    await page.getByRole("link", { name: "My planner" }).click();
    await expect(check).toBeVisible();
    await expect(region).not.toContainText("29 saved");
  }
  await page.getByRole("link", { name: "Campus board", exact: true }).click();
  await expect(page.getByLabel("Browse board")).toBeEnabled();
  expect(queries.at(-1)).toEqual({});
});

test("planner rejects inconsistent gig counts and handles restricted and empty trackers", async ({
  page,
}) => {
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "student", roles: ["BUYER"], csrf: "fixture" } }),
  );
  let calls = 0;
  await page.route("**/api/v1/board*", (r) => {
    if (++calls === 1)
      return r.fulfill({ json: { items: [{ savedCount: 1, openCount: 1, appliedCount: 1 }] } });
    if (calls === 2) return r.fulfill({ status: 403, json: { code: "DENIED" } });
    return r.fulfill({ json: { items: [{ savedCount: 0, openCount: 0, appliedCount: 0 }] } });
  });
  await page.goto("/campus#planner");
  const region = page.getByRole("group", { name: "My opportunities" });
  const check = region.getByRole("button", { name: "Check saved gigs" });
  await check.click();
  await expect(region).toContainText("Could not check saved gigs");
  await check.click();
  await expect(region).toContainText("Sign in with an eligible campus account");
  await check.click();
  await expect(region).toContainText("Save another student’s gig");
  await expect(region.getByRole("button")).toHaveCount(1);
  await region.getByRole("button", { name: "Hide gig counts" }).click();
  await expect(check).toHaveAttribute("aria-expanded", "false");
});
