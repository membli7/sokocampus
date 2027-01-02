import { test, expect } from "@playwright/test";
import { config } from "../../scripts/config.js";

test("a saved listing reflects the author's closure across signed-in sessions", async ({
  page,
  baseURL,
}, info) => {
  process.env.DATABASE_URL = config("e2e").DATABASE_URL;
  const { database, digest, token } = await import("@soko/db");
  async function student() {
    const raw = token();
    const { id } = await database.account.create({
      data: {
        username: "listing-" + token().slice(0, 12),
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
    return { id, raw };
  }
  const owner = await student(),
    reader = await student();
  const message = "Keys found near library " + token().slice(0, 8);
  const id = crypto.randomUUID();
  await database.campusPost.create({
    data: { id, authorId: owner.id, cooperativeId: "campus", topic: "Lost & found", message },
  });
  const job = "Weekend tutor " + token().slice(0, 8);
  await database.campusPost.create({
    data: {
      id: crypto.randomUUID(),
      authorId: owner.id,
      cooperativeId: "campus",
      topic: "Gigs",
      message: job,
    },
  });
  const listing = page.locator("article").filter({ hasText: job });
  const card = page.locator("article").filter({ hasText: message });
  const button = (scope, name) => scope.getByRole("button", { name, exact: true });
  async function visit(actor) {
    await page
      .context()
      .addCookies([
        { name: "soko", value: actor.raw, url: new URL("/", baseURL).href, httpOnly: true },
      ]);
    await page.goto("/campus#board");
    await page.reload();
    await expect(page.getByLabel("Browse board")).toBeEnabled();
  }
  await visit(reader);
  await button(page, "My posts").click();
  await expect(page.getByText("You have no visible posts or replies yet.")).toBeVisible();
  await expect(card).toHaveCount(0);
  await button(page, "Back to board").click();
  await page.getByLabel("Browse board").selectOption("Lost & found");
  await expect(page.getByText(/Lost & found · [0-9]+ loaded/)).toBeVisible();
  await expect(button(card, "Close listing")).toHaveCount(0);
  await button(card, "Save post").click();
  await expect(button(card, "Remove from saved")).toBeVisible();
  await page.getByLabel("Browse board").selectOption("Gigs");
  await button(listing, "Save post").click();
  await button(page, "Gig tracker").click();
  await button(listing, "Mark as applied").click();
  await expect(button(listing, "Undo applied mark")).toBeEnabled();
  await visit(owner);
  await button(page, "Gig tracker").click();
  await expect(page.getByText(/Save a gig posted by another/)).toBeVisible();
  await expect(listing).toHaveCount(0);
  await button(page, "Back to board").click();
  await button(page, "My posts").click();
  await page.getByLabel("Filter my posts by topic").selectOption("Lost & found");
  await expect(button(card, "Close listing")).toBeEnabled();
  await button(page, "Back to board").click();
  await page.getByLabel("Browse board").selectOption("Lost & found");
  await expect(page.getByText(/Lost & found · [0-9]+ loaded/)).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await button(card, "Close listing").click();
  await expect(page.getByText(/Listing closed\. The discussion/)).toBeVisible();
  await expect(card).toHaveCount(0);
  await button(page, "My posts").click();
  await expect(card).toContainText("Listing closed");
  await expect(button(card, "Close listing")).toHaveCount(0);
  await expect(button(card, "Withdraw")).toBeVisible();
  await visit(reader);
  await page.getByRole("link", { name: "My planner" }).click();
  await button(page, "Check saved gigs").click();
  await expect(page.getByText(/1 saved · 0 open to apply · 1 marked as applied/)).toBeVisible();
  await button(page, "Applied").press("Enter");
  await expect(page.getByLabel("Filter saved gigs")).toHaveValue("appliedGigs");
  await expect(button(listing, "Undo applied mark")).toBeEnabled();
  await button(page, "Back to board").click();
  await button(page, "Saved posts").click();
  await expect(card).toContainText("Listing closed");
  await card.screenshot({ path: info.outputPath("closed-listing.png") });
  await button(card, "View discussion").click();
  await expect(page.getByRole("heading", { name: "Discussion", exact: true })).toBeVisible();
  await expect(card).toContainText("Listing closed");
  await expect(button(card, "Reply publicly")).toHaveCount(0);
  await expect(button(card, "Report")).toBeVisible();
});
