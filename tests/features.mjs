import { strict as assert } from "node:assert";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { build } from "vite";
import { catalog } from "../src/studioTools.ts";
const folder = resolve("release/WebSharp-Studio");
assert.equal(catalog.length, 9);
assert(!catalog.includes("quest"));
assert(!existsSync(resolve(folder, "quest.html")));
const browser = await chromium.launch({
  channel: process.env.CHROME_PATH ? undefined : "chromium",
  executablePath: process.env.CHROME_PATH,
});
const ctx = await browser.newContext({ locale: "en-US" });
ctx.setDefaultTimeout(7500);
const errors = [];
ctx.on("page", (p) => {
  p.on("dialog", (d) => d.accept());
  p.on("pageerror", (e) => errors.push(e.message));
});
await ctx.route("https://studio.test/**", (r) =>
  r.fulfill({
    path: resolve(folder, new URL(r.request().url()).pathname.slice(1)),
  }),
);
async function page(name) {
  const p = await ctx.newPage();
  await p.goto("https://studio.test/" + name + ".html");
  await p.waitForFunction(() => window.websharpStudio);
  return p;
}
async function submit(p, key) {
  const panel = p.locator(".workPanel");
  if (key) await panel.locator("nav button").filter({ hasText: key }).click();
  await panel.locator("button[type=submit]").click();
  await panel.locator("pre[role=status]").waitFor();
  return panel.locator("pre").innerText();
}
try {
  const agent = await page("agent");
  const rpc = (n, args = {}) =>
    agent.evaluate(([n, a]) => window.studioClient(n, a), [n, args]);
  const invoke = (target, command, input = {}) =>
    rpc("studio_invoke", { target, command, input });
  const inspect = (target) => rpc("studio_inspect", { target });
  const open = async (app) => (await rpc("studio_open", { app })).target;
  const ppt = await open("ppt"),
    slides = ctx.pages().at(-1);
  const edit = await invoke(ppt, "edit", {
    page: 1,
    ops: [{ op: "notes", text: "PRIVATE TEST" }],
  });
  assert(edit.change.paths.includes("slides[1].notes"));
  assert(
    (await inspect(edit.target)).commands
      .find((c) => c.name === "chart")
      .input.includes("csv (string)"),
  );
  const snap = invoke(edit.target, "snapshot");
  await slides
    .locator('[data-studio="bar"] button')
    .getByText("Continue")
    .or(slides.getByRole("button", { name: "Continue", exact: true }))
    .first()
    .click();
  const screen = (await snap).result;
  assert(
    screen.previewDataUrl.startsWith("data:image/jpeg;base64,") &&
      screen.width > 100,
  );
  const restored = await invoke(edit.target, "restoreChange", {
    id: edit.change.id,
  });
  assert.notEqual((await inspect(restored.target)).data.notes, "PRIVATE TEST");
  const chart = await invoke(restored.target, "chart", {
    kind: "scatter",
    csv: "X,A,B\n1,4,5\n5,3,7",
  });
  assert(chart.change);
  const themed = await invoke(chart.target, "repeatObjects", {
    footer: "Demo Footer",
  });
  await slides.locator(".notes").fill("Manual note");
  const latest = await inspect(themed.target);
  const partial = await invoke(latest.target, "restoreChange", {
    id: themed.change.id,
  });
  assert.deepEqual(partial.result.conflicts, [1]);
  assert(partial.result.restored.includes(2));
  assert.equal((await inspect(themed.target)).data.notes, "Manual note");
  const video = await open("video");
  const layer = await invoke(video, "videoLayer", {
    name: "V2",
    start: 1,
    end: 5,
  });
  const frame = await invoke(layer.target, "keyframe", {
    name: "V2",
    time: 2,
    x: 0.8,
  });
  assert.equal((await inspect(frame.target)).data.layers[0].keys[0].x, 0.8);
  await ctx.pages().at(-1).locator(".layerRow button").waitFor();
  const locked = await invoke(frame.target, "trackControl", {
    name: "V2",
    op: "lock",
  });
  await assert.rejects(
    invoke(locked.target, "keyframe", { name: "V2", time: 2 }),
    /locked/,
  );
  console.log(
    "PASS slide checkpoints, preview, scatter plot and overlay keyframes",
  );
  const code = await open("code"),
    codePage = ctx.pages().at(-1);
  const edited = await invoke(code, "edit", {
    from: 0,
    to: 0,
    text: "// PRIVATE TEST\n",
  });
  const pending = rpc("studio_save", { target: edited.target }).catch(
    (e) => e.message,
  );
  await codePage.getByText("Save file", { exact: false }).first().waitFor();
  const privacy = await page("privacy");
  await privacy.locator(".workTrigger").click();
  const rows = JSON.parse(await submit(privacy, "Connected tabs"));
  const id = rows.find((r) => r.app === "code" && r.busy).connectionId;
  await privacy.locator("input[name=id]").fill(id);
  assert(!JSON.parse(await submit(privacy)).some((r) => r.connectionId === id));
  assert.match(await pending, /disconnect|closed|cancel/i);
  assert.equal((await inspect(themed.target)).target.app, "ppt");
  const activity = await submit(privacy, "Local activity");
  assert(activity.includes("cancelled") && !activity.includes("PRIVATE TEST"));
  const panel = privacy.locator(".workPanel");
  await panel
    .locator("nav button")
    .filter({ hasText: "Restore backup" })
    .click();
  const picker = privacy.waitForEvent("filechooser");
  await panel.locator("button[type=submit]").click();
  await (
    await picker
  ).setFiles({
    name: "word.backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        format: "StudioDraft",
        version: 1,
        app: "word",
        data: { title: "Restored", html: "<p>draft OK</p>" },
      }),
    ),
  });
  await panel.getByText("word.html#draft=", { exact: false }).waitFor();
  const url = await panel.locator("pre").innerText();
  const draft = await ctx.newPage();
  await draft.goto(new URL(url, privacy.url()).href);
  await draft.locator(".ProseMirror").getByText("draft OK").waitFor();
  console.log(
    "PASS revoke pending save, independent peer, minimal audit and separate draft restore",
  );
  const portal = await page("index");
  await portal.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["<p>Sample</p>"], "page.html"));
    dt.items.add(new File(["<svg/>"], "icon.svg"));
    window.dispatchEvent(new DragEvent("drop", { dataTransfer: dt }));
  });
  const listing = JSON.parse(
    await portal.locator(".workPanel pre").innerText(),
  );
  assert.deepEqual(
    listing.map((x) => x.app),
    ["word", "illustrator"],
  );
  console.log("PASS multi-file drop and app mapping");
  const harness = await page("privacy");
  const [bundle] = await build({
    configFile: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      minify: false,
      lib: {
        entry: resolve("tests/feature-entry.ts"),
        formats: ["iife"],
        name: "TestStudio",
      },
    },
  });
  await harness.addScriptTag({
    content: bundle.output.find((x) => x.type === "chunk").code,
  });
  const result = await harness.evaluate(async () => {
    const { projectPage, partialText, languageTools, cues, parseCues } =
      window.TestStudio;
    const files = {
      "entry.html":
        '<link rel="stylesheet" href="styles.css"><body><script type="module" src="src/main.js"></script>',
      "styles.css": "body{color:red}",
      "src/main.js": 'import {n} from "./lib.js";parent.postMessage(n,"*")',
      "src/lib.js": "export const n=42",
    };
    const html = await projectPage(
      "entry.html",
      async (path) => new Blob([files[path]]),
    );
    const frame = document.createElement("iframe");
    frame.sandbox = "allow-scripts";
    frame.srcdoc = html;
    const ran = new Promise((r) => {
      window.addEventListener("message", (e) => {
        if (e.source === frame.contentWindow) r(e.data);
      });
      setTimeout(() => r(false), 3000);
    });
    document.body.append(frame);
    const renamed = languageTools(
      new Map([
        ["/a.ts", "export function add(){}"],
        ["/b.ts", 'import {add} from "./a"; add(); // add'],
      ]),
      "/a.ts",
      17,
      "rename",
      "sum",
    );
    const base = Array.from({ length: 50 }, (_, i) => String(i)).join("\n"),
      edited = base.replace(/^0/, "first").replace(/49$/, "last");
    const sub = parseCues(
      "WEBVTT\n\n00:00:01.230 --> 00:00:03.500 align:start\nsample\n",
      "B",
    );
    return {
      ran: await ran,
      renamed,
      partial: partialText(base, edited, "1").endsWith("49"),
      reverse: partialText(base, edited, "1", true).startsWith("0"),
      sub: cues(sub, true),
    };
  });
  assert.equal(result.ran, 42);
  assert.equal(result.renamed.length, 3);
  assert(result.partial && result.reverse);
  assert(result.sub.includes("00:00:03.500 align:start"));
  await harness.evaluate(() => {
    localStorage.setItem("studio.review.v1", "on");
    const signal = new AbortController().signal;
    const messages = [
      { role: "user", content: "public\n\n--- a.txt ---\nprivate" },
      { role: "tool", content: "private tool result" },
    ];
    window.sendAgain = () =>
      window.TestStudio.reviewMessages(messages, signal, "mock");
    window.requestBody = window.sendAgain();
  });
  const checks = harness.locator("dialog input");
  await checks.nth(1).uncheck();
  await checks.nth(2).uncheck();
  await harness.getByText("Send selected").click();
  const redacted = JSON.stringify(
    await harness.evaluate(() => window.requestBody),
  );
  assert(!redacted.includes("private") && redacted.includes("public"));
  await harness.evaluate(() => {
    window.requestBody = window.sendAgain();
  });
  assert(!(await checks.nth(2).isChecked()));
  await harness.getByText("Send selected").click();
  assert.deepEqual(errors, []);
  console.log(
    "PASS sandboxed modules, TS rename across files, partial hunks, VTT and request redaction",
  );
} finally {
  await browser.close();
}
