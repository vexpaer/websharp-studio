import { chromium } from "playwright";
import { setTimeout as delay } from "node:timers/promises";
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
  const dialogs = [];
  ctx.on("dialog", (d) => {
    dialogs.push(d.message());
    return d.accept();
  });
  const agent = await ctx.newPage();
  await agent.goto(path("agent"));
  const field = agent.locator(".composer textarea");
  const send = async (text) => {
    await field.fill(text);
    await field.press("Enter");
  };
  const button = (name) =>
    agent.getByRole("button", { name, exact: true }).first().click();
  const controls = (page) => page.locator("[data-agent-controls]");
  const idle = async (page) => {
    await controls(page).waitFor({ state: "detached" });
    assert.equal(await page.locator("[data-studio=bar]").count(), 0);
  };
  const tabs = () =>
    agent.evaluate(async () => (await window.studioClient("studio_list")).tabs);
  const waitForTabs = async (n) => {
    for (let i = 0; i < 200; i++) {
      if ((await tabs()).length === n) return;
      await delay(40);
    }
    assert.equal((await tabs()).length, n);
  };
  const menu = (page) =>
    page.locator("header.top .menu > button").first().click();
  const mode = async (name) => {
    await send("/mode " + name);
    await agent.locator(".permBtn.perm-" + name).waitFor();
  };
  let n = 0,
    pptTarget,
    codeTarget;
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
      case 4:
        assert.equal(data.result.page, 3);
        pptTarget = data.target;
        message = { role: "assistant", content: "studio-agent-done" };
        break;
      case 5:
        message = tool("studio_open", { app: "code" });
        break;
      case 6:
        message = tool("studio_invoke", {
          target: data.target,
          command: "edit",
          input: { from: 0, to: 0, text: "// Full Access" },
        });
        break;
      case 7:
        codeTarget = data.target;
        message = tool("studio_inspect", { target: pptTarget });
        break;
      case 8:
        assert.equal(data.target.tab, pptTarget.tab);
        message = { role: "assistant", content: "two-tabs-done" };
        break;
      case 9:
        message = tool("studio_inspect", { target: codeTarget });
        break;
      case 10:
        assert.ok(data.data.text.startsWith("// Full Access"));
        return r.fulfill({
          status: 400,
          json: { error: { message: "fixture failure" } },
        });
      case 11:
        message = tool("studio_inspect", { target: pptTarget });
        break;
      case 12:
        message = tool("studio_invoke", {
          target: data.target,
          command: "undo",
        });
        break;
      default:
        throw Error("unexpected model request " + n);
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
    if (name === "studio_invoke") await controls(ctx.pages().at(-1)).waitFor();
    await button("允许本次");
  }
  await agent.getByText("studio-agent-done", { exact: true }).waitFor();
  const ppt = ctx.pages().at(-1);
  assert.equal(await ppt.locator(".notes").inputValue(), "Agent live test");
  assert.equal(await ppt.locator(".board .selectedObj").count(), 3);
  await idle(ppt);
  assert.equal(dialogs.length, 1);
  assert.match(dialogs[0], /本地 Agent/);
  await mode("full");
  await send("打开代码页编辑，回到之前的演示页检查");
  await agent.getByText("two-tabs-done", { exact: true }).waitFor();
  const code = ctx.pages().at(-1);
  assert.equal((await tabs()).length, 2);
  assert.equal(
    dialogs.length,
    1,
    "Full Access should not ask to launch a fresh tab",
  );
  await idle(ppt);
  await idle(code);
  await send("查看刚才的代码");
  await agent.locator(".send.stop").waitFor({ state: "detached" });
  await agent
    .getByText(/模型返回 HTTP 400/)
    .first()
    .waitFor();
  await idle(code);
  const save = agent.evaluate(async (target) => {
    try {
      await window.studioClient("studio_save", { target });
      return "unexpected";
    } catch (e) {
      return e.message;
    }
  }, codeTarget);
  await code.getByRole("button", { name: "继续", exact: true }).waitFor();
  await controls(code).getByText("接手").click();
  assert.match(await save, /Disconnected/);
  await idle(code);
  await waitForTabs(1);
  await menu(ppt);
  await ppt.getByRole("button", { name: "断开 Agent" }).click();
  await waitForTabs(0);
  await menu(ppt);
  await ppt.getByRole("button", { name: "连接到 Agent" }).click();
  const command = await ppt.locator("[data-studio=bar] span").innerText();
  await send(command.slice(command.indexOf("/studio")));
  await waitForTabs(1);
  await idle(ppt);
  assert.equal(
    dialogs.length,
    2,
    "pairing an existing tab still needs consent",
  );
  assert.match(dialogs[1], /当前页面/);
  await mode("ask");
  await send("再检查一下演示");
  await agent
    .locator(".approvalBadge", { hasText: "studio_inspect" })
    .waitFor();
  await button("允许本次");
  await agent.locator(".approvalBadge", { hasText: "studio_invoke" }).waitFor();
  await controls(ppt).waitFor();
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
  await agent.locator(".send.stop").click();
  await idle(ppt);
  await menu(ppt);
  await ppt.getByRole("button", { name: "恢复 Agent" }).click();
  await agent.evaluate(async () => {
    const client = window.studioClient;
    const { tabs } = await client("studio_list");
    await client("studio_inspect", { target: tabs[0] });
  });
  await idle(ppt);
  await mode("full");
  await send("/studio word");
  await waitForTabs(2);
  assert.equal(dialogs.length, 2);
  await mode("ask");
  await send("/studio code");
  await waitForTabs(3);
  assert.equal(dialogs.length, 3);
  await agent.reload();
  await ppt
    .locator('header [aria-label="Agent 已连接"]')
    .waitFor({ state: "detached" });
  await menu(ppt);
  await ppt.getByRole("button", { name: "连接到 Agent" }).waitFor();
  for (const online of [false, true]) {
    if (online) {
      await ctx.route("https://studio.test/**", (route) =>
        route.fulfill({
          path: resolve(
            "release/WebSharp-Studio",
            new URL(route.request().url()).pathname.slice(1),
          ),
        }),
      );
      await agent.goto("https://studio.test/agent.html");
    }
    const before = dialogs.length;
    await mode("full");
    await agent.evaluate(() => {
      window.open = () => null;
    });
    await send("/studio code");
    const frame = agent.frameLocator(".studioFrame");
    await frame.locator(".cm-content").waitFor();
    await waitForTabs(1);
    const [target] = await tabs();
    assert.equal(dialogs.length, before);
    assert.equal(await agent.locator("[data-studio=bar]").count(), 0);
    await agent.evaluate(
      (target) =>
        window.studioClient("studio_invoke", {
          command: "edit",
          target,
          input: { from: 0, to: 0, text: "// Inline edit\n" },
        }),
      target,
    );
    const strip = agent.locator(".studioTabs");
    await strip.getByText("Web# Agent").click();
    await field.waitFor();
    await strip.getByText("代码", { exact: true }).click();
    await frame.getByText("// Inline edit", { exact: true }).first().waitFor();
    await idle(frame);
    assert.equal(
      await agent.evaluate(() =>
        Object.keys(sessionStorage).some((k) =>
          k.includes("studio.v1.launch."),
        ),
      ),
      false,
    );
    await strip.getByRole("button", { name: "关闭 代码" }).click();
    await waitForTabs(0);
    await field.waitFor();
  }
  console.log(
    "PASS Studio controls: completion, multi-tab reuse, errors, pause, stop, resume, disconnect, attach, Full Access, reload and blocked popups",
  );
} finally {
  await browser.close();
}
