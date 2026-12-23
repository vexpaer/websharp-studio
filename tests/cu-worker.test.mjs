import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";

test("Built agent.html embeds pure Win32/GDI+ Computer Use, capture-excluded overlay, BYO OAuth & zero third-party brand names", () => {
  if (!existsSync("release/WebSharp-Studio/agent.html")) return;
  const agentHtml = readFileSync("release/WebSharp-Studio/agent.html", "utf8");
  assert.ok(
    agentHtml.includes("WebSharpCU") &&
      agentHtml.includes("GdipSaveImageToStream") &&
      agentHtml.includes("SetProcessDpiAwarenessContext"),
    "agent.html must embed pure Win32/GDI+ WebSharpCU worker",
  );
  assert.ok(
    !agentHtml.includes("-ReferencedAssemblies"),
    "agent.html must not pass -ReferencedAssemblies to Add-Type",
  );
  assert.ok(
    agentHtml.includes("__WEBSHARP_CU_BOOT__:"),
    "agent.html must bootstrap Computer Use worker over stdin",
  );
  assert.ok(
    agentHtml.includes("auto_screenshot") &&
      agentHtml.includes("WDA_EXCLUDEFROMCAPTURE") &&
      agentHtml.includes("user_abort") &&
      agentHtml.includes("WaitForSettle"),
    "agent.html must include unified computer tool, capture-excluded overlay, Esc abort, and adaptive settle",
  );
  assert.ok(
    !agentHtml.includes("Codex Computer Use") &&
      !agentHtml.includes("Codex 风格") &&
      !agentHtml.includes("深色 (Codex)") &&
      !agentHtml.includes("AGY 蜂群") &&
      !agentHtml.includes("AGY Swarm") &&
      !agentHtml.includes("Antigravity-style"),
    "agent.html must not expose third-party product brand names in UI or prompts",
  );
  assert.ok(
    agentHtml.includes("websharp.agent.gptOAuthConfig.v1") &&
      !/client_id["']?\s*[:=]\s*["']app_[A-Za-z0-9]{10,}/.test(agentHtml),
    "agent.html must use user-configured OAuth Client ID",
  );
});

test("Computer Use resident worker: pure Win32/GDI+ (zero CS1069), overlay lifecycle, timing & live stdin roundtrip", async () => {
  const cuSrc = readFileSync("src/agentComputerUse.ts", "utf8");
  const psScriptMatch = cuSrc.match(
    /export const WINDOWS_RESIDENT_PS_SCRIPT = String\.raw`([\s\S]*?)`;/,
  );
  const pyScriptMatch = cuSrc.match(
    /export const UNIX_RESIDENT_PY_SCRIPT = String\.raw`([\s\S]*?)`;/,
  );
  assert.ok(psScriptMatch, "WINDOWS_RESIDENT_PS_SCRIPT must be present");
  assert.ok(pyScriptMatch, "UNIX_RESIDENT_PY_SCRIPT must be present");
  const psScript = psScriptMatch[1];
  const pyScript = pyScriptMatch[1];

  assert.ok(
    !psScript.includes("-ReferencedAssemblies"),
    "Windows C# worker must not pass -ReferencedAssemblies to Add-Type",
  );
  assert.ok(
    !psScript.includes("using System.Drawing") &&
      !psScript.includes("using System.Windows.Forms") &&
      !psScript.includes("Dictionary<"),
    "Windows C# worker must use pure Win32/GDI+ P/Invoke with zero System.Drawing/WinForms/Dictionary dependencies",
  );
  assert.ok(
    psScript.includes("WDA_EXCLUDEFROMCAPTURE") &&
      psScript.includes("SetOverlayActionTag") &&
      psScript.includes("WaitForSettle"),
    "Windows C# worker must include capture-excluded overlay, race-safe action tag, and WaitForSettle",
  );

  const runSession = (bin, args, scriptText, requests) =>
    new Promise((resolve, reject) => {
      const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"] });
      let out = "";
      let err = "";
      const msgs = [];
      let sentReqs = false;
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {}
        reject(
          Error(
            `${bin} CU worker timed out. msgs=${JSON.stringify(msgs)} stderr=${err.slice(-600)}`,
          ),
        );
      }, 25000);

      child.stderr.on("data", (d) => {
        err += d.toString();
      });
      child.stdout.on("data", (d) => {
        out += d.toString();
        let nl;
        while ((nl = out.indexOf("\n")) !== -1) {
          const line = out.slice(0, nl).trim();
          out = out.slice(nl + 1);
          if (!line.startsWith("__WEBSHARP_CU__:")) continue;
          const rawJson = line.slice("__WEBSHARP_CU__:".length);
          let msg;
          try {
            msg = JSON.parse(rawJson);
          } catch (parseErr) {
            clearTimeout(timer);
            try {
              child.kill();
            } catch {}
            reject(
              Error(
                `${bin} CU wire JSON parse failed (${parseErr.message}): ${rawJson.slice(0, 500)} | stderr=${err.slice(-500)}`,
              ),
            );
            return;
          }
          msgs.push(msg);
          if (msg.fatal) {
            clearTimeout(timer);
            try {
              child.kill();
            } catch {}
            reject(Error(`${bin} CU fatal init error: ${msg.error}`));
            return;
          }
          if (msg.ready && !sentReqs) {
            sentReqs = true;
            for (const req of requests) {
              child.stdin.write(JSON.stringify(req) + "\n");
            }
            child.stdin.end();
          }
        }
      });
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("close", () => {
        clearTimeout(timer);
        resolve({ msgs, err });
      });

      const bootLine =
        "__WEBSHARP_CU_BOOT__:" +
        Buffer.from(scriptText, "utf8").toString("base64") +
        "\n";
      child.stdin.write(bootLine);
    });

  if (process.platform === "win32") {
    const winBoot =
      "$ErrorActionPreference='Stop';if($PSStyle){$PSStyle.OutputRendering='PlainText'};[Console]::InputEncoding=[System.Text.UTF8Encoding]::new($false);[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false);$b=[Console]::In.ReadLine();if($b -and $b.StartsWith('__WEBSHARP_CU_BOOT__:')){iex([System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b.Substring(21))))}";
    assert.ok(winBoot.length < 450, "Windows bootstrap command must stay tiny");

    const shells = [];
    for (const candidate of ["pwsh", "powershell.exe"]) {
      const probe = spawnSync(candidate, ["-NoProfile", "-Command", "1"], {
        stdio: "ignore",
      });
      if (probe.status === 0) shells.push(candidate);
    }
    assert.ok(shells.length > 0, "Expected at least one PowerShell host on Windows");

    for (const sh of shells) {
      const { msgs } = await runSession(
        sh,
        ["-NoProfile", "-NonInteractive", "-Command", winBoot],
        psScript,
        [
          { id: "p1", op: "ping" },
          {
            id: "ov1",
            op: "overlay_show",
            main_text: "Web# Agent 正在使用电脑",
            esc_hint: "按 Esc 取消",
            action_tag: "测试中",
          },
          { id: "ov2", op: "overlay_status", action_tag: "批量动作" },
          {
            id: "b1",
            op: "batch",
            actions: [{ type: "list_windows" }, { type: "clipboard_read" }],
            auto_screenshot: false,
            action_tag: "枚举窗口",
          },
          { id: "s1", op: "screenshot", max_width: 640, quality: 70 },
          { id: "ov3", op: "overlay_hide" },
        ],
      );
      assert.ok(
        msgs.some((m) => m.ready === true),
        `${sh}: WebSharpCU must compile via Add-Type and emit ready`,
      );
      assert.equal(msgs.find((m) => m.id === "p1")?.ok, true, `${sh}: ping must succeed`);
      assert.equal(msgs.find((m) => m.id === "ov1")?.overlay, true, `${sh}: overlay_show must succeed`);
      assert.equal(msgs.find((m) => m.id === "ov2")?.overlay, true, `${sh}: overlay_status must succeed`);
      const batchMsg = msgs.find((m) => m.id === "b1");
      assert.equal(batchMsg?.ok, true, `${sh}: batch must succeed`);
      assert.ok(Array.isArray(batchMsg?.results) && batchMsg.results.length === 2);
      assert.equal(typeof batchMsg?.timing?.totalMs, "number", `${sh}: batch must include timing telemetry`);
      assert.equal(msgs.find((m) => m.id === "ov3")?.overlay, false, `${sh}: overlay_hide must succeed`);
      const shotMsg = msgs.find((m) => m.id === "s1");
      assert.ok(shotMsg, `${sh}: screenshot must return a response`);
      if (shotMsg.ok) {
        assert.ok(typeof shotMsg.dataBase64 === "string" && shotMsg.dataBase64.length > 100);
      } else {
        assert.match(String(shotMsg.error || ""), /BitBlt|GetDC/i);
      }
    }
  } else {
    const unixBoot =
      "python3 -u -c \"import base64,sys;b=sys.stdin.readline().strip();exec(base64.b64decode(b[21:]).decode('utf-8')) if b.startswith('__WEBSHARP_CU_BOOT__:') else None\"";
    const { msgs } = await runSession(
      "bash",
      ["-c", unixBoot],
      pyScript,
      [
        { id: "p1", op: "ping" },
        { id: "ov1", op: "overlay_show", action_tag: "test" },
        {
          id: "b1",
          op: "batch",
          actions: [{ type: "wait", ms: 25 }],
          auto_screenshot: false,
        },
        { id: "ov2", op: "overlay_hide" },
      ],
    );
    assert.ok(msgs.some((m) => m.ready === true), "Unix Python CU worker must emit ready");
    assert.equal(msgs.find((m) => m.id === "p1")?.ok, true);
    assert.equal(msgs.find((m) => m.id === "ov1")?.overlay, true);
    const b1 = msgs.find((m) => m.id === "b1");
    assert.equal(b1?.ok, true);
    assert.equal(b1?.results?.[0]?.action, "wait");
    assert.equal(typeof b1?.timing?.totalMs, "number");
    assert.equal(msgs.find((m) => m.id === "ov2")?.overlay, false);
  }
});
