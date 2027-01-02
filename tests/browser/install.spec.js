import { test, expect } from "@playwright/test";

async function ready(page) {
  await page.goto("/campus");
  await expect(page.getByText("Offline practice quiz ready")).toBeVisible();
  await expect(page.getByText(/12 public practice questions/)).toBeVisible();
}

test("home screen launches the hub and supplies real icons and browser instructions", async ({
  page,
  request,
}, info) => {
  await ready(page);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    "href",
    "/manifest.webmanifest",
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    "href",
    "/campus-192.png",
  );
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ id: "/campus", start_url: "/campus", display: "standalone" });
  expect(manifest.icons.map((icon) => icon.sizes)).toEqual(["192x192", "512x512"]);
  for (const icon of manifest.icons) {
    const size = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img.naturalWidth + "x" + img.naturalHeight;
    }, icon.src);
    expect(size).toBe(icon.sizes);
  }
  const worker = await request.get("/study-worker.js");
  expect(worker.headers()["service-worker-allowed"]).toBe("/campus");
  expect(worker.headers()["cache-control"]).toContain("no-store");
  const panel = page.getByRole("region", { name: "Get the app" });
  await panel.locator("summary").press("Enter");
  await expect(panel.getByText(/Open this page in Safari/)).toBeVisible();
  await expect(panel.getByText(/Open your browser menu/)).toBeVisible();
  await expectNoOverflow(page);
  await panel.screenshot({ path: info.outputPath("install.png") });
});

async function expectNoOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("a disconnected launch serves only public questions and a retry restores the hub", async ({
  context,
  page,
}, info) => {
  const guest = (r) => r.fulfill({ json: { roles: [], csrf: "guest" } });
  await context.route("**/api/v1/identity", guest);
  await ready(page);
  await page.getByLabel("Class, event or deadline").fill("Private draft");
  await page.getByRole("button", { name: "Add to planner" }).click();
  await page.getByLabel("Keep on reload in this tab").check();
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Private draft" })).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(
    /\/study-worker.js$/,
  );
  await context.unroute("**/api/v1/identity", guest);
  await context.setOffline(true);
  const replies = await page.evaluate(async () =>
    Promise.all(
      ["/campus", "/api/v1/identity", "/api/v1/pickups", "/api/v1/board"].map(async (path) => {
        try {
          await fetch(path, { cache: "no-store" });
          return "unexpected response";
        } catch {
          return "offline";
        }
      }),
    ),
  );
  expect(replies).toEqual(Array(4).fill("offline"));
  const launch = await context.newPage();
  const response = await launch.goto("/campus#study");
  expect(response.fromServiceWorker()).toBe(true);
  expect(response.headers()["cache-control"]).toBe("no-store");
  await expect(launch.getByRole("heading", { name: "Quick study break" })).toBeVisible();
  await expect(launch.locator("body")).not.toContainText("Private draft");
  await expect(launch.locator("script,form")).toHaveCount(0);
  await expect(launch.locator("details")).toHaveCount(12);
  await launch.getByText(/A book costs/).press("Enter");
  await expect(launch.getByText("KSh 680.", { exact: true })).toBeVisible();
  const topics = launch.getByRole("navigation", { name: "Practice topics" });
  for (const [name, question, answer] of [
    ["Research skills", /A survey only asks/, "Students who study elsewhere."],
    ["Computing", /A sorted list/, "Six."],
    ["Campus business", /A stall costs/, "30 juices."],
  ]) {
    await topics.getByRole("link", { name }).press("Enter");
    const section = launch.getByRole("region", { name });
    await expect(section.getByRole("heading")).toBeFocused();
    await expect(section.locator("summary")).toHaveCount(3);
    await section.getByText(question).press("Enter");
    await expect(section.getByText(answer, { exact: true })).toBeVisible();
    await section.getByRole("link", { name: "Back to topics" }).press("Enter");
    await expect(topics).toBeFocused();
  }
  await expectNoOverflow(launch);
  await launch.screenshot({ fullPage: true, path: info.outputPath("quiz.png") });
  expect(await launch.evaluate(() => caches.keys())).toEqual([]);
  await context.setOffline(false);
  await context.route("**/api/v1/identity", guest);
  await launch.getByRole("link", { name: "Retry Student hub" }).press("Enter");
  await expect(launch.getByLabel("Keep on reload in this tab")).toBeVisible();
  await expect(launch.getByRole("checkbox", { name: "Private draft" })).toHaveCount(0);
  await expect(launch.getByText("Offline practice quiz ready")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Private draft" })).toBeVisible();
});

