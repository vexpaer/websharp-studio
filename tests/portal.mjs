import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { existsSync, mkdirSync, readFileSync } from "node:fs";

const executablePath = process.env.CHROME_PATH || undefined;
const browser = await chromium.launch(
  executablePath ? { executablePath } : { channel: "chromium" },
);
const errors = [];
mkdirSync("dist/qa", { recursive: true });

try {
  // Verify dist/pages/ deployment artifact completeness
  for (const file of [
    "index.html",
    "privacy.html",
    "agent.html",
    "code.html",
    "illustrator.html",
    "prompts.html",
    "quest.html",
    "video.html",
    "word.html",
    "ppt.html",
    "WebSharp-Studio.zip",
    ".nojekyll",
  ]) {
    assert.ok(
      existsSync(resolve("dist/pages", file)),
      `Missing dist/pages/${file}`,
    );
  }
  const indexHtml = readFileSync(resolve("dist/pages/index.html"), "utf8");
  assert.match(indexHtml, /<meta name="websharp" content="runtime">/);
  assert.match(indexHtml, /<meta name="description"/);
  assert.match(indexHtml, /<link rel="icon" type="image\/svg\+xml"/);
  const privacyHtml = readFileSync(resolve("dist/pages/privacy.html"), "utf8");
  assert.match(privacyHtml, /Web# Privacy Policy/);
  assert.match(privacyHtml, /Web# 隐私政策/);
  assert.match(privacyHtml, /data_collection_permissions/);

  // 1. Light mode (zh-CN) full interaction test + screenshot
  const page = await browser.newPage({
    viewport: { width: 1440, height: 920 },
    locale: "zh-CN",
    colorScheme: "light",
  });
  page.setDefaultTimeout(7000);
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.stack);
  });

  // A cold host can take longer than the SDK's default quick probe.
  await page.addInitScript(() => {
    window.addEventListener("message", ({ source, data }) => {
      if (source !== window || data?.bridge !== "websharp.request" || data.op !== "session.probe") return;
      setTimeout(() => window.postMessage({
        bridge: "websharp.response", id: data.id, ok: true,
        result: { available: true, localAccess: "sandbox" },
      }, "/"), 1100);
    });
  });
  await page.goto(pathToFileURL(resolve("dist/pages/index.html")).href);
  await page.getByText("Web# 就绪 · 沙箱").waitFor();
  await page.locator("h1.ntTitle").waitFor();
  assert.equal(await page.locator(".ntCard").count(), 8);
  await page.screenshot({ path: "dist/qa/portal-light-zh.png", fullPage: true });

  // Category filtering
  await page.locator("#filter-ai-dev").click();
  assert.equal(await page.locator(".ntCard").count(), 2);
  await page.locator("#filter-all").click();
  assert.equal(await page.locator(".ntCard").count(), 8);

  // Inline search filtering
  await page.locator("#portal-filter-input").fill("illustrator");
  assert.equal(await page.locator(".ntCard").count(), 1);
  await page.locator("#portal-filter-input").fill("");
  assert.equal(await page.locator(".ntCard").count(), 8);

  // Switch to Notion Table View
  await page.locator("#view-tab-table").click();
  await page.locator('[data-testid="portal-table"]').waitFor();
  assert.equal(await page.locator(".ntTable tbody tr").count(), 8);
  await page.screenshot({ path: "dist/qa/portal-table.png" });
  await page.locator("#view-tab-gallery").click();

  // Open Cmd+K Quick Jump palette
  await page.locator("#portal-quick-jump").click();
  await page.locator("#portal-cmd-input").waitFor();
  await page.locator("#portal-cmd-input").fill("quest");
  assert.equal(await page.locator(".ntCmdItem").count(), 1);
  await page.keyboard.press("Escape");

  // Toggle Dark theme + screenshot
  await page.locator("#portal-theme-btn").click();
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    "dark",
  );
  await page.screenshot({ path: "dist/qa/portal-dark-zh.png", fullPage: true });
  await page.close();

  // 2. Auto English (en-US) + Mobile viewport check
  const enMobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    locale: "en-US",
    colorScheme: "light",
  });
  enMobile.setDefaultTimeout(7000);
  enMobile.on("pageerror", (e) => errors.push(e.message));
  await enMobile.goto(pathToFileURL(resolve("dist/pages/index.html")).href);
  await enMobile.getByText("Applications", { exact: true }).waitFor();
  await enMobile.getByText("Permission Quest").first().waitFor();
  const overflow = await enMobile.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  assert.equal(overflow, false, "Mobile portal must have zero horizontal overflow");
  await enMobile.screenshot({ path: "dist/qa/portal-mobile-en.png" });
  await enMobile.close();

  assert.deepEqual(errors, []);
  console.log(
    "PASS Studio Portal: Notion gallery/table views, category & search filters, Cmd+K quick jump, light/dark themes, zh/en i18n, mobile responsive, and complete dist/pages/ bundle",
  );
} finally {
  await browser.close();
}
