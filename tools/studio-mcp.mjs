#!/usr/bin/env node
// MCP stdio. The only renderer entry point is the built-in Agent's tool client.
import { createInterface } from "node:readline";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { studioTools, catalog } from "../src/studioTools.ts";
const tools = studioTools.map(({ function: f }) => ({
  name: f.name,
  description: f.description,
  inputSchema: f.parameters,
}));
const base=existsSync(new URL("../agent.html",import.meta.url))
  ? new URL("../",import.meta.url)
  : new URL("../release/WebSharp-Studio/",import.meta.url);
const origin = "https://studio.localhost";
let browser, launching;
const jobs = new Map();
async function launch() {
  browser = await chromium.launch({
    headless: process.env.STUDIO_HEADLESS === "1",
    channel: process.env.CHROME_PATH ? undefined : "chromium",
    executablePath: process.env.CHROME_PATH || undefined,
  });
  const context = await browser.newContext({ serviceWorkers: "block" });
  // A private, synthetic origin. Never accept a user-supplied URL, script or path.
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const app = catalog.find((name) => url.pathname === "/" + name + ".html");
    if (!app || url.origin !== origin) return route.abort();
    await route.fulfill({
      path: fileURLToPath(
        new URL(app + ".html", base),
      ),
    });
  });
  // Playwright normally dismisses native dialogs. Keep the choice in the user's hands.
  context.on("dialog", async (dialog) => {
    let view;
    try {
      if (dialog.type() !== "confirm") return await dialog.dismiss();
      view = await context.newPage();
      const consent = await view.evaluate(
        (message) =>
          new Promise((resolve) => {
            document.title = "Web# Studio";
            document.body.style.cssText =
              "font:18px/1.6 system-ui;margin:16vh auto;max-width:42em;padding:24px";
            const label = document.createElement("p");
            label.textContent = message;
            document.body.append(label);
            for (const ok of [false, true]) {
              const button = document.createElement("button");
              button.textContent = ok ? "继续 / Continue" : "取消 / Cancel";
              button.style.cssText = "padding:10px 24px;margin-right:16px";
              button.onclick = () => resolve(ok);
              document.body.append(button);
            }
          }),
        dialog.message(),
      );
      if (consent) await dialog.accept();
      else await dialog.dismiss();
    } catch {
      await dialog.dismiss().catch(() => {});
    } finally {
      await view?.close().catch(() => {});
    }
  });
  const page = await context.newPage();
  await page.goto(origin + "/agent.html");
  await page.waitForFunction(() => !!window.studioClient, null, {
    timeout: 10000,
  });
  return page;
}
async function call(id, params) {
  const { name, arguments: args = {} } = params;
  if (!tools.some((t) => t.name === name)) throw Error("Unknown Studio tool");
  const ctrl = new AbortController();
  jobs.set(id, ctrl);
  try {
    const page = await (launching ??= launch());
    ctrl.signal.throwIfAborted();
    const cancel = () =>
      void page
        .evaluate((key) => window.studioJobs?.get(key)?.abort(), id)
        .catch(() => {});
    ctrl.signal.addEventListener("abort", cancel, { once: true });
    return await page.evaluate(
      async ({ id, name, args }) => {
        window.studioJobs ??= new Map();
        const ctrl = new AbortController();
        window.studioJobs.set(id, ctrl);
        try {
          return await window.studioClient(name, args, ctrl.signal);
        } finally {
          window.studioJobs.delete(id);
        }
      },
      { id, name, args },
    );
  } finally {
    jobs.delete(id);
  }
}
const send = (out) =>
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...out }) + "\n");
async function handle(line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: -32700, message: "Parse error" } });
  }
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string")
    return send({
      id: null,
      error: { code: -32600, message: "Invalid Request" },
    });
  const { method, id, params } = msg;
  if (method === "notifications/cancelled")
    jobs.get(params?.requestId)?.abort();
  if (id === undefined) return;
  let result;
  switch (method) {
    case "initialize":
      result = {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "websharp-studio", version: "0.1.0" },
      };
      break;
    case "ping":
      result = {};
      break;
    case "tools/list":
      result = { tools };
      break;
    case "tools/call":
      if (jobs.has(id))
        return send({
          id,
          error: { code: -32600, message: "Duplicate request ID" },
        });
      try {
        result = {
          content: [
            { type: "text", text: JSON.stringify(await call(id, params)) },
          ],
        };
      } catch (e) {
        result = {
          isError: true,
          content: [{ type: "text", text: String(e.message) }],
        };
      }
      break;
    default:
      return send({ id, error: { code: -32601, message: "Method not found" } });
  }
  send({ id, result });
}
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on("line", (line) => void handle(line));
async function shutdown() {
  for (const job of jobs.values()) job.abort();
  await browser?.close();
  process.exit(0);
}
input.on("close", shutdown);
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