test("installation takes a deliberate click and handles dismissal and completion", async ({
  page,
}) => {
  await ready(page);
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = () => {
      document.body.dataset.asked = "yes";
    };
    event.userChoice = Promise.resolve({ outcome: "dismissed" });
    window.dispatchEvent(event);
  });
  const install = page.getByRole("button", { name: "Install SokoCampus" });
  await expect(install).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute("data-asked", "yes");
  await install.press("Enter");
  await expect(page.locator("body")).toHaveAttribute("data-asked", "yes");
  await expect(page.getByText(/Installation dismissed/)).toBeVisible();
  await expect(install).toHaveCount(0);
  await expect(page.locator(".install summary")).toBeFocused();
  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(page.getByText("SokoCampus installed.")).toBeVisible();
  await expect(page.getByText("Add to home screen", { exact: true })).toHaveCount(0);
});

test("blocked service workers leave the connected planner usable", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "serviceWorker", { value: undefined }),
  );
  await page.goto("/campus");
  await expect(page.getByText("Offline quiz unavailable in this browser")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry offline setup" })).toHaveCount(0);
  await expect(page.getByLabel("Class, event or deadline")).toBeEditable();
});

test("an invalid offline reply allows a keyboard retry without losing a draft", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const post = ServiceWorker.prototype.postMessage;
    let first = true;
    ServiceWorker.prototype.postMessage = function (message, ports) {
      if (first && message === "practice-status") {
        first = false;
        ports[0].postMessage({ questions: 0 });
        return;
      }
      return post.call(this, message, ports);
    };
  });
  await page.goto("/campus");
  await expect(page.getByText(/Offline setup failed/)).toBeVisible();
  const draft = page.getByLabel("Class, event or deadline");
  await draft.fill("Draft for tomorrow");
  await page.getByRole("button", { name: "Retry offline setup" }).press("Enter");
  await expect(page.getByText("Offline practice quiz ready")).toBeFocused();
  await expect(draft).toHaveValue("Draft for tomorrow");
});

test("a returning student sees the verified count after the same URL updates", async ({ page }) => {
  await ready(page);
  await page.addInitScript(() => {
    // A registration can still expose the previous quiz until update() resolves.
    const update = ServiceWorkerRegistration.prototype.update;
    const post = ServiceWorker.prototype.postMessage;
    let checked = false;
    ServiceWorkerRegistration.prototype.update = async function () {
      const registration = await update.call(this);
      checked = true;
      return registration;
    };
    ServiceWorker.prototype.postMessage = function (message, ports) {
      if (!checked && message === "practice-status") {
        ports[0].postMessage({ questions: 3 });
        return;
      }
      return post.call(this, message, ports);
    };
  });
  await page.reload();
  await expect(page.getByText(/12 public practice questions/)).toBeVisible();
});

test("a worker update reaches new launches while another tab keeps its draft", async ({
  context,
  page,
}) => {
  await ready(page);
  await page.reload();
  await expect(page.getByText("Offline practice quiz ready")).toBeVisible();
  const draft = page.getByLabel("Class, event or deadline");
  await draft.fill("Unsubmitted plan");
  const controller = () => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL);
  // A distinct script URL causes a real replacement, even with identical quiz content.
  await page.evaluate(async () => {
    await caches.open("unrelated");
    await navigator.serviceWorker.register("/study-worker.js?revision=fixture", {
      scope: "/campus",
      updateViaCache: "none",
    });
  });
  await expect.poll(controller).toContain("?revision=fixture");
  const next = await context.newPage();
  await ready(next);
  await expect.poll(controller).toMatch(/\/study-worker\.js$/);
  await expect(draft).toHaveValue("Unsubmitted plan");
  await context.setOffline(true);
  const offline = await context.newPage();
  await offline.goto("/campus");
  await expect(offline.locator("details")).toHaveCount(12);
  await expect(offline.locator("body")).not.toContainText("Unsubmitted plan");
  expect(await offline.evaluate(() => caches.keys())).toEqual(["unrelated"]);
  await context.setOffline(false);
  await offline.getByRole("link", { name: "Try online" }).press("Enter");
  await expect(offline.getByText("Offline practice quiz ready")).toBeVisible();
  await expect(draft).toHaveValue("Unsubmitted plan");
});

test("a removed worker can be restored without touching unrelated browser data", async ({
  context,
  page,
}) => {
  await ready(page);
  const scope = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
    await caches.open("other-app");
    if (!(await registration.unregister())) throw Error("Registration still present");
    return new URL(registration.scope).pathname;
  });
  expect(scope).toBe("/campus");
  await page.goto("about:blank");
  await ready(page);
  await context.setOffline(true);
  const fresh = await context.newPage();
  await fresh.goto("/campus#board");
  await expect(fresh.getByRole("heading", { name: "Quick study break" })).toBeVisible();
  expect(await fresh.evaluate(() => caches.keys())).toEqual(["other-app"]);
  const outside = await context.newPage();
  await expect(outside.goto("/campus?private=fixture")).rejects.toThrow(
    /ERR_INTERNET_DISCONNECTED|ERR_FAILED/,
  );
});
