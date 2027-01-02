import { test, expect } from "@playwright/test";
test("student can plan, export and revise without an account", async ({ page }) => {
  await page.route("**/api/v1/identity", (r) => r.fulfill({ json: { roles: [], csrf: "guest" } }));
  await page.goto("/campus");
  await page.getByPlaceholder("e.g. Submit database assignment").fill("Physics");
  await page.locator("input[name=when]").fill("2027-01-04T09:00");
  await page.getByRole("button", { name: "Add to planner" }).click();
  await page.getByLabel("Keep on reload in this tab").check();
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

test("student opens a discussion, replies and returns to the board", async ({ page }) => {
  const root = {
    id: "ad17f391-4959-44b6-ab44-4e68c171466b",
    parentId: null,
    topic: "Study",
    author: "peer",
    message: "Maths group",
    mine: false,
    createdAt: "2026-12-22T09:00:00Z",
  };
  const items = [root];
  let payload;
  await page.route("**/api/v1/identity", (route) =>
    route.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "test" } }),
  );
  await page.route("**/api/v1/board*", (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      payload = req.postDataJSON();
      items.push({
        ...root,
        id: payload.key,
        parentId: payload.parentId,
        message: payload.message,
        author: "learner",
        mine: true,
      });
      return route.fulfill({ json: { id: payload.key } });
    }
    const thread = new URL(req.url()).searchParams.get("thread");
    return route.fulfill({ json: { items: thread === root.id ? items : [root], next: null } });
  });
  await page.goto("/campus#board");
  await page.getByRole("button", { name: "View discussion" }).click();
  await expect(page.getByText(/Original post/)).toBeVisible();
  await expect(page.locator("textarea")).toHaveCount(0);
  await page.getByRole("button", { name: "Reply publicly" }).click();
  await expect(page.locator("textarea")).toBeFocused();
  await page.locator("textarea").fill("I can help with calculus.");
  await page.getByRole("button", { name: "Publish reply" }).click();
  await expect(page.getByText("I can help with calculus.")).toBeVisible();
  expect(payload).toEqual({
    action: "reply",
    parentId: root.id,
    message: "I can help with calculus.",
    key: expect.any(String),
  });
  await page.getByRole("button", { name: "Reply publicly" }).last().click();
  await page.getByRole("button", { name: "Cancel reply" }).click();
  await page.getByRole("button", { name: "Back to board" }).click();
  await expect(page.getByRole("button", { name: "Publish post" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("private saves support keyboard access, planning and clearing with confirmation", async ({
  page,
}) => {
  const item = {
    id: "ad17f391-4959-44b6-ab44-4e68c171466b",
    mine: false,
    topic: "Gigs",
    author: "peer",
    message: "Tutor wanted",
    parentId: null,
    createdAt: "2026-12-22T09:00:00Z",
    saved: false,
  };
  const actions = [];
  await page.route("**/api/v1/identity", (route) =>
    route.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "test" } }),
  );
  await page.route("**/api/v1/board*", (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      const { action } = req.postDataJSON();
      actions.push(action);
      item.saved = action === "save";
      return route.fulfill({ json: action === "clearSaved" ? { cleared: true } : { id: item.id } });
    }
    const saved = new URL(req.url()).searchParams.get("view") === "saved";
    return route.fulfill({
      json: { items: saved && !item.saved ? [] : [item], next: null, verifiedOnly: false },
    });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("/campus#board");
  await button("Save post").press("Enter");
  await expect(button("Remove from saved")).toBeVisible();
  await button("Saved posts").click();
  await expect(page.getByText("Tutor wanted")).toBeVisible();
  await button("Add to planner").click();
  await expect(page.getByPlaceholder("e.g. Submit database assignment")).toHaveValue(item.message);
  await page.getByText("Campus board", { exact: true }).click();
  await button("Saved posts").click();
  page.once("dialog", (d) => d.accept());
  await button("Remove from saved").click();
  await expect(page.locator("article")).toHaveCount(0);
  await button("Back to board").click();
  await button("Save post").click();
  await button("Saved posts").click();
  page.once("dialog", (d) => d.dismiss());
  await button("Clear saved posts").click();
  await expect(page.getByText("Tutor wanted")).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await button("Clear saved posts").click();
  await expect(page.getByText("Saved posts cleared.")).toBeVisible();
  expect(actions).toEqual(["save", "unsave", "save", "clearSaved"]);
});

test("an event published in EAT carries its time into the planner on a device abroad", async ({
  browser,
}, info) => {
  const context = await browser.newContext({
    timezoneId: "America/New_York",
    viewport: info.project.use.viewport,
    baseURL: info.project.use.baseURL,
  });
  try {
    const page = await context.newPage();
    const events = [];
    await page.route("**/api/v1/identity", (route) =>
      route.fulfill({ json: { username: "organiser", roles: ["BUYER"], csrf: "test" } }),
    );
    await page.route("**/api/v1/board*", (route) => {
      const req = route.request();
      if (req.method() === "POST") {
        const data = req.postDataJSON();
        events.push({
          ...data,
          id: data.key,
          author: "organiser",
          mine: true,
          createdAt: "2026-12-23T09:00:00Z",
        });
        return route.fulfill({ json: { id: data.key } });
      }
      return route.fulfill({
        json: {
          items: new URL(req.url()).searchParams.get("view") === "upcoming" ? events : [],
          next: null,
        },
      });
    });
    await page.goto("/campus#board");
    await page.getByRole("combobox", { name: "Topic" }).selectOption("Events");
    await page.getByLabel(/Start time/).fill("2030-01-04T01:30");
    await page.locator("textarea").fill("Film club screening");
    await page.getByRole("button", { name: "Publish post" }).click();
    await expect(page.getByText("Published", { exact: true })).toBeVisible();
    expect(events[0].eventAt).toBe("2030-01-03T22:30:00Z");
    await page.getByRole("button", { name: "Upcoming events" }).click();
    await expect(page.locator("article time")).toHaveAttribute("datetime", events[0].eventAt);
    await expect(page.locator("article time")).toContainText("EAT");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.getByRole("button", { name: "Add to planner" }).click();
    await expect(page.locator("input[name=when]")).toHaveValue("2030-01-04T01:30");
    await expect(page.getByPlaceholder("e.g. Submit database assignment")).toHaveValue(
      "Film club screening",
    );
  } finally {
    await context.close();
  }
});

async function scheduledPost(page, mine) {
  const root = {
    id: "ad17f391-4959-44b6-ab44-4e68c171466b",
    author: "organiser",
    mine,
    topic: "Events",
    message: "Film screening",
    eventRevision: 0,
    eventAt: "2030-01-04T09:00:00Z",
    createdAt: "2026-12-22T09:00:00Z",
    parentId: null,
  };
  const writes = [],
    checks = [];
  await page.route("**/api/v1/identity", (route) =>
    route.fulfill({
      json: { username: mine ? "organiser" : "learner", roles: ["BUYER"], csrf: "test" },
    }),
  );
  await page.route("**/api/v1/board*", (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      const data = req.postDataJSON();
      writes.push(data);
      if (data.action === "reschedule") root.eventAt = data.eventAt;
      if (data.action === "cancelEvent") root.cancelledAt = "2026-12-26T10:00:00Z";
      root.eventRevision++;
      return route.fulfill({ json: { id: root.id } });
    }
    const thread = new URL(req.url()).searchParams.get("thread");
    if (thread) checks.push(thread);
    return route.fulfill({ json: { items: root.hidden ? [] : [root], next: null } });
  });
  await page.goto("/campus#board");
  await expect(page.getByText(root.message, { exact: true })).toBeVisible();
  return {
    root,
    writes,
    checks,
    button: (name) => page.getByRole("button", { name, exact: true }),
  };
}

