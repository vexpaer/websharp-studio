import Papa from "papaparse";
import { tool, pick, jsonText, deliver } from "./actions";
import { request } from "./model";
import { L } from "./i18n";
type Rule = { kind: string; min: number; max: number; options: string };
type Piece = { key: string; body: string; version: number; follow?: boolean };
type Run = {
  case: string;
  version: string;
  model: string;
  input: Record<string, string>;
  text: string;
  output: string;
  errors: string[];
  ms: number;
};
export interface Lab {
  rules?: Record<string, Rule>;
  required?: string[];
  pieces?: Piece[];
  examples?: {
    input: string;
    output: string;
    score: number;
    reason: string;
    version: string;
  }[];
  runs?: Run[];
}
type Base = Lab & {
  id: string;
  title: string;
  content: string;
  blocks: { content: string }[];
  versions: {
    id: string;
    version: number;
    inputs?: { varValues: Record<string, string> };
  }[];
  varValues: Record<string, string>;
};
export function expand(item: Lab, text: string, chain: string[] = []): string {
  return text.replace(/\[\[([\w.-]+)\]\]/g, (ref, k: string) => {
    const piece = item.pieces?.find((v) => v.key === k);
    if (!piece) return ref;
    if (chain.includes(k) || chain.length >= 20)
      throw Error("Circular reference: " + [...chain, k].join(" → "));
    return expand(item, piece.body, [...chain, k]);
  });
}
export function checkInputs(item: Lab, values: Record<string, string>) {
  const bad = [];
  for (const [k, r] of Object.entries(item.rules ?? {})) {
    const v = values[k];
    if (!v?.trim()) {
      bad.push(k);
      continue;
    }
    if (
      r.kind === "number" &&
      (!Number.isFinite(+v) || +v < r.min || +v > r.max)
    )
      bad.push(k);
    if (
      r.kind === "enum" &&
      !r.options
        .split(",")
        .map((x) => x.trim())
        .includes(v)
    )
      bad.push(k);
    if (
      r.kind === "date" &&
      (!/^\d{4}-\d\d-\d\d$/.test(v) ||
        !Number.isFinite(Date.parse(v)) ||
        new Date(v).toISOString().slice(0, 10) !== v)
    )
      bad.push(k);
    if (r.kind === "json")
      try {
        const obj = JSON.parse(v);
        if (!obj || typeof obj !== "object") bad.push(k);
      } catch {
        bad.push(k);
      }
  }
  return bad;
}
function checkOutput(item: Lab, value: string) {
  if (!item.required?.length) return [];
  try {
    const out = JSON.parse(value);
    return item.required.filter((k) => !out || !Object.hasOwn(out, k));
  } catch {
    return ["Invalid JSON"];
  }
}
export function labTools<T extends Base>(
  item: T,
  items: T[],
  change: (fn: (it: T) => T) => void,
  replace: (items: T[]) => void,
  render: (it: T) => string,
  values: (it: T) => Record<string, string>,
  messages: (it: T) => { role: string; content: string }[],
) {
  const edit = (patch: Lab) => change((x) => ({ ...x, ...patch }));
  const snippets = (i: T) =>
    [i.content, ...i.blocks.map((x) => x.content)].join("\n");
  return {
    contract: tool(
      L("变量和输出契约", "Variables & output"),
      L(
        "变量名留空只设置输出字段。枚举与输出字段使用逗号分隔。",
        "Enter comma-separated enum options and required output keys.",
      ),
      {
        name: ["变量 / Variable", ""],
        kind: [
          "类型 / Type",
          "number",
          ["number", "enum", "date", "json", "remove"],
        ],
        min: ["Min", 0],
        max: ["Max", 100],
        options: ["枚举选项 / Enum", ""],
        output: ["JSON 必需字段", (item.required ?? []).join(",")],
      },
      (a) => {
        const rules = { ...item.rules };
        if (a.name && /^[\w.\-\u4e00-\u9fa5]+$/.test(a.name)) {
          if (a.kind === "remove") delete rules[a.name];
          else rules[a.name] = a;
        }
        edit({
          rules,
          required: a.output
            .split(",")
            .map((k) => k.trim())
            .filter(Boolean),
        });
        return { rules, invalid: checkInputs({ rules }, values(item)) };
      },
    ),
    validateOutput: tool(
      L("验证输出", "Check response"),
      L(
        "检查当前变量与一条模型回复。",
        "Check variables and a sample response.",
      ),
      { response: ["回复", "{}", "multi"] },
      (a) => ({
        invalid: checkInputs(item, values(item)),
        missing: checkOutput(item, a.response),
      }),
      "view",
    ),
    fragment: tool(
      L("公共片段", "Shared snippets"),
      L(
        "模板用 [[名称]] 引用。先查影响范围，选中模板 ID 更新版本。未选模板保留旧版本。",
        "Use [[key]]. Inspect affected IDs, then publish to selected templates.",
      ),
      {
        key: ["名称 / Key", "format"],
        body: ["正文 / Content", "", "multi"],
        ids: ["模板 ID，逗号分隔", item.id],
        follow: ["选中模板跟随后续发布 / Follow future changes", false],
        publish: ["更新 / Publish", false],
      },
      (a) => {
        if (!/^[\w.-]+$/.test(a.key)) throw Error("Invalid key");
        const affected = items.filter(
          (i) =>
            snippets(i).includes("[[" + a.key + "]]") ||
            i.pieces?.some((p) => p.key === a.key),
        );
        const version =
          1 +
          Math.max(
            0,
            ...items
              .flatMap((i) => i.pieces ?? [])
              .filter((i) => i.key === a.key)
              .map((i) => i.version),
          );
        if (a.publish) {
          const ids = a.ids.split(",").map((i) => i.trim());
          replace(
            items.map((i) => {
              const old = i.pieces?.find((p) => p.key === a.key);
              if (!ids.includes(i.id) && !old?.follow) return i;
              const pieces = [
                ...(i.pieces ?? []).filter((p) => p.key !== a.key),
                {
                  key: a.key,
                  version,
                  body: a.body,
                  follow: ids.includes(i.id) ? a.follow : old?.follow,
                },
              ];
              expand({ pieces }, "[[" + a.key + "]]");
              return { ...i, pieces };
            }),
          );
        }
        return {
          version,
          affected: affected.map(({ id, title, pieces }) => ({
            id,
            title,
            follow: !!pieces?.find((p) => p.key === a.key)?.follow,
          })),
        };
      },
    ),
    importExample: tool(
      L("导入 Agent 样例", "Import Agent example"),
      L(
        "选择已审阅的 agent-example.json。",
        "Select a reviewed agent-example.json file.",
      ),
      {},
      async (_, s) => {
        const [file] = await pick(".json"),
          { input, output, score, reason } = jsonText(await file.text());
        if (
          ![input, output, reason].every((x) => typeof x === "string") ||
          !Number.isFinite(score)
        )
          throw Error("Invalid example");
        s.throwIfAborted();
        edit({
          examples: [
            ...(item.examples ?? []),
            {
              input,
              output,
              score,
              reason,
              version: String(item.versions.at(-1)?.version ?? "current"),
            },
          ],
        });
      },
      "disk",
    ),
    example: tool(
      L("保存评测样例", "Save example"),
      L(
        "从已审阅的对话复制输入与回复，随模板保存。",
        "Save a reviewed input/output pair with the template.",
      ),
      {
        input: ["输入", render(item), "multi"],
        output: ["输出", "", "multi"],
        score: ["评分 / Score", 0],
        reason: ["错误类型 / Note", ""],
      },
      (a) => {
        edit({
          examples: [
            ...(item.examples ?? []),
            {
              ...a,
              version: String(item.versions.at(-1)?.version ?? "current"),
            },
          ],
        });
        return checkOutput(item, a.output);
      },
    ),
    results: tool(
      L("结果与样例", "Runs & examples"),
      L(
        "查看样例和比较结果，按关键词筛选。",
        "Filter samples and run history.",
      ),
      { filter: ["关键词 / Filter", ""] },
      (a) =>
        [...(item.examples ?? []), ...(item.runs ?? [])].filter((x) =>
          JSON.stringify(x).includes(a.filter),
        ),
      "view",
    ),
    evaluateBatch: tool(
      L("批量回归", "Batch regression"),
      L(
        "导入 CSV / JSONL，每行一个变量集。默认仅渲染，启用推理会将样本发送到指定服务。空白表示只评测当前版。",
        "Choose CSV or JSONL. Rendering stays local. Inference sends inputs to the selected endpoint.",
      ),
      {
        version: ["对照版本号", String(item.versions.at(-1)?.version ?? "")],
        online: ["启用推理 / Run model", false],
        url: ["Endpoint", "http://127.0.0.1:34567"],
        model: ["Model", ""],
        key: ["API key", "", "password"],
        retry: ["仅失败和未完成 / Resume", true],
      },
      async (a, signal) => {
        const file = (await pick(".jsonl,.csv"))[0],
          text = await file.text();
        const rows: Record<string, string>[] = /\.jsonl$/i.test(file.name)
          ? text.trim().split(/\r?\n/).map(jsonText)
          : Papa.parse<Record<string, string>>(text, {
              header: true,
              skipEmptyLines: true,
            }).data;
        const v = item.versions.find((v) => String(v.version) === a.version);
        if (a.version && !v) throw Error("Unknown version");
        if (
          a.online &&
          (!a.model ||
            !confirm(
              a.url +
                " · " +
                a.model +
                " · " +
                rows.length * (v ? 2 : 1) +
                " requests?",
            ))
        )
          throw Error("Cancelled");
        const log: Run[] = [];
        for (const [i, raw] of rows.entries())
          for (const ref of v ? [v, null] : [null]) {
            signal.throwIfAborted();
            const it = {
              ...item,
              ...ref,
              varValues: {
                ...(ref?.inputs?.varValues ?? item.varValues),
                ...Object.fromEntries(
                  Object.entries(raw).map(([k, val]) => [k, String(val)]),
                ),
              },
            };
            const start = performance.now(),
              text = render(it),
              model = a.online ? a.model + " @ " + a.url : "preview",
              version = String(ref?.version ?? "current");
            const previous = item.runs?.find(
              (r) =>
                r.case === String(i + 1) &&
                r.text === text &&
                r.version === version &&
                r.model === model &&
                !r.errors.length,
            );
            if (previous && a.retry) {
              log.push(previous);
              continue;
            }
            let output = "",
              errors = checkInputs(it, values(it));
            if (/\{\{[^}]+\}\}|\[\[[\w.-]+\]\]/.test(text))
              errors.push("Unresolved input");
            if (a.online && !errors.length)
              try {
                const res = await request(
                  a.url,
                  a.key,
                  signal,
                  undefined,
                  JSON.stringify({
                    model: a.model,
                    stream: false,
                    messages: messages(it),
                  }),
                );
                if (!res.ok) throw Error("HTTP " + res.status);
                output = (await res.json()).choices[0].message.content;
                errors = checkOutput(it, output);
              } catch (e) {
                signal.throwIfAborted();
                errors = [String(e)];
              }
            const row = {
              input: it.varValues,
              text,
              model,
              version,
              case: String(i + 1),
              output,
              errors,
              ms: Math.round(performance.now() - start),
            };
            log.push(row);
            change((x) => ({
              ...x,
              runs: [row, ...(x.runs ?? [])].slice(0, 2000),
            }));
          }
        return {
          count: log.length,
          failures: log.filter((x) => x.errors.length),
          regressions: log
            .filter(
              (x) =>
                x.version === "current" &&
                x.errors.length &&
                log.some(
                  (y) =>
                    y.case === x.case &&
                    y.version !== "current" &&
                    !y.errors.length,
                ),
            )
            .map((x) => x.case),
        };
      },
      "disk",
    ),
    exportResults: tool(
      L("导出评测", "Export runs"),
      L(
        "按 JSONL 导出记录，不含 API 密钥。",
        "Export JSONL without API credentials.",
      ),
      {},
      () =>
        deliver(
          new Blob([
            (item.runs ?? []).map((x) => JSON.stringify(x)).join("\n"),
          ]),
          "runs.jsonl",
        ),
      "disk",
    ),
  };
}
