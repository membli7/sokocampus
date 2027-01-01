import { test, expect } from "@playwright/test";

test("staff can page through checked-in buyers and return to the longest wait by keyboard", async ({
  page,
}, info) => {
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "clerk", roles: ["STAFF"], csrf: "fixture" } }),
  );
  await page.route("**/api/v1/shop/incoming*", (r) =>
    r.fulfill({ json: { items: [], next: null } }),
  );
  const ids = [1, 2, 3].map((i) => "cafe0000-0000-4000-8000-00000000000" + i);
  const row = {
    lines: ["2 × Tomatoes · A / crate"],
    total: "700.00",
    state: "PACKING",
    started: true,
    ended: true,
    blocked: false,
    countId: null,
    startsAt: "2030-01-04T09:00:00Z",
    endsAt: "2030-01-04T09:30:00Z",
    arrivedAt: "2030-01-04T09:21:00Z",
  };
  let expired = false;
  await page.route("**/api/v1/shop/queue*", (r) => {
    const params = new URL(r.request().url()).searchParams;
    if (params.get("status") !== "WAITING") return r.fulfill({ json: { items: [], next: null } });
    if (expired) return r.fulfill({ status: 403, json: { code: "FORBIDDEN" } });
    expect(params.get("search")).toBe("cafe");
    const cursor = params.get("cursor");
    const index = cursor ? ids.indexOf(cursor) + 1 : 0;
    return r.fulfill({
      json: {
        items: [
          { ...row, orderId: ids[index], waitSeconds: 660 - index * 60, blocked: index === 1 },
        ],
        next: index < 2 ? ids[index] : null,
      },
    });
  });
  await page.goto("/?view=Shop%20overview");
  await page.getByRole("button", { name: "Pickup queue" }).click();
  const queue = page.getByRole("region", { name: "Pickup queue" });
  const press = (name) => queue.getByRole("button", { name, exact: true }).press("Enter");
  await queue.getByLabel("Order reference").fill("cafe");
  await queue.getByLabel("Order status").selectOption("WAITING");
  await press("Apply filters");
  await expect(queue.getByText("Waiting 11 min 0 sec")).toBeVisible();
  await expect(queue.getByText(/Buyer checked in/)).toBeVisible();
  await expect(queue.getByText("Resolve missed pickup")).toHaveCount(0);
  await expect(queue.getByText("Mark ready")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await queue.screenshot({ path: info.outputPath("waiting.png") });
  await press("Next pickups");
  await expect(queue.getByText("Waiting 10 min 0 sec")).toBeVisible();
  await expect(queue.getByText("Mark ready")).toHaveCount(0);
  await expect(queue.getByText(/Stock on hold. Check/)).toBeVisible();
  await press("Next pickups");
  await expect(queue.getByText("Waiting 9 min 0 sec")).toBeVisible();
  await press("First waiting buyers");
  await expect(queue.getByRole("heading", { name: "Pickup queue" })).toBeFocused();
  await expect(queue.getByText("Waiting 11 min 0 sec")).toBeVisible();
  expired = true;
  await press("Refresh queue");
  await expect(queue.getByText(/Unable to load pickups/)).toBeVisible();
  await expect(queue.locator(".queue-row")).toHaveCount(0);
});