test("organiser can change a start in EAT and confirm permanent cancellation", async ({ page }) => {
  const { root, writes, button } = await scheduledPost(page, true);
  const manage = page.getByText("Manage event", { exact: true });
  await manage.press("Enter");
  await expect(button("Update time")).toBeDisabled();
  await page.getByLabel("New start time (EAT)").fill("2030-01-05T00:30");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button("Update time").click();
  await expect(page.locator("article h3")).toContainText("Rescheduled");
  expect(writes[0]).toMatchObject({
    action: "reschedule",
    id: root.id,
    eventRevision: 0,
    eventAt: "2030-01-04T21:30:00Z",
  });
  await manage.click();
  page.once("dialog", (dialog) => dialog.dismiss());
  await button("Cancel event").click();
  expect(writes).toHaveLength(1);
  page.once("dialog", (dialog) => dialog.accept());
  await button("Cancel event").click();
  await expect(page.locator("article h3")).toContainText("Cancelled");
  expect(writes[1]).toMatchObject({ action: "cancelEvent", id: root.id, eventRevision: 1 });
  await expect(manage).toHaveCount(0);
  await expect(button("Add to planner")).toHaveCount(0);
});

test("planner checks a linked event on demand and keeps local choices through cancellation or lost access", async ({
  page,
}) => {
  const { root, writes, checks, button } = await scheduledPost(page, false);
  await expect(page.getByText("Manage event", { exact: true })).toHaveCount(0);
  await button("Add to planner").click();
  await expect(page.locator("input[name=when]")).toHaveValue("2030-01-04T12:00");
  await page.getByLabel("Duration (minutes)").fill("75");
  await page.getByPlaceholder("e.g. Submit database assignment").fill("My film club");
  await button("Add to planner").click();
  const plan = page.locator("article").filter({ hasText: "My film club" });
  await expect(plan).toContainText("12:00–13:15 EAT");
  expect(checks).toEqual([]);
  await button("Check event").click();
  await expect(plan).toContainText("Your time matches the board");
  expect(checks).toEqual([root.id]);
  root.eventAt = "2030-01-04T13:00:00Z";
  await button("Check event").click();
  await expect(plan).toContainText("at 16:00 EAT");
  await expect(plan).toContainText("12:00–13:15 EAT");
  await page.getByPlaceholder("e.g. Submit database assignment").fill("Return books");
  await page.locator("input[name=when]").fill("2030-01-04T17:00");
  await button("Add to planner").click();
  const prompts = [];
  page.once("dialog", async (dialog) => {
    prompts.push(dialog.message());
    await dialog.dismiss();
  });
  await button("Use board time").click();
  await expect.poll(() => prompts).toEqual([expect.stringContaining("Return books")]);
  await expect(plan).toContainText("12:00–13:15 EAT");
  page.once("dialog", (dialog) => dialog.accept());
  await button("Use board time").click();
  await expect(plan).toContainText("· 16:00–17:15 EAT");
  root.cancelledAt = "2026-12-26T10:00:00Z";
  await button("Check event").click();
  await expect(plan).toContainText("organiser cancelled");
  root.hidden = true;
  await button("Check event").click();
  await expect(plan).toContainText("Event unavailable");
  await expect(plan).toContainText("· 16:00–17:15 EAT");
  await expect(button("Use board time")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("saved event updates require explicit acknowledgement of the latest revision", async ({
  page,
}) => {
  const root = {
    id: "ad17f391-4959-44b6-ab44-4e68c171466b",
    author: "tutor",
    topic: "Study",
    message: "Calculus workshop",
    eventAt: "2030-01-04T09:00:00Z",
    eventRevision: 0,
    createdAt: "2026-12-22T09:00:00Z",
    mine: false,
    saved: false,
  };
  const writes = [];
  let seen = 0;
  await page.route("**/api/v1/identity", (route) =>
    route.fulfill({ json: { username: "student", roles: ["BUYER"], csrf: "test" } }),
  );
  await page.route("**/api/v1/board*", (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      const cmd = req.postDataJSON();
      writes.push(cmd);
      if (cmd.eventRevision !== root.eventRevision)
        return route.fulfill({ status: 409, json: { code: "EVENT_CHANGED" } });
      if (cmd.action === "save") root.saved = true;
      if (cmd.action === "readEvent") seen = cmd.eventRevision;
      return route.fulfill({ json: { id: root.id } });
    }
    const updates = new URL(req.url()).searchParams.get("view") === "eventUpdates";
    return route.fulfill({
      json: { items: updates && seen === root.eventRevision ? [] : [root], next: null },
    });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("/campus#board");
  await button("Save post").click();
  await expect(page.getByText("Saved. Check Event updates for changes.")).toBeVisible();
  expect(writes[0]).toMatchObject({ action: "save", eventRevision: 0, id: root.id });
  await button("Event updates").press("Enter");
  await expect(page.getByText(/No unread changes/)).toBeVisible();
  root.eventAt = "2030-01-05T10:00:00Z";
  root.eventRevision++;
  await button("Refresh").click();
  await expect(page.locator("article h3")).toContainText("Rescheduled");
  expect(writes).toHaveLength(1);
  root.cancelledAt = "2026-12-26T13:00:00Z";
  root.eventRevision++;
  await button("Mark as read").press("Enter");
  await expect(page.getByText(/The event has changed/)).toBeVisible();
  await button("Refresh").click();
  await expect(page.locator("article h3")).toContainText("Cancelled");
  await expect(button("Add to planner")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button("Mark as read").click();
  await expect(page.getByText(/Marked as read/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Event updates" })).toBeFocused();
  await expect(page.locator("article")).toHaveCount(0);
  expect(writes.slice(1).map((c) => [c.action, c.eventRevision])).toEqual([
    ["readEvent", 1],
    ["readEvent", 2],
  ]);
  await button("Back to board").click();
  await button("Saved posts").click();
  await expect(button("Remove from saved")).toBeVisible();
});

test("topic browsing keeps pagination and drafts separate and closes a listing after confirmation", async ({
  page,
}) => {
  const item = {
    id: "7c815176-9d64-44cc-9f85-784d25a28365",
    message: "Library assistant",
    topic: "Gigs",
    mine: true,
    author: "organiser",
    createdAt: "2026-12-26T09:00:00Z",
    parentId: null,
  };
  const peer = {
    ...item,
    id: "8d840236-16a7-403b-af2c-c1516a4ac7b4",
    message: "Peer tutor",
    author: "peer",
    mine: false,
  };
  const writes = [];
  let finishRefresh;
  const refresh = new Promise((resolve) => {
    finishRefresh = resolve;
  });
  let refreshing = false;
  await page.route("**/api/v1/identity", (route) =>
    route.fulfill({ json: { username: "organiser", roles: ["BUYER"], csrf: "test" } }),
  );
  await page.route("**/api/v1/board*", async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      writes.push(req.postDataJSON());
      item.listingClosedAt = "2026-12-26T14:00:00Z";
      return route.fulfill({ json: { id: item.id } });
    }
    const q = new URL(req.url()).searchParams;
    if (q.get("topic") === "Gigs") {
      if (item.listingClosedAt) {
        refreshing = true;
        await refresh;
      }
      if (q.get("cursor") === item.id || item.listingClosedAt)
        return route.fulfill({ json: { items: [peer], next: null } });
      return route.fulfill({ json: { items: [item], next: item.id } });
    }
    return route.fulfill({
      json: { items: q.get("view") === "saved" ? [{ ...item, saved: true }] : [], next: null },
    });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const browse = page.getByLabel("Browse board");
  await page.goto("/campus#board");
  await page.locator("textarea").fill("Revision group");
  await browse.selectOption("Gigs");
  await expect(page.getByText(item.message)).toBeVisible();
  await button("Resume draft").press("Enter");
  await expect(page.locator("textarea")).toHaveValue("Revision group");
  await page.locator("textarea").fill("");
  await browse.selectOption("Gigs");
  await button("Load more").click();
  await expect(page.getByText(peer.message)).toBeVisible();
  await expect(button("Close listing")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  page.once("dialog", (d) => d.dismiss());
  await button("Close listing").click();
  expect(writes).toHaveLength(0);
  page.once("dialog", (d) => d.accept());
  await button("Close listing").press("Enter");
  await expect.poll(() => refreshing).toBe(true);
  await expect(button("Saved posts")).toBeDisabled();
  await expect(page.getByText("Updating…", { exact: true })).toBeVisible();
  finishRefresh();
  await expect(page.getByText(/Listing closed\. The discussion/)).toBeVisible();
  await expect(button("Saved posts")).toBeEnabled();
  await expect(page.getByText(item.message)).toHaveCount(0);
  expect(writes[0]).toMatchObject({ action: "closeListing", id: item.id });
  await button("Saved posts").click();
  await expect(page.getByText(/Listing closed · Read-only/)).toBeVisible();
  await expect(button("Close listing")).toHaveCount(0);
  await expect(button("Add to planner")).toHaveCount(0);
  await button("Back to board").click();
  await expect(browse).toHaveValue("Gigs");
  await browse.selectOption("Lost & found");
  await expect(page.getByText("No active posts in Lost & found.")).toBeVisible();
  await button("Start a post").click();
  await expect(page.getByRole("combobox", { name: "Topic", exact: true })).toHaveValue(
    "Lost & found",
  );
  await expect(page.locator("textarea")).toBeFocused();
});

test("study practice rechecks each saved answer, clears lost access and keeps personal cards private", async ({
  page,
}) => {
  const first = {
    id: "b0dc1143-f1f9-4140-b7ab-85cff715f326",
    message: "Derivative of x²?",
    topic: "Study",
    author: "tutor",
    saved: true,
  };
  const second = {
    ...first,
    id: "4c12c88e-bb8f-46b9-8678-650241106686",
    message: "Derivative of x³?",
  };
  const queries = [];
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({
      json: { username: "student", deviceScope: "a".repeat(64), roles: ["BUYER"], csrf: "test" },
    }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const q = Object.fromEntries(new URL(r.request().url()).searchParams);
    queries.push(q);
    if (q.thread === second.id) return r.fulfill({ json: { items: [], next: null } });
    if (q.thread === first.id)
      return r.fulfill({ json: { items: [{ ...first, cardAnswer: "2x" }], next: null } });
    if (q.cursor === first.id) return r.fulfill({ json: { items: [second], next: null } });
    return r.fulfill({ json: { items: [first], next: first.id } });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("/campus#study");
  await page.getByLabel("Question", { exact: true }).fill("Private question");
  await page.getByLabel("Answer", { exact: true }).fill("Private answer");
  await button("Add card").click();
  await page.getByLabel("Save on this device").check();
  expect(queries).toEqual([]);
  await button("Practise saved cards").press("Enter");
  await expect(page.getByText(first.message)).toBeVisible();
  await expect(page.getByText("2x", { exact: true })).toHaveCount(0);
  await button("Show shared answer").press("Enter");
  await expect(page.getByText("2x", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Saved revision cards" })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button("Next card").click();
  await expect(page.getByText(second.message)).toBeVisible();
  await expect(page.getByText("2x", { exact: true })).toHaveCount(0);
  await button("Show shared answer").click();
  await expect(page.getByText(/Card unavailable/)).toBeVisible();
  await expect(page.getByText(second.message)).toHaveCount(0);
  expect(queries).toEqual([
    { view: "savedCards" },
    { view: "savedCards", thread: first.id },
    { view: "savedCards", cursor: first.id },
    { view: "savedCards", thread: second.id },
  ]);
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("soko.personal.v2." + "a".repeat(64))).cards,
    ),
  ).toEqual([{ question: "Private question", answer: "Private answer" }]);
});

test("public revision cards require a deliberate choice and never leak into replies", async ({
  page,
}) => {
  const writes = [];
  const post = {
    id: "f799cad3-4911-4a5c-aa74-080eafe7df05",
    message: "Tutorial?",
    author: "peer",
    topic: "Study",
    createdAt: "2026-12-20T08:00:00Z",
    parentId: null,
  };
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "test" } }),
  );
  await page.route("**/api/v1/board*", (r) => {
    if (r.request().method() === "POST") {
      writes.push(r.request().postDataJSON());
      return r.fulfill({ json: { id: post.id } });
    }
    return r.fulfill({ json: { items: [post], next: null } });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("/campus#board");
  await page.getByLabel("Share a revision card").check();
  await page.getByLabel(/Question as/).fill("What is a queue?");
  await expect(button("Publish revision card")).toBeDisabled();
  await page.getByLabel(/Shared answer/).fill("First in, first out");
  await expect(page.getByLabel(/Start time/)).toHaveCount(0);
  page.once("dialog", (d) => d.dismiss());
  await button("Reply publicly").click();
  await expect(page.getByLabel(/Shared answer/)).toHaveValue("First in, first out");
  page.once("dialog", (d) => d.accept());
  await button("Reply publicly").click();
  await page.locator("textarea").fill("Tomorrow");
  await button("Publish reply").click();
  await expect(page.getByText("Reply published", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]).not.toHaveProperty("cardAnswer");
});

test("course filters stay scoped through paging, reset and planner handoff", async ({ page }) => {
  const item = {
    id: "cad7411d-6427-44aa-8330-e68a19cb6883",
    message: "Data structures lab",
    topic: "Study",
    author: "peer",
    courseCode: "CSC101",
    eventAt: "2030-01-04T09:00:00Z",
    createdAt: "2026-12-26T09:00:00Z",
    parentId: null,
  };
  const queries = [];
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "learner", roles: ["BUYER"], csrf: "test" } }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const q = Object.fromEntries(new URL(r.request().url()).searchParams);
    queries.push(q);
    if (q.course !== "CSC101") return r.fulfill({ json: { items: [], next: null } });
    if (q.cursor)
      return r.fulfill({
        json: {
          items: [
            { ...item, id: "20ace935-ba48-4361-8171-bc399587fa29", message: "Older study group" },
          ],
          next: null,
        },
      });
    return r.fulfill({ json: { items: [item], next: item.id } });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const field = page.getByLabel(/Filter by course/);
  await page.goto("/campus#board");
  await page.getByLabel("Browse board").selectOption("Study");
  await field.fill("someone@example.com");
  await button("Apply course").click();
  expect(await field.evaluate((el) => el.validity.patternMismatch)).toBe(true);
  expect(queries.some((q) => q.course)).toBe(false);
  await field.fill("csc 101");
  await field.press("Enter");
  await expect(page.getByText(item.message)).toBeVisible();
  await button("Load more").click();
  await expect(page.getByText("Older study group")).toBeVisible();
  expect(queries.at(-1)).toEqual({ topic: "Study", course: "CSC101", cursor: item.id });
  await field.fill("mat-021B");
  await button("Apply course").click();
  await expect(page.getByText(/No active results for MAT021B/)).toBeVisible();
  expect(queries.at(-1)).toEqual({ topic: "Study", course: "MAT021B" });
  await button("Clear MAT021B").click();
  await expect(page.getByText("No active posts in Study.")).toBeVisible();
  expect(queries.at(-1)).toEqual({ topic: "Study" });
  await button("Upcoming events").click();
  await expect(field).toHaveValue("");
  await field.fill("CSC-101");
  await button("Apply course").click();
  await expect(page.getByText(item.message)).toBeVisible();
  expect(queries.at(-1)).toEqual({ view: "upcoming", course: "CSC101" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await button("Add to planner").click();
  await expect(page.getByPlaceholder("e.g. Submit database assignment")).toHaveValue(
    "CSC101 · Data structures lab",
  );
});

test("course practice retains the code when revealing and switching cards", async ({ page }) => {
  const card = {
    id: "538e6798-de7b-4125-830f-908163206ef3",
    message: "FIFO?",
    author: "peer",
    saved: true,
    courseCode: "CS101",
  };
  const queries = [];
  await page.route("**/api/v1/identity", (r) =>
    r.fulfill({ json: { username: "student", roles: ["BUYER"], csrf: "test" } }),
  );
  await page.route("**/api/v1/board*", (r) => {
    const q = Object.fromEntries(new URL(r.request().url()).searchParams);
    queries.push(q);
    if (q.cursor) return r.fulfill({ json: { items: [], next: null } });
    return r.fulfill({
      json: {
        items: [q.thread ? { ...card, cardAnswer: "First in, first out" } : card],
        next: card.id,
      },
    });
  });
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await page.goto("/campus#study");
  await page.getByLabel(/Practice course/).fill("cs-101");
  await click("Practise saved cards");
  await click("Show shared answer");
  await expect(page.getByText("First in, first out")).toBeVisible();
  await click("Next card");
  await expect(page.getByText("No more cards available.")).toBeVisible();
  expect(queries).toEqual(
    [{}, { thread: card.id }, { cursor: card.id }].map((extra) => ({
      view: "savedCards",
      course: "CS101",
      ...extra,
    })),
  );
});

test("the planner checks the revision again before applying a move and preserves concurrent edits", async ({
  page,
}) => {
  const { root, button, writes, checks } = await scheduledPost(page, false);
  await button("Add to planner").click();
  await button("Add to planner").click();
  const entry = page.locator("article").filter({ hasText: root.message });
  root.eventAt = "2030-01-04T11:00:00Z";
  root.eventRevision++;
  await button("Check event").click();
  await expect(entry).toContainText("at 14:00 EAT");
  root.eventAt = "2030-01-04T12:00:00Z";
  root.eventRevision++;
  await button("Use board time").click();
  await expect(entry).toContainText("changed again");
  await expect(entry).toContainText("at 15:00 EAT");
  await expect(entry).toContainText("· 12:00 EAT");
  root.eventRevision += 2;
  await button("Use board time").click();
  await expect.poll(() => checks.length).toBe(3);
  await expect(button("Use board time")).toBeEnabled();
  await expect(entry).toContainText("· 12:00 EAT");
  // Keep a second task added while the board revalidation is in flight.
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  let started = false;
  await page.route(
    "**/api/v1/board?thread=*",
    async (route) => {
      started = true;
      await pending;
      await route.fallback();
    },
    { times: 1 },
  );
  await button("Use board time").click();
  await expect.poll(() => started).toBe(true);
  await expect(button("Check event")).toBeFocused();
  const title = page.getByLabel("Class, event or deadline");
  await title.fill("Private reading");
  await page.locator("input[name=when]").fill("2030-01-05T10:00");
  await button("Add to planner").click();
  await title.focus();
  release();
  await expect(entry).toContainText("Planner updated");
  await expect(entry).toContainText("· 15:00 EAT");
  await expect(page.getByRole("checkbox", { name: "Private reading" })).toBeVisible();
  // A late result must not steal focus from a new draft.
  await expect(title).toBeFocused();
  expect(writes).toEqual([]);
});

test("a cancellation or loss of access during confirmation leaves the planner untouched", async ({
  page,
}) => {
  const { root, button, writes } = await scheduledPost(page, false);
  await button("Add to planner").click();
  await button("Add to planner").click();
  const entry = page.locator("article").filter({ hasText: root.message });
  root.eventAt = "2030-01-04T11:00:00Z";
  root.eventRevision++;
  await button("Check event").click();
  await expect(entry).toContainText("at 14:00 EAT");
  root.hidden = true;
  await button("Use board time").click();
  await expect(entry).toContainText("Event unavailable");
  await expect(button("Use board time")).toHaveCount(0);
  root.hidden = false;
  await button("Check event").click();
  await expect(button("Use board time")).toBeEnabled();
  root.cancelledAt = "2029-11-10T10:00:00Z";
  root.eventRevision++;
  await button("Use board time").click();
  await expect(entry).toContainText("organiser cancelled");
  await expect(button("Use board time")).toHaveCount(0);
  await expect(entry).toContainText("· 12:00 EAT");
  expect(writes).toEqual([]);
});

test("planner review from event updates keeps private titles and read marks separate", async ({
  page,
}, info) => {
  const { root, button, writes, checks } = await scheduledPost(page, false);
  await button("Add to planner").click();
  await page.getByLabel("Class, event or deadline").fill("My private title");
  await button("Add to planner").click();
  await expect(button("Check event")).toBeVisible();
  root.saved = true;
  root.eventAt = "2030-01-04T13:00:00Z";
  root.eventRevision++;
  await page.getByText("Campus board", { exact: true }).click();
  await button("Event updates").click();
  await expect(page.getByText(/Planner time differs/)).toBeVisible();
  await expect(page.locator("body")).not.toContainText("My private title");
  await expect(button("Add to planner")).toHaveCount(0);
  const row = page.locator("article").filter({ hasText: root.message });
  await row.screenshot({ path: info.outputPath("changed.png") });
  await button("Open my planner").press("Enter");
  await expect(button("Check event")).toBeFocused();
  await expect(page).toHaveURL(/\/campus#planner$/);
  expect(checks).toEqual([]);
  root.cancelledAt = "2029-12-01T10:00:00Z";
  await page.getByText("Campus board", { exact: true }).click();
  await button("Event updates").click();
  await expect(row).toContainText("still in your planner");
  await expect(row).not.toContainText("Planner time differs");
  await button("Open my planner").click();
  await expect(button("Check event")).toBeFocused();
  await button("Check event").press("Enter");
  await expect(page.getByText(/organiser cancelled/)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "My private title" })).toBeVisible();
  expect(writes).toEqual([]);
  expect(checks).toEqual([root.id]);
});
