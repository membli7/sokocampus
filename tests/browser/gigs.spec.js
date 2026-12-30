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
