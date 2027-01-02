import { test, expect } from "@playwright/test";
import { config } from "../../scripts/config.js";

test.use({ timezoneId: "America/Los_Angeles" });

test("saved schedule keeps the course, checks EAT locally and returns from discussion", async ({
  page,
}, info) => {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const event = {
    id: "94b5a50b-7177-4f88-9cba-e023a75ec119",
    message: "Library revision group",
    topic: "Study",
    courseCode: "MAT201",
    author: "peer",
    createdAt: "2026-12-29T08:00:00Z",
    eventAt: "2030-01-04T07:30:00Z",
    eventRevision: 0,
    saved: true,
  };
  const reads = [];
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "fixture" } }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const req = r.request();
    const q = Object.fromEntries(new URL(req.url()).searchParams);
    if (req.method() === "POST") {
      expect(req.postDataJSON()).toEqual({
        action: "unsave",
        id: event.id,
        key: expect.any(String),
      });
      event.saved = false;
      return r.fulfill({ json: { id: event.id } });
    }
    expect(req.postData()).toBeNull();
    reads.push(q);
    return r.fulfill({
      json: {
        items:
          q.thread || q.view === "upcoming" || (q.view === "savedUpcoming" && event.saved)
            ? [event]
            : [],
        next: null,
      },
    });
  });
  await page.goto("/campus#planner");
  await page.getByLabel("Class, event or deadline").fill("Private assignment");
  await page.locator("input[name=when]").fill("2030-01-04T10:00");
  await page.getByLabel("Duration (minutes)").fill("60");
  await button("Add to planner").click();
  await page.getByText("Campus board", { exact: true }).click();
  await button("Upcoming events").click();
  await page.getByLabel("Filter by course").fill("mat 201");
  await button("Apply course").click();
  const toggle = page.getByLabel("Saved events only");
  await expect(toggle).toBeEnabled();
  await toggle.press("Space");
  await expect(toggle).toBeChecked();
  const article = page.locator("article").filter({ hasText: event.message });
  await expect(article).toContainText("Starts during a planner item");
  expect(reads.at(-1)).toEqual({ view: "savedUpcoming", course: "MAT201" });
  await expect(page.locator("body")).not.toContainText("Private assignment");
  await expect(article).not.toContainText("2026");
  const heading = page.getByRole("heading", { name: "Upcoming events", exact: true });
  await page
    .locator("section")
    .filter({ has: heading })
    .last()
    .screenshot({ path: info.outputPath("schedule.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button("View discussion").click();
  await button("Back to upcoming events").click();
  await expect(toggle).toBeChecked();
  await expect(page.getByLabel("Filter by course")).toHaveValue("MAT201");
  await button("Add to planner").click();
  await expect(page.locator("input[name=when]")).toHaveValue("2030-01-04T10:30");
  page.once("dialog", (d) => d.accept());
  await button("Add to planner").click();
  await page.getByText("Campus board", { exact: true }).click();
  await button("Saved posts").click();
  await button("Saved upcoming events").click();
  await expect(article).toContainText("Already in your planner");
  await expect(button("Add to planner")).toHaveCount(0);
  event.eventAt = "2030-01-04T08:00:00Z";
  event.eventRevision++;
  await button("Refresh").click();
  await expect(article).toContainText("Planner time differs");
  await expect(article).not.toContainText("Starts during a planner item");
  await button("Remove from saved").click();
  await expect(page.getByText(/No upcoming events saved/)).toBeVisible();
  expect(JSON.stringify(reads)).not.toMatch(/Private|2030|assignment/);
  await page.getByText("My planner", { exact: true }).first().click();
  await expect(page.getByRole("checkbox", { name: /Library revision group/ })).toBeVisible();
});

test("real buyer sessions see only their own saved upcoming activities", async ({
  page,
  baseURL,
  browser,
}) => {
  process.env.DATABASE_URL = config("e2e").DATABASE_URL;
  const { database, token, digest } = await import("@soko/db");
  async function student() {
    const raw = token();
    const { id } = await database.account.create({
      data: {
        username: "plan-" + token().slice(0, 12),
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
    return { raw, id };
  }
  const host = await student(),
    reader = await student();
  const message = "Statistics workshop " + token().slice(0, 8);
  await database.campusPost.create({
    data: {
      id: crypto.randomUUID(),
      authorId: host.id,
      cooperativeId: "campus",
      topic: "Study",
      courseCode: "STA230",
      message,
      eventAt: new Date("2030-01-04T07:30:00Z"),
    },
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const row = page.locator("article").filter({ hasText: message });
  async function visit(actor) {
    await page
      .context()
      .addCookies([
        { name: "soko", value: actor.raw, url: new URL("/", baseURL).href, httpOnly: true },
      ]);
    await page.goto("/campus#board");
    await page.reload();
    await button("Upcoming events").click();
  }
  await visit(reader);
  await page.getByLabel("Filter by course").fill("STA230");
  await button("Apply course").click();
  await row.getByRole("button", { name: "Save post", exact: true }).click();
  await expect(row.getByRole("button", { name: "Remove from saved" })).toBeEnabled();
  await visit(host);
  await page.getByLabel("Saved events only").check();
  await expect(page.getByText(/No upcoming events saved/)).toBeVisible();
  await expect(row).toHaveCount(0);
  await visit(reader);
  await page.getByLabel("Saved events only").check();
  await expect(row).toContainText("EAT");
  await row.getByRole("button", { name: "Add to planner" }).click();
  await expect(page.locator("input[name=when]")).toHaveValue("2030-01-04T10:30");
  await button("Add to planner").click();
  await expect(button("Check event")).toBeVisible();
  // Drive the organiser through the same form as a student. A separate context
  // keeps its session and anti-forgery cookie together throughout both edits.
  const organiser = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  try {
    await organiser.addCookies([
      { name: "soko", value: host.raw, url: new URL("/", baseURL).href, httpOnly: true },
    ]);
    const editor = await organiser.newPage();
    await editor.goto("/campus#board");
    await editor.getByRole("button", { name: "My posts", exact: true }).click();
    const workshop = editor.locator("article").filter({ hasText: message });
    async function move(local, utc) {
      await workshop.getByText("Manage event", { exact: true }).click();
      await workshop.getByLabel("New start time (EAT)").fill(local);
      await workshop.getByRole("button", { name: "Update time", exact: true }).click();
      await expect(editor.getByText("Event time updated.", { exact: true })).toBeVisible();
      await expect(workshop.locator("time")).toHaveAttribute("datetime", utc);
    }
    await move("2030-01-04T12:00", "2030-01-04T09:00:00Z");
    await button("Check unread posts").click();
    await button("Study · 1 unread").click();
    await expect(page.getByLabel("Filter unread activity by topic")).toHaveValue("Study");
    await expect(row).toContainText("Planner time differs");
    await row.getByRole("button", { name: "Open my planner" }).click();
    await expect(button("Check event")).toBeFocused();
    await button("Check event").click();
    await expect(row).toContainText("at 12:00 EAT");
    await move("2030-01-04T13:00", "2030-01-04T10:00:00Z");
  } finally {
    await organiser.close();
  }
  await button("Use board time").click();
  await expect(row).toContainText("changed again");
  await expect(row).toContainText("· 10:30 EAT");
  await button("Use board time").click();
  await expect(row).toContainText("· 13:00 EAT");
  await page.getByText("Campus board", { exact: true }).click();
  await button("Event updates").click();
  await expect(row).toContainText("Already in your planner");
  await expect(button("Mark as read")).toBeEnabled();
  await button("Back to board").click();
  await button("Upcoming events").click();
  await page.getByLabel("Saved events only").check();
  await row.getByRole("button", { name: "Remove from saved" }).click();
  await expect(page.getByText(/No upcoming events saved/)).toBeVisible();
});
