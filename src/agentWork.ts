import { tool, deliver } from "./actions";
import { client } from "./studioBridge";
import { L } from "./i18n";
import type { Msg } from "./agentTypes";
type Target = { tab: string; document: string; revision: number; app: string };
type Step = {
  step: number;
  turn: number;
  target?: Target;
  command: string;
  ok: boolean;
  change?: { id: string; paths: string[] };
  status?: string;
};
type Flow = { name: string; task: string; steps: string[]; output: string };
const key = "studio.workflows.v1";
const load = (): Flow[] => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    return [];
  }
};
function steps(messages: Msg[]) {
  let turn = 0;
  const log: Step[] = [],
    commands = new Map<string, string>();
  for (const m of messages) {
    if (m.role === "user") turn++;
    for (const call of m.tool_calls ?? []) {
      try {
        commands.set(
          call.id,
          call.function.name === "studio_invoke"
            ? String(JSON.parse(call.function.arguments).command)
            : call.function.name,
        );
      } catch {}
    }
    if (
      m.role !== "tool" ||
      m.meta?.kind !== "tool" ||
      !m.meta.toolName.startsWith("studio_")
    )
      continue;
    let data;
    try {
      data = JSON.parse(m.content);
    } catch {}
    log.push({
      step: log.length + 1,
      turn,
      target: data?.target,
      command: commands.get(m.tool_call_id ?? "") ?? m.meta.toolName,
      change: data?.change,
      ok: m.meta.ok,
      status: data?.result?.status,
    });
  }
  return { log, turn };
}
export function agentWork(messages: Msg[], stage: (s: string) => void) {
  const { log, turn } = steps(messages);
  const last =
    messages
      .filter((m) => m.role === "user")
      .at(-1)
      ?.content.split("\n\n--- ")[0] ?? "";
  const sample = messages
    .slice(messages.map((m) => m.role).lastIndexOf("user") + 1)
    .filter((m) => m.role === "assistant" && m.content)
    .at(-1);
  const describe = (step: Step) => ({
    step: step.step,
    turn: step.turn,
    app: step.target?.app,
    document: step.target?.document.slice(0, 8),
    revision: step.target?.revision,
    command: step.command,
    result: step.status ?? (step.ok ? "ok" : "failed"),
    locations: step.change?.paths,
  });
  const tabs = async (s: AbortSignal) =>
    ((await client("studio_list", {}, s)) as { tabs: Target[] }).tabs;
  async function live(target: Target | undefined, s: AbortSignal) {
    if (!target) throw Error("Unknown step");
    const current = (await client("studio_inspect", { target }, s)) as {
      target: Target;
    };
    return current.target;
  }
  return {
    changes: tool(
      L("跨页变更", "Review changes"),
      L(
        "查看每轮记录。输入步骤编号可在目标页定位变更。",
        "Review turns. Enter a step number to focus the affected page.",
      ),
      { step: ["Step · 0 = list", 0], index: ["Location", 1] },
      async (a, s) => {
        if (!a.step) return log.map(describe);
        const row = log[a.step - 1];
        if (!row?.change) throw Error("No change");
        return client(
          "studio_invoke",
          {
            target: await live(row.target, s),
            command: "locateChange",
            input: { id: row.change.id, index: a.index },
          },
          s,
        );
      },
    ),
    rollback: tool(
      L("撤销检查点", "Undo checkpoints"),
      L(
        "按逆序恢复当前连接的草稿，磁盘文件不变。留空步骤编号则处理指定轮次。",
        "Undo connected drafts in reverse order. Leave step at 0 for a whole turn. Disk files stay intact.",
      ),
      {
        turn: ["Turn", turn],
        step: ["Step", 0],
        apply: ["确认撤销 / Apply", false],
      },
      async (a, s) => {
        const rows = log
          .filter(
            (x) => x.change && (a.step ? x.step === a.step : x.turn === a.turn),
          )
          .reverse();
        if (!a.apply) return rows.map(describe);
        const results = [];
        for (const r of rows) {
          s.throwIfAborted();
          try {
            const target = await live(r.target, s);
            const res = (await client(
              "studio_invoke",
              { target, command: "restoreChange", input: { id: r.change!.id } },
              s,
            )) as { result: unknown };
            results.push({ step: r.step, result: res.result });
          } catch (e) {
            results.push({ step: r.step, conflict: String(e) });
          }
        }
        return results;
      },
    ),
    resume: tool(
      L("续做任务", "Resume"),
      L(
        "重新检查页面版本。只生成草稿，不重放命令或覆盖授权。",
        "Check document revisions and compose a draft without replaying any actions.",
      ),
      { compose: ["生成草稿 / Compose", false] },
      async (a, s) => {
        const rows = log.filter((v) => v.turn === turn),
          checks = [];
        for (const t of new Map(
          rows.filter((r) => r.target).map((x) => [x.target!.tab, x.target!]),
        ).values()) {
          try {
            const target = await live(t, s);
            checks.push({
              app: t.app,
              expected: t.revision,
              current: target.revision,
            });
          } catch {
            checks.push({
              app: t.app,
              action: "Reconnect and verify document",
            });
          }
        }
        const progress = { checks, steps: rows.map(describe) };
        if (a.compose)
          stage(
            L(
              "续做以下任务。先复核文档和版本，跳过已执行步骤。任何写盘前再次核对。\n",
              "Resume after checking the document and revision. Skip completed steps. Verify before writing.\n",
            ) +
              last +
              "\n" +
              JSON.stringify(progress),
          );
        return progress;
      },
    ),
    snapshot: tool(
      L("视觉复核", "Visual review"),
      L(
        "先列出页面，再按编号请求当前画面。目标页需确认。",
        "List tabs first, then enter a number. Confirm in that tab to capture its preview.",
      ),
      { index: ["Tab · 0 = list", 0] },
      async (a, s) => {
        const pages = await tabs(s);
        if (!a.index)
          return pages.map((t, i) => ({
            index: i + 1,
            app: t.app,
            document: t.document.slice(0, 8),
          }));
        const target = await live(pages[a.index - 1], s);
        const res = (await client(
          "studio_invoke",
          { target, command: "snapshot" },
          s,
        )) as { result: { previewDataUrl: string } };
        return res.result.previewDataUrl;
      },
    ),
    workflow: tool(
      L("工作流", "Workflows"),
      L(
        "使用 {{name}} 作为变量。仅保存审阅过的任务文字、操作名和输出规则。",
        "Use {{name}} variables. Save only reviewed instructions, command names and output rules.",
      ),
      {
        op: ["Action", "list", ["list", "save", "compose", "remove"]],
        name: ["Name", ""],
        task: ["任务模板 / Task", last, "multi"],
        output: ["Output", ""],
        values: ["Inputs · JSON", "{}", "multi"],
      },
      (a) => {
        const flows = load(),
          rest = flows.filter((x) => x.name !== a.name);
        if (a.op === "list") return flows;
        if (!a.name.trim()) throw Error("Missing name");
        if (a.op === "compose") {
          const f = flows.find((x) => x.name === a.name);
          if (!f) throw Error("Unknown workflow");
          const values = JSON.parse(a.values);
          const draft = [
            f.task,
            "Checkpoints: " + f.steps.join(" → "),
            "Output: " + f.output,
          ]
            .join("\n")
            .replace(/\{\{([\w.-]+)\}\}/g, (_, k) => {
              if (!Object.hasOwn(values, k)) throw Error("Missing " + k);
              return String(values[k]);
            });
          stage("Workflow · " + f.name + "\n" + draft);
          return draft;
        }
        if (a.op === "save")
          rest.push({
            name: a.name,
            task: a.task,
            output: a.output,
            steps: log
              .filter((x) => x.turn === turn && x.ok)
              .map((x) => (x.target?.app ?? "studio") + "." + x.command),
          });
        localStorage.setItem(key, JSON.stringify(rest));
        return rest.map((x) => x.name);
      },
    ),
    example: tool(
      L("回填样例", "Export example"),
      L(
        "删除私人信息后导出，在提示词本中导入。",
        "Remove sensitive text before importing the example into Prompts.",
      ),
      {
        input: ["Input", last, "multi"],
        output: ["Output", sample?.content ?? "", "multi"],
        score: ["Score", 0],
        reason: ["Note", ""],
      },
      (a) =>
        deliver(
          new Blob([JSON.stringify(a)], { type: "application/json" }),
          "agent-example.json",
        ),
    ),
  };
}
