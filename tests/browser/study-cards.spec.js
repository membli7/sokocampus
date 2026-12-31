import { test, expect } from "@playwright/test";
import { config } from "../../scripts/config.js";

test("two students publish, save and practise a moderated revision card", async ({
  page,
  baseURL,
}, info) => {
  process.env.DATABASE_URL = config("e2e").DATABASE_URL;
  const { database, digest, token } = await import("@soko/db");
  async function visit() {
    const raw = token();
    const username = "card-" + token().slice(0, 12);
    await database.account.create({
      data: {
        username,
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
    await page
      .context()
      .addCookies([{ name: "soko", value: raw, url: new URL("/", baseURL).href, httpOnly: true }]);
    await page.goto("/campus#board");
    await page.reload();
    await expect(page.getByLabel("Post as @" + username)).toBeEnabled();
    return raw;
  }
  const question = "What is a palindrome? " + token().slice(0, 8);
  const answer = "A sequence that reads the same forwards and backwards.";
  const post = page.locator("article").filter({ hasText: question });
  const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
  const original = await visit();
  await page.getByLabel(/Course code/).fill("csc-101");
  await page.getByLabel("Share a revision card").check();
  await page.getByLabel(/Question as/).fill(question);
  await page.getByLabel(/Shared answer/).fill(answer);
  await button("Publish revision card").click();
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
  await expect(post).toBeVisible();
  await visit();
  await page.getByLabel("Browse board").selectOption("Study");
  await page.getByLabel(/Filter by course/).fill("CSC 101");
  await button("Apply course").click();
  await expect(button("Clear CSC101")).toBeEnabled();
  await expect(post).toContainText("CSC101");
  await button("Save post", post).click();
  await expect(button("Remove from saved", post)).toBeVisible();
  await page.getByRole("link", { name: "Study room", exact: true }).click();
  await page.reload();
  await button("Show my courses").click();
  await expect(page.getByText("1 saved · 0 marked")).toBeVisible();
  await button("Practise all cards for CSC101").click();
  await expect(post).toBeVisible();
  await expect(page.getByText(answer, { exact: true })).toHaveCount(0);
  await button("Show shared answer").press("Enter");
  await expect(post).toContainText(answer);
  await button("Mark for review").press("Enter");
  await expect(page.getByText("Marked for review", { exact: true })).toBeVisible();
  await page.reload();
  await button("Show my courses").click();
  await expect(page.getByText("1 saved · 1 marked")).toBeVisible();
  await button("Review marked cards for CSC101").click();
  await expect(post).toBeVisible();
  await expect(page.getByText(answer, { exact: true })).toHaveCount(0);
  await button("Show shared answer").click();
  await expect(post).toContainText(answer);
  await button("Remove from review").click();
  await expect(page.getByText("Removed from review. Still saved.")).toBeVisible();
  await button("Practise saved cards").click();
  await expect(page.getByText(/No marked cards/)).toBeVisible();
  await page.getByLabel("Only cards marked for review").uncheck();
  await button("Practise saved cards").click();
  await button("Show shared answer").click();
  await expect(post).toContainText(answer);
  await post.screenshot({ path: info.outputPath("saved-card.png") });
  await button("Open discussion").click();
  await expect(page.getByRole("heading", { name: "Discussion", exact: true })).toBeVisible();
  await expect(button("Report", post)).toBeVisible();
  await button("Remove from saved", post).click();
  await expect(button("Save post", post)).toBeVisible();
  const response = "Is racecar an example? " + token().slice(0, 8);
  await button("Reply publicly", post).click();
  await page.locator("textarea").fill(response);
  await button("Publish reply").click();
  await expect(page.getByText("Reply published", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Study room", exact: true }).click();
  await button("Practise saved cards").click();
  await expect(page.getByText(/No saved cards yet/)).toBeVisible();
  await button("Show my courses").click();
  await expect(page.getByText(/No saved cards with course codes/)).toBeVisible();

  // Replace the real session without a cross-tab message or visibility event.
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page
    .context()
    .addCookies([
      { name: "soko", value: original, url: new URL("/", baseURL).href, httpOnly: true },
    ]);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("heading", { name: "Your session changed" })).toBeFocused();
  await expect(page.getByText(/No saved cards with course codes/)).toHaveCount(0);
  await page.goto("/campus#board");
  await page.reload();
  await button("Replies to my posts").click();
  await expect(post.locator("blockquote")).toContainText(question);
  await expect(post).toContainText(response);
  const unread = page.getByRole("checkbox", { name: "Unread only" });
  await unread.check();
  await button("Mark as read", post).click();
  await expect(page.getByText(/No unread replies/)).toBeVisible();
  await unread.uncheck();
  await button("Mark as unread", post).click();
  await expect(button("Mark as read", post)).toBeEnabled();
  await button("View discussion", post).click();
  await expect(page.getByText(response, { exact: true })).toBeVisible();
  await expect(button("Back to replies")).toBeEnabled();
});
