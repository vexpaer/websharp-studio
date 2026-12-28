import assert from "node:assert/strict";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { catalog } from "../src/studioTools.ts";
const folder = resolve("release/WebSharp-Studio");
const browser = await chromium.launch({
  channel: process.env.CHROME_PATH ? undefined : "chromium",
  executablePath: process.env.CHROME_PATH,
});
try {
  for (const online of [false, true]) {
    const ctx = await browser.newContext({ locale: "zh-CN" });
    const errors = [];
    ctx.on("page", (p) => {
      p.on("pageerror", (e) => {
        errors.push(e.message);
        console.error(p.url(), e.message.slice(0, 200));
      });
      p.on("dialog", (d) => d.accept());
    });
    await ctx.route("https://studio.test/**", (r) =>
      r.fulfill({
        path: resolve(folder, new URL(r.request().url()).pathname.slice(1)),
      }),
    );
    const agent = await ctx.newPage();
    await agent.goto(
      online
        ? "https://studio.test/agent.html"
        : pathToFileURL(resolve(folder, "agent.html")).href,
    );
    await agent.waitForFunction(() => window.studioClient !== undefined, null, {
      timeout: 6000,
    });
    const rpc = (name, args = {}) =>
      agent.evaluate(([n, a]) => window.studioClient(n, a), [name, args]);
    const open = (app) => rpc("studio_open", { app });
    const read = (target) => rpc("studio_inspect", { target });
    const act = (target, command, input) =>
      rpc("studio_invoke", { target, command, input });
    let { target: a } = await open("ppt");
    const tab = ctx.pages().at(-1),
      { target: b } = await open("ppt");
    assert.notEqual(a.tab, b.tab);
    const before = await read(b);
    console.log("connected", online, a.app, b.app);
    let r = await act(a, "edit", {
      page: 1,
      ops: [
        { op: "add", kind: "text", text: "AAA" },
        { op: "notes", text: "NEW NOTES" },
      ],
    });
    assert.equal((await read(a)).data.notes, "NEW NOTES");
    assert.deepEqual((await read(b)).data, before.data);
    await assert.rejects(act(a, "undo"), /Stale/);
    r = await act(r.target, "undo");
    assert.notEqual((await read(a)).data.notes, "NEW NOTES");
    await tab.close();
    await assert.rejects(read(a), /tab|isconnected|closed/i);
    for (const app of process.env.CHECK_APPS?.split(",") ??
      catalog.filter((a) => a !== "ppt")) {
      console.log("testing", app);
      const { target, commands } = await open(app);
      assert.equal(target.app, app);
      assert.ok(commands.length > 0);
      const state = await read(target);
      if (app === "word") {
        const edit = await act(target, "append", { text: "Testing 123" });
        assert.ok(
          (await read(edit.target)).data.blocks.some(
            (x) => x.text === "Testing 123",
          ),
        );
        await act(edit.target, "undo");
      }
      if (app === "code") {
        const x = await act(target, "edit", {
          from: 0,
          to: 0,
          text: "// TEST\n",
        });
        assert.ok((await read(x.target)).data.text.startsWith("// TEST"));
        await act(x.target, "undo");
      }
      if (app === "video") {
        const first = state.data.spans[0];
        const x = await act(target, "trim", {
          id: first.c.id,
          start: 0,
          end: 2,
        });
        assert.equal(
          (await read(x.target)).data.duration,
          state.data.duration - 2,
        );
        await act(x.target, "undo");
      }
      if (app === "privacy") {
        await act(target, "topic", { id: "zh-3" });
        assert.ok(ctx.pages().at(-1).url().endsWith("#zh-3"));
      }
      if (app === "index") {
        const filtered = await act(target, "search", { query: "pptx" });
        assert.ok(
          (await read(filtered.target)).data.apps.some((a) => a.id === "ppt"),
        );
      }
      assert.ok(state.data);
      assert.equal(
        await ctx.pages().at(-1).locator("[data-studio=bar]").count(),
        0,
        app + " left idle controls",
      );
      await ctx.pages().at(-1).close();
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  }
} finally {
  await browser.close();
}
