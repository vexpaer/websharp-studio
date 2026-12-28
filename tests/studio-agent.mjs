import { chromium } from "playwright";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: process.env.CHROME_PATH ? undefined : "chromium",
  executablePath: process.env.CHROME_PATH,
});
const path = (app) =>
  pathToFileURL(resolve("release/WebSharp-Studio/" + app + ".html")).href;
try {
  const ctx = await browser.newContext({ locale: "zh-CN" });
  ctx.setDefaultTimeout(8500);
  ctx.on("dialog", (d) => d.accept());
  const agent = await ctx.newPage();
  await agent.goto(path("agent"));
  const field = agent.locator(".composer textarea");
  const send = async (text) => {
    await field.fill(text);
    await field.press("Enter");
  };
  const button = (name) =>
    agent.getByRole("button", { name, exact: true }).first().click();
  let n = 0;
  await agent.route("http://127.0.0.1:34567/**", async (r) => {
    if (r.request().url().endsWith("/v1/models"))
      return r.fulfill({
        json: { data: [{ id: "fixture", context_window: 32000 }] },
      });
    const req = r.request().postDataJSON();
    assert.ok(req.tools.some((t) => t.function.name === "studio_open"));
    assert.ok(!req.tools.some((t) => t.function.name === "shell"));
    const prev = req.messages.at(-1);
    const data = prev.role === "tool" ? JSON.parse(prev.content) : null;
    const tool = (name, args) => ({
      role: "assistant",
      content: "",
      tool_calls: [
        {
          type: "function",
          id: "studio-call-" + n,
          function: { name, arguments: JSON.stringify(args) },
        },
      ],
    });
    let message;
    switch (++n) {
      case 1:
        message = tool("studio_open", { app: "ppt" });
        break;
      case 2:
        assert.ok(data.commands.some((x) => x.name === "edit"));
        message = tool("studio_inspect", {
          target: data.target,
          input: { page: 3 },
        });
        break;
      case 3: {
        const ids = data.data.items
          .filter((x) => x.kind === "image")
          .map((x) => x.id);
        assert.equal(ids.length, 3);
        message = tool("studio_invoke", {
          target: data.target,
          command: "edit",
          input: {
            page: 3,
            ops: [
              { op: "align", mode: "spaceX", ids },
              { op: "notes", text: "Agent live test" },
            ],
          },
        });
        break;
      }
      default:
        assert.ok(data.result.page === 3);
        message = { role: "assistant", content: "studio-agent-done" };
    }
    return r.fulfill({ json: { choices: [{ message }] } });
  });
  await button("模型设置");
  await agent.locator("dialog input").first().fill("http://127.0.0.1:34567");
  await button("获取上游模型");
  await agent.locator("dialog select").first().waitFor();
  await button("完成");
  await send("打开一个演示，把第三页三张图横向等距排列并加备注，不保存");
  for (const name of ["studio_open", "studio_inspect", "studio_invoke"]) {
    await agent.locator(".approvalBadge", { hasText: name }).waitFor();
    await button("允许本次");
  }
  await agent.getByText("studio-agent-done", { exact: true }).waitFor();
  const ppt = ctx.pages().at(-1);
  assert.equal(await ppt.locator(".notes").inputValue(), "Agent live test");
  assert.equal(await ppt.locator(".board .selectedObj").count(), 3);
  await ppt.locator("[data-studio=bar] button").last().click();
  await agent.waitForFunction(
    async () => !(await window.studioClient("studio_list")).tabs.length,
  );
  await ppt.evaluate(() => window.dispatchEvent(new Event("studio-pair")));
  const command = await ppt.locator("[data-studio=bar] span").innerText();
  await send(command.slice(command.indexOf("/studio")));
  await agent.waitForFunction(
    async () => (await window.studioClient("studio_list")).tabs.length === 1,
  );
  await ppt.getByText("暂停", { exact: true }).click();
  assert.match(
    await agent.evaluate(async () => {
      const client = window.studioClient,
        { tabs } = await client("studio_list");
      try {
        await client("studio_inspect", { target: tabs[0] });
        return "unexpected";
      } catch (e) {
        return e.message;
      }
    }),
    /paused/,
  );
  console.log(
    "PASS model fixture → approvals → new tab → page 3 edit → take over → attach → pause",
  );
} finally {
  await browser.close();
}
