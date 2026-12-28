import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => server.close());
const { decideTool, executeTool } =
  await server.ssrLoadModule("/src/agentTools.ts");
const { runChildAgentLoop } = await server.ssrLoadModule("/src/agentSwarm.ts");
const { pickPath } = await server.ssrLoadModule("/src/workspace.ts");
const cwd = "C:\\Notes";
const call = (name, args = {}) => ({
  id: name,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
const policy = (permission, extra = {}) => ({
  enabled: true,
  cwd,
  permission,
  guardDangerous: true,
  sessionAllowed: new Set(),
  computerUse: false,
  ...extra,
});

test("desktop approval uses only the published tool and normalizes each batch", () => {
  const desktop = (permission, args, actor = "main", name = "computer") =>
    decideTool(
      policy(permission, { computerUse: true }),
      call(name, args),
      actor,
    );
  for (const mode of ["full", "auto", "ask"]) {
    for (const actor of ["child", "reader"])
      assert.equal(desktop(mode, { action: "screenshot" }, actor), "deny");
    for (const name of [
      "computer_mouse",
      "computer_keyboard",
      "computer_screenshot",
      "computer_windows",
      "computer_ui_tree",
      "computer_unknown",
    ])
      assert.equal(desktop(mode, {}, "main", name), "deny");
    assert.equal(desktop(mode, { actions: [null] }), "deny");
    assert.equal(desktop(mode, { action: "drag", endX: 42 }), "deny");
    assert.equal(
      desktop(mode, { actions: [{ type: "scroll", delta: 42 }] }),
      "deny",
    );
    assert.equal(desktop(mode, { action: "unknown" }), "deny");
    assert.equal(
      desktop(mode, { action: "screenshot", actions: [{ type: "click" }] }),
      "deny",
    );
  }
  assert.equal(desktop("ask", { action: "screenshot" }), "allow");
  assert.equal(
    desktop("ask", {
      actions: [{ type: "screenshot" }, { type: "click", x: 1, y: 2 }],
    }),
    "ask",
  );
  const close = { type: "window_action", window_op: "close" };
  assert.equal(desktop("auto", { actions: [close] }), "ask");
  assert.equal(desktop("full", { actions: [close] }), "allow");
});

test("the local tool switch and role restrict every model mode", () => {
  for (const mode of ["ask", "auto", "full"]) {
    const off = policy(mode, {
      enabled: false,
      sessionAllowed: new Set(["read"]),
    });
    for (const actor of ["main", "child", "reader"]) {
      for (const name of [
        "read",
        "list",
        "search",
        "shell",
        "write",
        "computer",
      ])
        assert.equal(decideTool(off, call(name), actor), "deny");
      assert.equal(decideTool(policy(mode), call("unknown"), actor), "deny");
    }
    assert.equal(decideTool(policy(mode), call("write"), "reader"), "deny");
    assert.equal(decideTool(policy(mode), call("shell"), "reader"), "deny");
    assert.equal(
      decideTool(
        policy(mode, { computerUse: true }),
        call("computer"),
        "child",
      ),
      "deny",
    );
  }
  for (const actor of ["main", "child", "reader"]) {
    assert.equal(decideTool(policy("ask"), call("list"), actor), "ask");
    assert.equal(decideTool(policy("auto"), call("search"), actor), "allow");
    assert.equal(
      decideTool(policy("auto"), call("read", { path: "..\\other" }), actor),
      "ask",
    );
    assert.equal(
      decideTool(
        policy("auto", { cwd: "/Data" }),
        call("read", { path: "/data/item" }),
        actor,
      ),
      "ask",
    );
  }
});

test("a read-only subtask rechecks policy before every action", async () => {
  const requests = [];
  const rt = {
    fs: {
      select: async () => ({
        displayPath: cwd,
        ref: { root: "selection:x", path: "" },
      }),
      list: async () => {
        requests.push("list");
        return { items: [] };
      },
    },
  };
  await pickPath(rt, { kind: "directory", access: "read" });
  let round = 0;
  let live = policy("ask");
  const result = await runChildAgentLoop({
    role: "research",
    systemPrompt: "",
    initialMessages: [],
    readOnly: true,
    signal: new AbortController().signal,
    onUpdate() {},
    env: {
      rt,
      cwd,
      platform: "windows",
      policy: () => live,
      complete: async (_, tools) => {
        round++;
        if (round === 5) {
          assert.equal(tools.length, 0);
          return { role: "assistant", content: "done" };
        }
        if (round === 2) live.sessionAllowed.add("list");
        if (round === 3) live.sessionAllowed.clear();
        if (round === 4) live = policy("full", { enabled: false });
        const request = call("list");
        request.id = String(round);
        return { role: "assistant", content: "", tool_calls: [request] };
      },
    },
  });
  assert.deepEqual(requests, ["list"]);
  assert.deepEqual(
    result.steps.map((s) => s.status),
    ["denied", "done", "denied", "denied"],
  );
});

test("search uses only the selected reference, follows pages and supports cancellation", async () => {
  const seen = [];
  const ref = { root: "selection:f", path: "" };
  const entry = (name, kind = "file") => ({ name, kind, size: "12" });
  const rt = {
    initial: { localAccess: "sandbox" },
    fs: {
      select: async () => ({ ref, displayPath: cwd }),
      child: (p, name) => ({
        ...p,
        path: [p.path, name].filter(Boolean).join("/"),
      }),
      stat: async () => entry("notes", "directory"),
      list: async (p, { cursor }) => {
        assert.equal(p.root, ref.root);
        if (p.path === "src") return { items: [entry("note.txt")] };
        if (cursor === "next") return { items: [entry("src", "directory")] };
        return {
          items: [
            entry(".git", "directory"),
            entry("large"),
            entry("demo.txt"),
          ].map((e) => (e.name === "large" ? { ...e, size: "990000" } : e)),
          next: "next",
        };
      },
      read: async (p) => {
        assert.equal(p.root, ref.root);
        seen.push(p.path);
        return new Response("one\nsample").body;
      },
    },
  };
  await pickPath(rt, { kind: "directory", access: "read" });
  const ctl = new AbortController();
  const run = () =>
    executeTool(rt, call("search", { pattern: "sample" }), cwd, ctl.signal);
  const { content } = await run();
  assert.match(content, /src\\note\.txt:2: sample/);
  assert.deepEqual(seen, ["demo.txt", "src/note.txt"]);
  const read = await executeTool(
    rt,
    call("read", { path: "demo.txt" }),
    cwd,
    ctl.signal,
  );
  assert.match(read.content, /sample/);
  ctl.abort();
  await assert.rejects(run(), { name: "AbortError" });
});

test("Agent handles a split login callback, rejects bad state and stops the listener", async () => {
  const { waitForLocalOAuthCallback } = await server.ssrLoadModule(
    "/src/agentGptAuth.ts",
  );
  const signal = new AbortController().signal;
  for (const state of ["local-test", "wrong", undefined]) {
    let stopped = false;
    const proc = {
      async *output() {
        for (const line of [
          '__WEBSHARP_OAUTH__:{"listening":true}\n__WEB',
          "SHARP_OAUTH__:" + JSON.stringify({ code: "fixture", state }) + "\n",
        ]) {
          yield { channel: "stdout", bytes: new TextEncoder().encode(line) };
        }
      },
      async stop() {
        stopped = true;
      },
    };
    const rt = {
      proc: {
        async start(opts) {
          assert.equal(opts.lifetime, "session");
          assert.equal(opts.shell, "powershell");
          return proc;
        },
      },
    };
    const callback = waitForLocalOAuthCallback(
      rt,
      "windows",
      "local-test",
      signal,
    );
    if (state === "local-test")
      assert.deepEqual(await callback, { code: "fixture", state });
    else await assert.rejects(callback, /state/);
    assert.equal(stopped, true);
  }
});

test("a blocked listener leaves the verified manual callback path available", async () => {
  const { waitForLocalOAuthCallback, parseOAuthCallbackInput } =
    await server.ssrLoadModule("/src/agentGptAuth.ts");
  let stopped = false;
  const proc = {
    async *output() {
      yield {
        channel: "stdout",
        bytes: new TextEncoder().encode(
          '__WEBSHARP_OAUTH__:{"listening":false,"error":"listener_unavailable"}\n',
        ),
      };
    },
    async stop() {
      stopped = true;
    },
  };
  await assert.rejects(
    waitForLocalOAuthCallback(
      { proc: { start: async () => proc } },
      "windows",
      "test-state",
      new AbortController().signal,
    ),
    /1455/,
  );
  assert.ok(stopped);
  const url = "http://localhost:1455/auth/callback?code=fixture";
  assert.throws(() => parseOAuthCallbackInput("fixture", "test-state"));
  assert.throws(() => parseOAuthCallbackInput(url, "test-state"), /state/);
  assert.throws(
    () => parseOAuthCallbackInput(url + "&state=wrong", "test-state"),
    /state/,
  );
  assert.deepEqual(
    parseOAuthCallbackInput(url + "&state=test-state", "test-state"),
    {
      code: "fixture",
      state: "test-state",
    },
  );
});

test("Studio tools without host grants stay scoped to the main enabled conversation", () => {
  const p = policy("ask", { enabled: false, cwd: "", studio: true });
  assert.equal(decideTool(p, call("studio_list"), "main"), "allow");
  for (const name of [
    "studio_open",
    "studio_attach",
    "studio_inspect",
    "studio_invoke",
    "studio_save",
  ]) {
    assert.equal(decideTool(p, call(name), "main"), "ask");
    assert.equal(decideTool({ ...p, permission: "full" }, call(name), "main"), "allow");
    assert.equal(
      decideTool({ ...p, studio: false }, call(name), "main"),
      "deny",
    );
    for (const actor of ["child", "reader"])
      assert.equal(
        decideTool({ ...p, permission: "full" }, call(name), actor),
        "deny",
      );
  }
  assert.equal(decideTool(p, call("shell"), "main"), "deny");
});
