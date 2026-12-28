import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
const server = spawn(process.execPath, ["tools/studio-mcp.mjs"], {
  stdio: ["pipe", "pipe", "inherit"],
  env: { ...process.env, STUDIO_HEADLESS: "1" },
});
const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
let id = 0;
async function rpc(method, params) {
  server.stdin.write(
    JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) + "\n",
  );
  const { value } = await lines.next();
  const msg = JSON.parse(value);
  assert.equal(msg.id, id);
  assert.ok(!msg.error, JSON.stringify(msg.error));
  if (method !== "tools/call") return msg.result;
  assert.ok(!msg.result.isError, msg.result.content[0].text);
  return JSON.parse(msg.result.content[0].text);
}
const call = (name, args) => rpc("tools/call", { name, arguments: args });
const timeout = setTimeout(() => server.kill(), 40000);
try {
  await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1" },
  });
  server.stdin.write(
    '{"jsonrpc":"2.0","method":"notifications/initialized"}\n',
  );
  assert.equal((await rpc("tools/list")).tools.length, 6);
  const { target } = await call("studio_open", { app: "ppt" });
  const edited = await call("studio_invoke", {
    target,
    command: "edit",
    input: { page: 1, ops: [{ op: "notes", text: "Local stdio" }] },
  });
  const state = await call("studio_inspect", { target: edited.target });
  assert.equal(state.data.notes, "Local stdio");
  console.log(
    "PASS MCP stdio initialization, tool discovery, open, edit and inspect",
  );
} finally {
  server.stdin.end();
  clearTimeout(timeout);
}
