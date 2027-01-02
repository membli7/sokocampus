import { test, expect } from "@playwright/test";
import { config } from "../../scripts/config.js";

test("students report, block and appeal with independent staff review", async ({
  page,
  baseURL,
}, info) => {
  process.env.DATABASE_URL = config("e2e").DATABASE_URL;
  const { database, digest, token } = await import("@soko/db");
  const suffix = token().slice(0, 10);
  const message = "Algebra workshop " + suffix;
  const click = (name, scope = page) => scope.getByRole("button", { name, exact: true }).click();
  const article = page.locator("article").filter({ hasText: message });
  async function enter(name, role = "BUYER") {
    const raw = token();
    const { id } = await database.account.create({
      data: {
        username: name + "-" + suffix,
        passwordHash: "disabled",
        memberships: {
          create: { cooperative: { connect: { id: "campus" } }, grants: { create: { role } } },
        },
        sessions: { create: { digest: digest(raw), expiresAt: new Date(Date.now() + 300000) } },
      },
    });
    return { id, raw };
  }
  async function visit(user) {
    await page
      .context()
      .addCookies([
        { name: "soko", value: user.raw, url: new URL("/", baseURL).href, httpOnly: true },
      ]);
    await page.goto("/campus#board");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Campus board", exact: true })).toBeVisible();
  }
  async function inspect(label) {
    await expect(article).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await article.screenshot({ path: info.outputPath(label + ".png") });
  }
  const author = await enter("author"),
    peer = await enter("peer"),
    staff = await enter("staff", "STAFF"),
    reviewer = await enter("reviewer", "STAFF");
  await database.campusPost.create({
    data: {
      id: crypto.randomUUID(),
      authorId: author.id,
      cooperativeId: "campus",
      topic: "Study",
      message,
    },
  });
  await visit(peer);
  await click("Save post", article);
  await expect(article.getByRole("button", { name: "Remove from saved" })).toBeVisible();
  await page.reload();
  await click("Saved posts");
  await inspect("saved");
  await click("Back to board");
  await click("Report", article);
  await article.getByLabel("Report category").selectOption("Spam");
  await inspect("report");
  await click("Send report", article);
  await expect(page.getByText("Sent for staff review")).toBeVisible();
  await expect(article).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await click("Block", article);
  await expect(page.getByText("Account blocked")).toBeVisible();
  await expect(article).toHaveCount(0);
  await click("Saved posts");
  await expect(page.getByText("No entries here yet.")).toBeVisible();
  await expect(article).toHaveCount(0);
  await click("Back to board");
  await click("Blocked accounts");
  await click("Unblock");
  await expect(page.getByText("Account unblocked")).toBeVisible();
  await visit(staff);
  await click("Review reports");
  await click("Remove", article);
  await article.getByLabel("Reason for decision").fill("Duplicate event");
  await click("Confirm decision", article);
  await expect(page.getByText("Removed", { exact: true })).toBeVisible();
  await visit(author);
  await click("My decisions");
  await click("Appeal", article);
  await article.getByLabel("Why should staff reconsider?").fill("This is a separate class");
  await inspect("appeal");
  await click("Submit appeal", article);
  await expect(article.getByText("Appeal pending")).toBeVisible();
  await visit(reviewer);
  await click("Review reports");
  await click("Reinstate", article);
  await article.getByLabel("Reason for decision").fill("Confirmed separate class");
  await inspect("review");
  await click("Confirm decision", article);
  await expect(page.getByText("Post reinstated")).toBeVisible();
  await click("Back to board");
  await click("Audit trail");
  await expect(page.locator("article").filter({ hasText: "reviewer-" + suffix })).toContainText(
    "APPEALED → VISIBLE",
  );
  await visit(peer);
  await expect(article).toBeVisible();
});
