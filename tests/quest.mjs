import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdirSync, readFileSync } from "node:fs";

const executablePath = process.env.CHROME_PATH || undefined;
const browser = await chromium.launch(
  executablePath ? { executablePath } : { channel: "chromium" },
);
const errors = [];
mkdirSync("dist/qa", { recursive: true });

try {
  const html = readFileSync(
    resolve("release/WebSharp-Studio/quest.html"),
    "utf8",
  );
  assert.match(
    html,
    /<meta name="websharp" content="runtime">/,
    "quest.html must include optional static websharp meta hint",
  );
  assert.match(
    html,
    /<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,/,
    "quest.html must embed inline SVG favicon",
  );

  // Test Chinese locale end-to-end across all 5 stages
  const page = await browser.newPage({
    viewport: { width: 1400, height: 880 },
    locale: "zh-CN",
  });
  page.setDefaultTimeout(7000);
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.stack);
  });

  await page.goto(
    pathToFileURL(resolve("release/WebSharp-Studio/quest.html")).href,
  );
  await page.locator("canvas.qCanvas").waitFor();
  await page.getByRole("button", { name: /运行 probe\(\) 探测/ }).click();
  await page.locator('[data-testid="quest-output"]').waitFor();

  // Stage 2: App root fallback save + traversal test
  await page.locator(".qStageBtn").nth(1).click();
  await page.getByRole("button", { name: /保存并校验存档/ }).click();
  await page.getByRole("button", { name: /尝试越界读取/ }).click();

  // Stage 3: OS Kernel Sandbox defense test
  await page.locator(".qStageBtn").nth(2).click();
  await page.getByRole("button", { name: /触发宿主机路径攻防测试/ }).click();
  assert.match(
    await page.locator('[data-testid="quest-output"]').innerText(),
    /SANDBOX_RESTRICTED/,
  );

  // Stage 4: Process + Network Cookie block + Artifacts
  await page.locator(".qStageBtn").nth(3).click();
  await page.getByRole("button", { name: /启动心跳进程/ }).click();
  await page.getByRole("button", { name: /测试 Cookie 拦截/ }).click();
  await page.getByRole("button", { name: /查看已缓存制品/ }).click();

  // Stage 5: Graceful fallback verification
  await page.locator(".qStageBtn").nth(4).click();
  await page.getByRole("button", { name: /验证纯浏览器降级状态/ }).click();

  // All 5 stages cleared -> score >= 250 and telemetry logged
  const score = Number(
    await page.locator('[data-testid="quest-score"]').innerText(),
  );
  assert(score >= 250, `Expected score >= 250 after 5 stages, got ${score}`);
  assert(
    (await page.locator(".qLogCard").count()) >= 5,
    "Expected live protocol telemetry cards",
  );
  await page.screenshot({ path: "dist/qa/quest.png" });
  await page.close();

  // Verify English auto-localization
  const enPage = await browser.newPage({
    viewport: { width: 1360, height: 860 },
    locale: "en-US",
  });
  enPage.setDefaultTimeout(7000);
  enPage.on("pageerror", (e) => errors.push(e.message));
  await enPage.goto(
    pathToFileURL(resolve("release/WebSharp-Studio/quest.html")).href,
  );
  await enPage.getByText("Trial Progress").waitFor();
  await enPage.getByRole("button", { name: /Run probe\(\) Now/ }).waitFor();
  await enPage.close();

  assert.deepEqual(errors, []);
  console.log(
    "PASS Permission Quest: 5-stage interactive authorization game, Canvas arena, telemetry log, zh/en auto i18n, and static websharp meta",
  );
} finally {
  await browser.close();
}
