import { chromium, expect, test } from "@playwright/test";
import { mkdir, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function reviewPage(browser, baseURL, cleanup) {
  if (test.info().project.name !== "zoom") {
    const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
    cleanup.push(() => page.close());
    return page;
  }
  const profile = await mkdtemp(join(tmpdir(), "soko-review-"));
  await mkdir(join(profile, "Default"));
  // Chromium stores native zoom as a logarithm to base 1.2.
  await writeFile(
    join(profile, "Default", "Preferences"),
    JSON.stringify({ partition: { default_zoom_level: { x: Math.log(2) / Math.log(1.2) } } }),
  );
  const context = await chromium.launchPersistentContext(profile, {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL,
    viewport: null,
    args: ["--window-size=1440,1024", "--force-device-scale-factor=1"],
  });
  cleanup.push(async () => {
    await context.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  });
  return context.pages()[0];
}

export async function tab(page, target, key = "Enter") {
  await expect(target).toBeVisible();
  for (let i = 0; i < 60; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) {
      await expect(target).toHaveCSS("outline-style", "solid");
      // A sticky header must not cover the keyboard target.
      await expect
        .poll(
          () =>
            target.evaluate((el) => {
              const b = el.getBoundingClientRect();
              return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
            }),
          { timeout: 1500, message: "Keyboard visibility for " + target },
        )
        .toBe(true);
      if (key) await page.keyboard.press(key);
      return;
    }
    await page.keyboard.press("Tab");
  }
  throw Error("Tab did not reach " + target);
}
export async function type(page, target, value) {
  await tab(page, target, null);
  await page.keyboard.press("Control+a");
  await page.keyboard.type(value);
}

export async function capture(page, name) {
  const zoom = test.info().project.name === "zoom";
  for (const [width, height] of zoom
    ? [[0, 0]]
    : [
        [360, 800],
        [768, 1024],
        [1440, 1024],
        [390, 844],
      ]) {
    if (!zoom) await page.setViewportSize({ width, height });
    await page.evaluate(async () => {
      window.scrollTo(0, 0);
      await document.fonts.ready;
      await Promise.all(
        [...document.images].map((i) => {
          i.loading = "eager";
          return i.decode().catch(() => {});
        }),
      );
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const stats = await page.evaluate(() => {
      const short = new Set(),
        clipped = new Set(),
        contrast = new Set();
      function rgb(c) {
        return c.match(/[\d.]+/g).map(Number);
      }
      function luminance(c) {
        const [r, g, b] = rgb(c)
          .map((x) => x / 255)
          .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
        return r * 0.2126 + g * 0.7152 + b * 0.0722;
      }
      for (const el of document.querySelectorAll("body *")) {
        const box = el.getBoundingClientRect();
        if (
          !el.checkVisibility({ contentVisibilityAuto: true }) ||
          !box.width ||
          !box.height ||
          !(el instanceof HTMLElement)
        )
          continue;
        const css = getComputedStyle(el);
        if (
          el.closest("details:not([open])") &&
          !el.closest("summary") &&
          el.localName !== "details"
        )
          continue;
        if (css.visibility === "hidden" || css.position === "fixed") continue;
        const label = el.localName + "." + el.className;
        if (el.matches("button,summary,select,input,a[href]")) {
          const hit = el.matches("[type=radio],[type=checkbox]")
            ? el.closest("label").getBoundingClientRect()
            : box;
          if (hit.height < 43.9 || hit.width < 43.9)
            short.add(label + " " + Math.floor(hit.width) + "x" + Math.floor(hit.height));
        }
        if (
          el.matches("button,summary,select,input,.money,a[href]") &&
          (box.left < -1 ||
            box.right > innerWidth + 1 ||
            (el.matches(".money,button") && el.scrollWidth > el.clientWidth + 1))
        )
          clipped.add(label);
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        let bg = el;
        while (bg.parentElement && getComputedStyle(bg).backgroundColor === "rgba(0, 0, 0, 0)")
          bg = bg.parentElement;
        const a = luminance(css.color),
          b = luminance(getComputedStyle(bg).backgroundColor);
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < 4.5) contrast.add(label + " " + ratio.toFixed(2));
      }
      return {
        width: innerWidth,
        height: innerHeight,
        scale: devicePixelRatio,
        overflow: document.documentElement.scrollWidth - innerWidth,
        broken: [...document.images].filter((i) => !i.naturalWidth).length,
        clipped: [...clipped],
        short: [...short],
        contrast: [...contrast],
      };
    });
    if (zoom) expect(stats.scale).toBe(2);
    console.log(name, JSON.stringify(stats));
    expect
      .soft(stats, name)
      .toMatchObject({ overflow: 0, broken: 0, short: [], clipped: [], contrast: [] });
    if (zoom) {
      // Omitting the clip avoids applying Chrome's native zoom twice.
      const session = await page.context().newCDPSession(page);
      try {
        const { data } = await session.send("Page.captureScreenshot", { format: "png" });
        const png = Buffer.from(data, "base64");
        expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(stats.width * stats.scale);
        await writeFile(test.info().outputPath(name + "-zoom.png"), png);
      } finally {
        await session.detach();
      }
    } else if (width === 390 || width === 1440)
      await page.screenshot({
        path: test.info().outputPath(name + "-" + width + ".png"),
        fullPage: true,
        animations: "disabled",
        scale: "css",
      });
  }
}
