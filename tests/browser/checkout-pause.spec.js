import { test, expect } from "@playwright/test";

const orderId = "11cfeea5-c509-4bec-bfb8-5dafe41a786c";

async function open(page, initial) {
  let paused = initial;
  const commands = [];
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "test" } }),
  );
  await page.route("**/api/v1/market*", (r) => r.fulfill({ json: [] }));
  await page.route("**/api/v1/basket*", (r) =>
    r.fulfill({
      json: {
        items: [
          {
            listingId: "tomatoes",
            quantity: 2,
            name: "Tomatoes",
            grade: "A",
            unit: "box",
            price: "350.00",
            amount: "700.00",
          },
        ],
        total: "700.00",
        hold: {
          orderId,
          startsAt: "2030-01-04T10:00:00Z",
          endsAt: "2030-01-04T11:00:00Z",
          remainingMs: 180000,
          pickupPaused: paused,
        },
      },
    }),
  );
  await page.route("**/api/v1/orders", (r) => {
    const body = r.request().postDataJSON();
    commands.push(body.action);
    expect(body.orderId).toBe(orderId);
    return r.fulfill({ status: 409, json: { code: "STOCK_BLOCKED" } });
  });
  await page.goto("/");
  const basket = page.getByRole("region", { name: "Your basket" });
  await expect(basket.getByRole("timer")).toBeVisible();
  return {
    basket,
    commands,
    resume: () => {
      paused = false;
    },
  };
}

test("a paused basket keeps cancellation and expiry available", async ({ page }, info) => {
  await page.clock.install();
  const { basket, commands } = await open(page, true);
  await expect(basket.getByRole("alert")).toContainText("Payment paused");
  await expect(basket.getByText(/Simulate payment of/)).toHaveCount(0);
  await expect(basket.getByText("Simulate failed payment")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await basket.screenshot({ path: info.outputPath("paused.png") });
  await basket.getByText("Cancel hold", { exact: true }).press("Enter");
  await expect(basket.getByText("Confirm cancellation")).toBeEnabled();
  await basket.getByText("Keep hold").click();
  await page.clock.fastForward(181000);
  await expect(basket.getByText("Choose another time")).toBeVisible();
  await expect(basket.getByText("Check stock again")).toHaveCount(0);
  expect(commands).toEqual([]);
});

test("a stale payment screen stops on a stock dispute and never retries automatically", async ({
  page,
}) => {
  const { basket, commands, resume } = await open(page, false);
  const pay = basket.getByRole("button", { name: /Simulate payment of/ });
  await pay.press("Enter");
  await expect(basket.getByRole("alert")).toContainText("Payment paused");
  await expect(pay).toHaveCount(0);
  resume();
  await basket.getByText("Check stock again").press("Enter");
  await expect(pay).toBeEnabled();
  await expect(pay).toContainText("700.00");
  await expect(basket.getByRole("heading", { name: "Your basket" })).toBeFocused();
  expect(commands).toEqual(["pay"]);
});
