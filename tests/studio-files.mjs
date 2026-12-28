import { chromium } from "playwright";
import { resolve } from "node:path";
import { strict as assert } from "node:assert";
import JSZip from "jszip";
const browser = await chromium.launch({
  channel: process.env.CHROME_PATH ? undefined : "chromium",
  executablePath: process.env.CHROME_PATH,
});
const ctx = await browser.newContext({ locale: "en-US" });
const root = resolve("release/WebSharp-Studio");
const errors = [];
ctx.on("page", (p) => {
  p.on("dialog", (d) => d.accept());
  p.on("pageerror", (e) => errors.push(e.message));
});
await ctx.route("https://studio.test/**", (r) =>
  r.fulfill({
    path: resolve(root, new URL(r.request().url()).pathname.slice(1)),
  }),
);
await ctx.addInitScript(() => {
  window.picks = 0;
  window.showSaveFilePicker = async ({ suggestedName }) => {
    window.picks++;
    const dir = await navigator.storage.getDirectory();
    return (window.original = await dir.getFileHandle(suggestedName, {
      create: true,
    }));
  };
  window.showOpenFilePicker = async () => [window.original];
});
try {
  const agent = await ctx.newPage();
  await agent.goto("https://studio.test/agent.html");
  await agent.waitForFunction(() => !!window.studioClient);
  const rpc = (name, args) =>
    agent.evaluate(([n, a]) => window.studioClient(n, a), [name, args]);
  for (const app of [
    "ppt",
    "word",
    "illustrator",
    "video",
    "prompts",
    "code",
  ]) {
    console.log("writeback", app);
    let { target } = await rpc("studio_open", { app });
    const page = ctx.pages().at(-1);
    const read = async (input = {}) => {
      const r = await rpc("studio_inspect", { target, input });
      target = r.target;
      return r.data;
    };
    const act = async (command, input = {}) => {
      const r = await rpc("studio_invoke", { target, command, input });
      target = r.target;
      return r.result;
    };
    const permit = async (task) => {
      const [result] = await Promise.all([
        task,
        page
          .locator("[data-studio=bar] button")
          .filter({ hasText: "Continue" })
          .click({ timeout: 6000 }),
      ]);
      return result;
    };
    const save = async () => {
      const r = await permit(rpc("studio_save", { target }));
      target = r.target;
      assert.equal(r.result.status, "saved");
    };
    const open = async () => {
      const old = target;
      await permit(act("openFile", { native: false }));
      await assert.rejects(
        rpc("studio_inspect", { target: old }),
        /Document changed/,
      );
      await read();
    };
    const bytes = async () =>
      Buffer.from(
        await page.evaluate(
          async () =>
            new Promise(async (resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result.split(",")[1]);
              reader.onerror = reject;
              reader.readAsDataURL(await original.getFile());
            }),
        ),
        "base64",
      );
    const write = (data) =>
      page.evaluate(async (data) => {
        const w = await original.createWritable();
        await w.write(Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0)));
        await w.close();
      }, Buffer.from(data).toString("base64"));
    await save();
    if (app === "ppt" || app === "word") {
      const zip = await JSZip.loadAsync(await bytes());
      zip.file("customXml/untouched.xml", "<untouched/>");
      if (app === "ppt") {
        const path = "ppt/presentation.xml",
          text = await zip.file(path).async("string"),
          ids = text.match(/<p:sldId [^>]*\/>/g);
        assert.ok(ids.length >= 3);
        zip.file(
          path,
          text.replace(
            ids.join(""),
            [ids[2], ids[0], ids[1], ...ids.slice(3)].join(""),
          ),
        );
      }
      await write(await zip.generateAsync({ type: "uint8array" }));
    }
    if (app !== "code") await open();
    const previous = await bytes();
    if (app === "ppt") {
      const slide = await read({ page: 1 }),
        ids = slide.items.filter((x) => x.kind === "image").map((x) => x.id);
      assert.equal(ids.length, 3);
      await act("edit", {
        page: 1,
        ops: [
          { op: "align", ids, mode: "spaceX" },
          { op: "add", kind: "text", text: "Caption A" },
        ],
      });
      assert.deepEqual(await bytes(), previous);
      const stale = target;
      await page.locator(".notes").fill("Manually added notes");
      await assert.rejects(
        act("edit", { ops: [{ op: "notes", text: "STALE" }] }),
        /Stale/,
      );
      assert.equal((await read()).notes, "Manually added notes");
      assert.notEqual(stale.revision, target.revision);
      await save();
      const zip = await JSZip.loadAsync(await bytes());
      assert.equal(
        await zip.file("customXml/untouched.xml")?.async("string"),
        "<untouched/>",
      );
      assert.match(
        await zip.file("ppt/slides/slide3.xml").async("string"),
        /Caption A/,
      );
      await open();
      const reopened = await read();
      assert.equal(reopened.notes, "Manually added notes");
      assert.ok(reopened.items.some((v) => v.value === "Caption A"));
      await act("edit", { page: 1, ops: [{ op: "notes", text: "Again" }] });
    } else if (app === "word") {
      const b = (await read()).blocks[0];
      await act("paragraph", { pos: b.pos, text: "Word roundtrip" });
      await save();
      const zip = await JSZip.loadAsync(await bytes());
      assert.equal(
        await zip.file("customXml/untouched.xml")?.async("string"),
        "<untouched/>",
      );
      assert.match(
        await zip.file("word/document.xml").async("string"),
        /Word roundtrip/,
      );
      await act("replace", { find: "Word roundtrip", text: "Word again" });
    } else if (app === "video") {
      await act("split", { time: 1 });
      await save();
      await open();
      assert.equal((await read()).spans.length, 4);
      await act("caption", { text: "test", start: 0.2, end: 1 });
    } else if (app === "prompts") {
      await act("snapshot", { note: "test snapshot" });
      await save();
      await open();
      assert.ok(
        (await read()).versions.some((x) => x.note === "test snapshot"),
      );
      await act("snapshot", { note: "test2" });
    } else if (app === "illustrator") {
      const shape = (await read()).shapes.find((x) => !x.locked);
      await act("patch", {
        id: shape.id,
        fill: "#123456",
        d: "M 1 0 C 6 60 70 43 80 8 Z",
      });
      await save();
      await open();
      assert.ok(
        (await read()).shapes.some(
          (x) => x.fill === "#123456" && x.nodes.length,
        ),
      );
      await act("patch", { id: shape.id, dx: 5 });
    } else {
      await act("edit", { from: 0, to: 0, text: "// First" });
      await save();
      await act("edit", { from: 0, to: 0, text: "// Second\n" });
    }
    await save();
    assert.equal(await page.evaluate(() => picks), 1);
    assert.notDeepEqual(await bytes(), previous);
    if (app === "illustrator") {
      await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        window.original = await root.getFileHandle("Logo.svg", {
          create: true,
        });
        const stream = await original.createWritable();
        await stream.write(
          '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><metadata>Keep me</metadata><defs><linearGradient id="g"><stop stop-color="#123456"/><stop stop-color="#ffffff"/></linearGradient></defs><path transform="rotate(20 40 40)" opacity=".75" fill="url(#g)" d="M0 0C6 70 90 90 100 0 Z"/><rect x="1" y="1" width="15" height="15" fill="#00aa22"/></svg>',
        );
        await stream.close();
      });
      for (const fill of ["#ff3333", "#005599"]) {
        await open();
        const { shapes, artboard } = await read();
        assert.equal(artboard.transparent, true);
        assert.equal(shapes[0].kind, "path");
        assert.equal(shapes[0].rotation, 20);
        assert.equal(shapes[0].fillType, "linear");
        assert.equal(shapes[0].opacity, 0.75);
        await act("patch", { id: shapes[1].id, fill });
        await save();
        const xml = (await bytes()).toString();
        assert.ok(
          xml.includes(fill) &&
            xml.includes("Keep me") &&
            xml.includes("url(#g)"),
        );
      }
      await open();
      const { shapes } = await read();
      await act("select", { ids: shapes.map((s) => s.id) });
      await act("boolean", { mode: "unite" });
      assert.equal((await read()).shapes.length, 1);
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS user edits, original package parts, reordered slides, repeat writes and target invalidation",
  );
} finally {
  await browser.close();
}
