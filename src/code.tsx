import { Tools, tool } from "./actions";
import { audit, outcome } from "./privacyControl";
import {
  execute,
  languageTools,
  projectPage,
  partialText,
  gitPatch,
} from "./codeProject";
import { createPatch } from "diff";
import { relativeTo } from "./workspace";
import { flushSync } from "react-dom";
import { action, useStudio, num, str } from "./studioBridge";
import { undo } from "@codemirror/commands";
import { pickPath, workspaceRef } from "./workspace";
import { useState, useEffect, useRef, useLayoutEffect, useMemo } from "react";
import { EditorView } from "@codemirror/view";
import { type EditorState } from "@codemirror/state";
import { openSearchPanel, gotoLine } from "@codemirror/search";
import { WebSharpError } from "@websharp/sdk";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import {
  Files,
  FolderOpen,
  Search,
  Plus,
  X,
  ChevronRight,
  ChevronDown,
  Folder,
  FileCode2,
  TerminalSquare,
  Sun,
  Moon,
  Save,
  PanelLeft,
  WrapText,
  FilePlus2,
  Play,
  SquareTerminal,
  Command,
  FileDown,
} from "lucide-react";
import {
  Header,
  Icon,
  mount,
  useApp,
  uid,
  download,
  choose,
  Dialog,
} from "./common";
import { L, useLang } from "./i18n";
import { codeState, restyle, language } from "./editor";
import "./code.css";

type Doc = {
  id: string;
  name: string;
  state: EditorState;
  initial?: EditorState["doc"];
  path?: string;
  handle?: FileSystemFileHandle;
  mtime?: number | string;
  crlf: boolean;
  bom: boolean;
  top?: number;
};
type Row = { path: string; dir: boolean; depth: number };
const picker = window as Window & {
  showOpenFilePicker?: (o: {
    multiple: true;
  }) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (o: {
    suggestedName: string;
  }) => Promise<FileSystemFileHandle>;
};
const sampleZh = `// Aurora · 用一段时间序列计算移动平均值
const readings = [18, 21, 20, 26, 28, 24, 31, 30];

function movingAverage(values, size = 3) {
  const result = [];
  let sum = 0;

  for (const [index, value] of values.entries()) {
    sum += value;
    if (index >= size) sum -= values[index - size];
    if (index >= size - 1) {
      result.push(Number((sum / size).toFixed(2)));
    }
  }

  return result;
}

console.log("原始数据", readings);
console.log("移动平均", movingAverage(readings));
`;
const sampleEn = `// Aurora · Compute a moving average over a time series
const readings = [18, 21, 20, 26, 28, 24, 31, 30];

function movingAverage(values, size = 3) {
  const result = [];
  let sum = 0;

  for (const [index, value] of values.entries()) {
    sum += value;
    if (index >= size) sum -= values[index - size];
    if (index >= size - 1) {
      result.push(Number((sum / size).toFixed(2)));
    }
  }

  return result;
}

console.log("Raw readings", readings);
console.log("Moving average", movingAverage(readings));
`;
const base = (path: string) => path.split(/[\\/]/).pop() || path;
const dirty = (d: Doc) => !d.initial || !d.initial.eq(d.state.doc);

function ConsolePane({ cwd }: { cwd: string }) {
  const { rt, run, settings, notice } = useApp(),
    { t } = useLang(),
    ref = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<"idle" | "starting" | "running">("idle");
  const active = phase !== "idle";
  useEffect(() => {
    if (!rt || !active || !ref.current) return;
    const ctrl = new AbortController(),
      node = ref.current,
      term = new Terminal({
        fontFamily: "Consolas,monospace",
        fontSize: 14,
        theme: { background: "#14171d" },
        cursorBlink: true,
      });
    let stop = () => {};
    run(async () => {
      const cols = () => Math.max(10, Math.floor(node.clientWidth / 8) - 2),
        rows = () => Math.max(3, Math.floor(node.clientHeight / 17) - 1);
      term.resize(cols(), rows());
      try {
        const job = await rt.terminal.open(
          {
            shell: "powershell",
            cwd: cwd || undefined,
            cols: term.cols,
            rows: term.rows,
            lifetime: "session",
          },
          { signal: ctrl.signal },
        );
        stop = () => void job.stop({ force: true }).catch(() => {});
        if (ctrl.signal.aborted) {
          stop();
          return;
        }
        const observer = new ResizeObserver(() => {
          if (!node.clientWidth) return;
          term.resize(cols(), rows());
          void job.resize(term.cols, term.rows).catch(() => {});
        });
        const writer = await job
          .openStdin(ctrl.signal)
          .then((s) => s.getWriter());
        if (ctrl.signal.aborted) return;
        term.open(node);
        term.focus();
        setPhase("running");
        observer.observe(node);
        const input = term.onData(
          (data) =>
            void writer.write(new TextEncoder().encode(data)).catch(() => {}),
        );
        try {
          for await (const e of job.output({
            follow: true,
            signal: ctrl.signal,
          }))
            term.write(e.bytes);
        } finally {
          observer.disconnect();
          input.dispose();
        }
      } catch (e) {
        if (ctrl.signal.aborted) return;
        if (e instanceof WebSharpError && e.code === "CANCELLED") {
          notice(
            L(
              "PowerShell 启动已取消。可以重新点击启动。",
              "PowerShell launch cancelled. Click again to start.",
            ),
          );
          return;
        }
        throw e;
      } finally {
        if (!ctrl.signal.aborted) {
          stop();
          setPhase("idle");
        }
      }
    });
    return () => {
      ctrl.abort();
      stop();
      term.dispose();
    };
  }, [rt, active]);
  return active && rt ? (
    <div className="term">
      {phase === "starting" && (
        <span role="status">
          {t(
            "正在启动 PowerShell… 如有授权提示，请在浏览器工具栏确认。",
            "Starting PowerShell… Confirm any permission prompt in the browser toolbar.",
          )}
        </span>
      )}
      <button onClick={() => setPhase("idle")}>
        {t("停止终端", "Stop terminal")}
      </button>
      <div ref={ref} className="termHost" />
    </div>
  ) : (
    <button onClick={() => (rt ? setPhase("starting") : settings())}>
      <TerminalSquare />
      {t("启动 PowerShell", "Start PowerShell")} ·{" "}
      {cwd || t("默认目录", "Default folder")}
    </button>
  );
}

function Code() {
  const { rt, run, notice, settings } = useApp();
  const { t } = useLang();
  const [dark, theme] = useState(
      localStorage.getItem("code.theme") !== "light",
    ),
    [wrap, setWrap] = useState(false),
    [size, font] = useState(15);
  const [, rerender] = useState(0),
    refresh = () => rerender((x) => x + 1);
  const host = useRef<HTMLDivElement>(null),
    view = useRef<EditorView | null>(null);
  function make(name: string, text: string, existing = false): Doc {
    const state = codeState(
      name,
      text,
      (u) => {
        if (u.docChanged || u.selectionSet) {
          const d = docs.current.find((d) => d.id === active.current);
          if (d) {
            d.state = u.state;
            refresh();
          }
        }
      },
      dark,
      wrap,
      size,
    );
    return {
      name,
      id: uid(),
      state,
      initial: existing ? state.doc : undefined,
      crlf: text.includes("\r\n"),
      bom: false,
    };
  }
  const docs = useRef<Doc[]>([]),
    active = useRef("");
  if (!active.current) {
    const d = make("moving-average.js", L(sampleZh, sampleEn), true);
    docs.current = [
      d,
      make("series.json", "[18, 21, 20, 26, 28, 24, 31, 30]", true),
    ];
    active.current = d.id;
  }
  const all = docs.current,
    current = all.find((d) => d.id === active.current)!;
  const [side, panel] = useState(true),
    [root, folder] = useState(""),
    [tree, rows] = useState<Row[]>([]),
    [expanded, expand] = useState<string[]>([]),
    [palette, show] = useState(false),
    [query, filter] = useState(""),
    [index, point] = useState(0),
    [bottom, setBottom] = useState<"" | "terminal" | "output">(""),
    [preview, render] = useState(""),
    [saving, wait] = useState(false);
  const locking = useRef(false);
  useLayoutEffect(() => {
    const v = new EditorView({ parent: host.current!, state: current.state });
    view.current = v;
    v.focus();
    const leave = (e: BeforeUnloadEvent) => {
      if (docs.current.some(dirty)) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", leave);
    return () => {
      v.destroy();
      window.removeEventListener("beforeunload", leave);
    };
  }, []);
  useLayoutEffect(() => {
    if (view.current) restyle(view.current, dark, wrap, size);
    localStorage.setItem("code.theme", dark ? "dark" : "light");
  }, [dark, wrap, size]);
  function activate(d: Doc) {
    const v = view.current!,
      old = docs.current.find((x) => x.id === active.current);
    if (old) {
      old.state = v.state;
      old.top = v.scrollDOM.scrollTop;
    }
    if (!docs.current.includes(d)) docs.current = [...docs.current, d];
    active.current = d.id;
    v.setState(d.state);
    restyle(v, dark, wrap, size);
    v.scrollDOM.scrollTop = d.top || 0;
    v.focus();
    flushSync(refresh);
  }
  function close(d: Doc) {
    if (
      dirty(d) &&
      !confirm(
        L(
          "放弃 " + d.name + " 的未保存修改？",
          "Discard unsaved changes in " + d.name + "?",
        ),
      )
    )
      return;
    const rest = docs.current.filter((x) => x !== d);
    docs.current = rest;
    if (active.current === d.id)
      activate(rest.at(-1) || make(L("未命名.txt", "untitled.txt"), "", true));
    else refresh();
  }
  function create() {
    const name = prompt(L("文件名", "File name"), "untitled.ts")?.trim();
    if (name) activate(make(base(name), ""));
  }
  async function read(name: string, bytes: Uint8Array, source: Partial<Doc>) {
    if (bytes.includes(0))
      throw Error(L("暂不支持二进制文件", "Binary files are not supported"));
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    activate({
      ...make(name, text, true),
      ...source,
      bom: bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191,
    });
  }
  async function open() {
    const handles = picker.showOpenFilePicker
      ? await picker.showOpenFilePicker({ multiple: true })
      : await choose("", true);
    for (const item of handles) {
      const handle = item instanceof File ? undefined : item;
      if (handle) {
        let found = false;
        for (const d of docs.current)
          if (d.handle && (await d.handle.isSameEntry(handle))) {
            activate(d);
            found = true;
            break;
          }
        if (found) continue;
      }
      const file = item instanceof File ? item : await item.getFile();
      if (file.size > 16 * 1024 * 1024)
        throw Error(L("单个文件上限 16 MiB", "Maximum file size is 16 MiB"));
      await read(file.name, new Uint8Array(await file.arrayBuffer()), {
        handle,
        mtime: file.lastModified,
      });
    }
  }
  const joinPath = (dir: string, name: string) => {
    const sep = dir.includes("\\") ? "\\" : "/";
    return dir.replace(/[\\/]+$/, "") + sep + name;
  };
  const isInside = (child: string, dir: string) => {
    const sep = dir.includes("\\") ? "\\" : "/";
    return child.startsWith(dir.replace(/[\\/]+$/, "") + sep);
  };
  async function list(path: string, depth: number) {
    const items: Row[] = [];
    let cursor: string | undefined;
    do {
      const page = await rt!.fs.list(workspaceRef(rt!, path), { cursor });
      for (const f of page.items)
        if (f.kind !== "other")
          items.push({
            path: joinPath(path, f.name),
            depth,
            dir: f.kind === "directory",
          });
      cursor = page.next;
    } while (cursor);
    return items.sort(
      (a, b) => Number(b.dir) - Number(a.dir) || a.path.localeCompare(b.path),
    );
  }
  async function directory() {
    if (!rt) return settings();
    const path = await pickPath(rt, { kind: "directory", access: "readwrite" });
    if (path) {
      const files = await list(path, 0);
      folder(path);
      rows(files);
      expand([]);
      panel(true);
    }
  }
  async function visit(r: Row) {
    if (!rt) return settings();
    const { path, depth } = r;
    if (r.dir) {
      if (expanded.includes(path)) {
        rows((a) => a.filter((x) => !isInside(x.path, path)));
        expand((a) => a.filter((x) => x !== path && !isInside(x, path)));
      } else {
        const children = await list(path, depth + 1);
        rows((a) =>
          a.includes(r) && !a.some((x) => isInside(x.path, path))
            ? a.flatMap((x) => (x === r ? [x, ...children] : [x]))
            : a,
        );
        expand((a) => [...a, path]);
      }
      return;
    }
    const prev = docs.current.find((d) => d.path === path);
    if (prev) return activate(prev);
    const stat = await rt.fs.stat(workspaceRef(rt!, path));
    if (Number(stat.size) > 16 * 1024 * 1024)
      throw Error(L("单个文件上限 16 MiB", "Maximum file size is 16 MiB"));
    await read(
      base(path),
      new Uint8Array(
        await new Response(
          await rt.fs.read(workspaceRef(rt!, path)),
        ).arrayBuffer(),
      ),
      { path, mtime: stat.modifiedAt },
    );
  }

  const [files, indexFiles] = useState<Row[]>([]),
    [conflict, setConflict] = useState<{
      doc: Doc;
      text: string;
      mtime: string | number | undefined;
      mine: string;
    }>();
  useEffect(() => {
    let stop = false;
    indexFiles([]);
    if (!rt || !root) return;
    const queue = [root],
      result: Row[] = [];
    (async () => {
      while (queue.length && !stop && result.length < 8000) {
        const path = queue.shift()!;
        try {
          for (const r of await list(path, 0)) {
            if (stop) return;
            if (r.dir) {
              if (
                !/^(node_modules|\.git|dist|build|target|\.venv)$/i.test(
                  base(r.path),
                )
              )
                queue.push(r.path);
            } else result.push(r);
          }
        } catch {
          continue;
        }
        if (!stop) indexFiles(result.slice());
      }
    })();
    return () => {
      stop = true;
    };
  }, [root, rt]);
  const searchTask = useRef<AbortController | null>(null);
  const [searchValue, searchFor] = useState(""),
    [replaceValue, setReplace] = useState(""),
    [marked, mark] = useState<number[]>([]);
  const [results, hits] = useState<
      { row: Row; line: number; text: string; col: number }[]
    >([]),
    [searching, progress] = useState(false);
  useEffect(
    () => () => {
      searchTask.current?.abort();
      hits([]);
    },
    [root, rt],
  );
  async function searchFiles() {
    if (!rt || !root) {
      notice(t("请先打开文件夹", "Open a folder first"));
      return;
    }
    const term = prompt(t("在项目中查找", "Find in files"));
    if (!term) return;
    searchTask.current?.abort();
    const ctrl = new AbortController();
    searchTask.current = ctrl;
    progress(true);
    hits([]);
    filter("");
    searchFor(term);
    mark([]);
    setReplace("");
    show(true);
    point(0);
    try {
      const matches: typeof results = [];
      for (const row of files) {
        if (ctrl.signal.aborted || matches.length >= 300) break;
        try {
          const ref = workspaceRef(rt, row.path),
            d = docs.current.find((d) => d.path === row.path);
          if (!d && Number((await rt.fs.stat(ref)).size) > 1024 * 1024)
            continue;
          const content = d
            ? d.state.doc.toString()
            : await new Response(
                await rt.fs.read(ref, { signal: ctrl.signal }),
              ).text();
          if (content.includes("\0")) continue;
          for (const [i, text] of content.split(/\r?\n/).entries()) {
            for (
              let col = text.indexOf(term);
              col >= 0 && matches.length < 300;
              col = text.indexOf(term, col + term.length)
            )
              matches.push({
                row,
                line: i + 1,
                text: text.slice(Math.max(0, col - 40), col + term.length + 90),
                col,
              });
            if (matches.length >= 300) break;
          }
          if (!ctrl.signal.aborted) hits([...matches]);
        } catch {
          continue;
        }
      }
    } finally {
      if (searchTask.current === ctrl) progress(false);
    }
  }
  async function replaceChecked() {
    const chosen = results.filter((_, i) => marked.includes(i));
    for (const row of new Set(chosen.map((x) => x.row))) {
      await visit(row);
      const v = view.current!,
        doc = v.state.doc;
      const edits = chosen
        .filter((x) => x.row === row)
        .map(({ line, col }) => {
          const at = doc.line(line).from + col;
          if (doc.sliceString(at, at + searchValue.length) !== searchValue)
            throw Error(
              t("文件已改变，请重新查找", "Contents changed. Repeat search"),
            );
          return {
            from: at,
            to: at + searchValue.length,
            insert: replaceValue,
          };
        });
      v.dispatch({ changes: edits });
    }
    hits([]);
    show(false);
    notice(
      t(
        "已修改选中项，请检查后保存",
        "Edits applied. Review and save each file.",
      ),
    );
  }
  // Embedded editors share their parent's sessionStorage. Isolate recovery
  // per launch, including a new tab that inherited an earlier Code session.
  const [sessionKey] = useState(() => {
    const params = new URLSearchParams(location.hash.slice(1));
    const base = "studio.code.tabs.v1";
    return params.has("studioFrame")
      ? base + "." + params.get("studioLaunch")
      : base;
  });
  const [freshLaunch] = useState(() =>
    new URLSearchParams(location.hash.slice(1)).has("studioLaunch"),
  );
  useEffect(() => {
    try {
      const saved = freshLaunch
        ? []
        : JSON.parse(sessionStorage.getItem(sessionKey) ?? "[]");
      if (
        Array.isArray(saved) &&
        saved.length &&
        confirm(
          t("恢复本标签页未保存的代码？", "Restore unsaved files in this tab?"),
        )
      )
        for (const d of saved)
          if (typeof d.name === "string" && typeof d.text === "string") {
            activate(make(d.name, d.text));
            view.current!.dispatch({
              selection: { anchor: Math.min(d.pos || 0, d.text.length) },
            });
          }
    } catch {}
    const backup = () => {
      try {
        sessionStorage.setItem(
          sessionKey,
          JSON.stringify(
            docs.current.filter(dirty).map((d) => ({
              name: d.name,
              text: d.state.doc.toString(),
              pos: d.state.selection.main.head,
            })),
          ),
        );
      } catch {}
    };
    window.addEventListener("pagehide", backup);
    const clock = setInterval(backup, 3000);
    return () => {
      clearInterval(clock);
      window.removeEventListener("pagehide", backup);
    };
  }, []);
  const [liveEntry, watchEntry] = useState("");
  const nameOf = (d: Doc) => (d.path ? relativeTo(root, d.path) : d.name);
  const readProject = async (name: string) => {
    const open = docs.current.find((d) => nameOf(d) === name);
    if (open) return new Blob([open.state.doc.toString()]);
    const row = files.find((f) => relativeTo(root, f.path) === name);
    if (!rt || !row) throw Error("文件不在项目内 / Not in project: " + name);
    const ref = workspaceRef(rt, row.path);
    if (+((await rt.fs.stat(ref)).size ?? 0) > 8 * 1024 * 1024)
      throw Error("Resource > 8 MiB");
    return new Response(await rt.fs.read(ref)).blob();
  };

  useEffect(() => {
    watchEntry("");
    render("");
  }, [root, rt]);
  useEffect(() => {
    if (!liveEntry || bottom !== "output") return;
    let live = true;
    const timer = setTimeout(() => {
      void projectPage(liveEntry, readProject).then(
        (html) => {
          if (live) render(html);
        },
        (err) => {
          if (live) notice(String(err));
        },
      );
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [liveEntry, bottom, files, current.state.doc, all.length]);
  const more = {
    projectPreview: tool(
      t("项目实时预览", "Live preview"),
      t(
        "使用当前目录相对路径，优先读取未保存的文本。关闭面板查看。",
        "Use unsaved files with project-relative assets and modules.",
      ),
      {
        entry: [
          "HTML",
          current.name.endsWith(".html")
            ? (nameOf(current) ?? "index.html")
            : "index.html",
        ],
      },
      async (a) => {
        const html = await projectPage(a.entry, readProject);
        watchEntry(a.entry);
        render(html);
        setBottom("output");
        return { entry: a.entry };
      },
      "disk",
    ),
    changes: tool(
      t("文件变更集", "File changes"),
      t(
        "查看未保存差异。按上方文件编号输入 1,3 处理单个或多个文件。",
        "List changes, then select tab numbers, e.g. 1,3.",
      ),
      {
        mode: ["操作 / Action", "diff", ["diff", "save", "revert"]],
        tabs: ["编号 / Tabs", ""],
        hunks: ["单个文件的差异块序号（按 @@ 顺序） / Hunks e.g. 1,3", ""],
      },
      async (a, signal) => {
        const items = docs.current
          .map((d, i) => ({ d, i: i + 1 }))
          .filter(
            ({ d, i }) =>
              dirty(d) &&
              (a.mode === "diff" || a.tabs.split(",").map(Number).includes(i)),
          );
        if (a.mode === "diff")
          return items.map(({ d, i }) => ({
            tab: i,
            name: d.name,
            diff: createPatch(
              d.name,
              d.initial?.toString() || "",
              d.state.doc.toString(),
            ).slice(0, 18000),
          }));
        if (a.hunks && items.length !== 1)
          throw Error("Choose one tab to apply individual hunks");
        if (
          !items.length ||
          !confirm(a.mode + " · " + items.map((i) => i.d.name).join(", "))
        )
          throw Error("Cancelled");
        const result = [];
        for (const { d, i } of items) {
          signal.throwIfAborted();
          try {
            const partial = a.hunks
              ? make(
                  d.name,
                  partialText(
                    d.initial?.toString() ?? "",
                    d.state.doc.toString(),
                    a.hunks,
                    a.mode === "revert",
                  ),
                  true,
                ).initial
              : undefined;
            if (a.mode === "save")
              result.push({
                tab: i,
                ...(await save(false, signal, d, partial)),
              });
            else {
              if (!d.initial && !partial) throw Error("No baseline");
              activate(d);
              view.current!.dispatch({
                changes: {
                  from: 0,
                  to: d.state.doc.length,
                  insert: partial ?? d.initial,
                },
              });
              result.push({ tab: i, status: "reverted" });
            }
          } catch (e) {
            result.push({ tab: i, error: String(e) });
          }
        }
        return result;
      },
      "disk",
    ),
    symbols: tool(
      t("定义、引用与重构", "Symbols"),
      t(
        "将光标置于 JS/TS 标识符内。检查已打开文件及项目内前 150 个源文件。",
        "Place caret on a JS/TS symbol. Search open tabs and up to 150 project files.",
      ),
      {
        op: [
          "操作 / Operation",
          "references",
          ["references", "definition", "rename", "diagnostics"],
        ],
        name: ["新名称 / New name", ""],
      },
      async (a, signal) => {
        const path = "/" + nameOf(current),
          pos = current.state.selection.main.head;
        const sources = new Map<string, string>();
        for (const d of all)
          if (nameOf(d) && /\.[jt]sx?$/.test(d.name))
            sources.set("/" + nameOf(d), d.state.doc.toString());
        for (const f of files
          .filter((f) => /\.[jt]sx?$/.test(f.path))
          .slice(0, 150)) {
          signal.throwIfAborted();
          const k = relativeTo(root, f.path);
          if (k && !sources.has("/" + k))
            sources.set("/" + k, await (await readProject(k)).text());
        }
        if (!sources.has(path)) throw Error("Select a JS or TS file");
        const refs = languageTools(sources, path, pos, a.op, a.name);
        if (a.op === "diagnostics" || a.op === "references" || !refs.length)
          return refs;
        const found = refs.filter((v) => "length" in v);
        const groups = new Map<Doc, typeof found>();
        for (const v of found) {
          const k = v.file.slice(1);
          if (!docs.current.some((d) => nameOf(d) === k))
            await visit(files.find((r) => relativeTo(root, r.path) === k)!);
          const d = docs.current.find((d) => nameOf(d) === k)!;
          if (d.state.doc.toString() !== sources.get(v.file))
            throw Error("Document changed");
          if (a.op === "definition") {
            activate(d);
            view.current!.dispatch({
              selection: { anchor: v.offset },
              scrollIntoView: true,
            });
            return v;
          }
          groups.set(d, [...(groups.get(d) ?? []), v]);
        }
        for (const [d, edits] of groups) {
          activate(d);
          view.current!.dispatch({
            changes: edits.map((v) => ({
              from: v.offset,
              to: v.offset + v.length,
              insert: v.text,
            })),
          });
        }
        activate(current);
        return refs;
      },
      "disk",
    ),
    git: tool(
      t("本地 Git", "Local Git"),
      t(
        "使用 Web# 在已选工作区运行，提交仅包含已暂存内容。",
        "Run Git in the chosen workspace. Commit uses the index only.",
      ),
      {
        op: [
          "Git",
          "status",
          [
            "status",
            "diff",
            "staged",
            "branches",
            "stage",
            "unstage",
            "commit",
          ],
        ],
        file: ["文件相对路径 / Relative file", nameOf(current) ?? ""],
        hunk: ["暂存或取消暂存第几个 @@ 块 / Hunk · 0 = file", 0],
        message: ["提交信息 / Message", ""],
      },
      async (a, s) => {
        if (
          ["stage", "unstage"].includes(a.op) &&
          (!a.file || !files.some((f) => relativeTo(root, f.path) === a.file))
        )
          throw Error("Select an indexed file");
        const args: Record<string, string[]> = {
          status: ["status", "--short", "--branch"],
          diff: ["diff", "--no-ext-diff"],
          staged: ["diff", "--cached", "--no-ext-diff"],
          branches: ["branch", "-v"],
          stage: ["--literal-pathspecs", "add", "--", a.file],
          unstage: ["--literal-pathspecs", "restore", "--staged", "--", a.file],
          commit: ["commit", "-m", a.message],
        };
        if (["diff", "staged"].includes(a.op) && a.file)
          args[a.op] = ["--literal-pathspecs", ...args[a.op], "--", a.file];
        if (a.op === "commit") {
          if (!a.message.trim()) throw Error("Missing commit message");
          const diff = await execute(rt, root, "git", args.staged, s);
          if (
            diff.status !== "passed" ||
            !diff.log ||
            !confirm(diff.log + "\nCommit?")
          )
            throw Error("Cancelled");
        }
        if (a.hunk && ["stage", "unstage"].includes(a.op)) {
          const undo = a.op === "unstage",
            diff = await execute(
              rt,
              root,
              "git",
              [
                "--literal-pathspecs",
                "diff",
                "--no-ext-diff",
                "--no-color",
                "--no-textconv",
                ...(undo ? ["--cached"] : []),
                "--",
                a.file,
              ],
              s,
            );
          if (diff.status !== "passed") return diff;
          const patch = gitPatch(diff.log, a.hunk);
          return execute(
            rt,
            root,
            "git",
            ["apply", "--cached", ...(undo ? ["--reverse"] : []), "-"],
            s,
            patch,
          );
        }
        return execute(rt, root, "git", args[a.op], s);
      },
      "disk",
    ),
    projectTasks: tool(
      t("项目任务", "Project tasks"),
      t(
        "留空查看 package.json 中的脚本。输入脚本名称后运行。",
        "Leave blank to list npm scripts. Set a script name to run.",
      ),
      { script: ["Script", ""], filter: ["测试文件 / Test file", ""] },
      async (a, s) => {
        const scripts =
          JSON.parse(await (await readProject("package.json")).text())
            .scripts ?? {};
        if (!a.script) return scripts;
        if (
          !Object.hasOwn(scripts, a.script) ||
          !/^[\w:][\w:.-]*$/.test(a.script) ||
          !/^[-\w./]*$/.test(a.filter)
        )
          throw Error("Invalid script or filter");
        if (!confirm(String(scripts[a.script]))) throw Error("Cancelled");
        return execute(
          rt,
          root,
          "npm",
          ["run", a.script, ...(a.filter ? ["--", a.filter] : [])],
          s,
        );
      },
      "disk",
    ),
  };
  useStudio("code", {
    checkpoint: () => current.state.doc.toString(),
    restore: (x) =>
      view.current!.dispatch({
        changes: { from: 0, to: current.state.doc.length, insert: String(x) },
      }),
    locate: (path) => {
      const line = Number(path.split(" ")[1]);
      if (line && line <= current.state.doc.lines)
        view.current!.dispatch({
          selection: { anchor: current.state.doc.line(line).from },
          scrollIntoView: true,
        });
    },
    preview: () => document.querySelector(".cm-editor"),

    key: current.id,
    version: current.state.doc,
    save: (s) => save(false, s),
    read: (a) => {
      const offset = num(a.offset ?? 0, 0, current.state.doc.length),
        end = offset + 30000;
      return {
        tabs: all.map((d) => ({ id: d.id, name: d.name, dirty: dirty(d) })),
        id: current.id,
        name: current.name,
        selection: current.state.selection.toJSON(),
        length: current.state.doc.length,
        offset,
        text: current.state.doc.sliceString(offset, end),
        before: a.diff ? current.initial?.sliceString(offset, end) : undefined,
        files: files.slice(0, 500).map((r) => r.path.slice(root.length + 1)),
      };
    },
    commands: {
      ...more,
      openFile: action(
        "Open via picker",
        async (a) => {
          if (!(a.file instanceof File)) return open();
          const handle =
            typeof FileSystemFileHandle !== "undefined" &&
            a.handle instanceof FileSystemFileHandle
              ? a.handle
              : undefined;
          const f = handle ? await handle.getFile() : a.file;
          if (f.size > 16 * 1024 * 1024) throw Error("Maximum 16 MiB");
          await read(f.name, new Uint8Array(await f.arrayBuffer()), {
            handle,
            mtime: f.lastModified,
          });
        },
        "disk",
      ),
      folder: action("Choose a local project", directory, "disk"),
      visit: action(
        "Open project file by exact relative name",
        async (a) => {
          const r = files.find((r) => r.path.slice(root.length + 1) === a.name);
          if (!r) throw Error("Unknown file");
          await visit(r);
        },
        "disk",
      ),
      select: action(
        "Activate tab by id",
        (a) => {
          const d = all.find((d) => d.id === a.id);
          if (!d) throw Error("Missing file");
          activate(d);
        },
        "view",
      ),
      edit: action(
        "Replace [from,to) UTF-16 positions with text. Optional expected original string.",
        (a) => {
          const doc = current.state.doc,
            from = num(a.from, 0, doc.length),
            to = num(a.to, from, doc.length);
          if (
            !Number.isInteger(from) ||
            !Number.isInteger(to) ||
            (a.expected !== undefined &&
              doc.sliceString(from, to) !== a.expected)
          )
            throw Error("Range mismatch");
          view.current!.dispatch({
            changes: { from, to, insert: str(a.text) },
            selection: { anchor: from },
            scrollIntoView: true,
          });
        },
      ),
      preview: action("Run sandboxed preview", play, "disk"),
      undo: action("Undo", () => undo(view.current!)),
    },
  });

  async function save(
    as = false,
    signal?: AbortSignal,
    d = current,
    partial?: EditorState["doc"],
  ) {
    if (locking.current) throw Error("Busy");
    locking.current = true;
    wait(true);
    const doc = partial ?? d.state.doc;
    try {
      const blob = new Blob(
        [
          d.bom ? "\ufeff" : "",
          doc.sliceString(0, doc.length, d.crlf ? "\r\n" : "\n"),
        ],
        { type: "text/plain;charset=utf-8" },
      );
      const conflict = L(
        "磁盘文件已修改，请另存为",
        "File changed on disk; please use Save As",
      );
      if (d.path && !as) {
        if (!rt)
          throw Error(L("请连接 Web# 或另存为", "Connect Web# or use Save As"));
        const ref = workspaceRef(rt!, d.path);
        const mtime = (await rt.fs.stat(ref)).modifiedAt;
        if (mtime !== d.mtime) {
          const text = await new Response(await rt.fs.read(ref)).text();
          setConflict({ doc: d, text, mtime, mine: doc.toString() });
          throw Error(conflict);
        }
        signal?.throwIfAborted();
        await blob
          .stream()
          .pipeTo(await rt.fs.write(ref, { mode: "replace", signal }), {
            signal,
          });
        d.mtime = (await rt.fs.stat(ref)).modifiedAt;
      } else {
        let h = as ? undefined : d.handle;
        if (!h) {
          if (!picker.showSaveFilePicker) {
            download(blob, d.name);
            notice(L("已请求下载副本", "Download copy requested"));
            audit("save", "download_requested", !!signal);
            return { status: "download_requested" };
          }
          h = await picker.showSaveFilePicker({ suggestedName: d.name });
        } else {
          const f = await h.getFile();
          if (f.lastModified !== d.mtime) {
            setConflict({
              doc: d,
              text: await f.text(),
              mtime: f.lastModified,
              mine: doc.toString(),
            });
            throw Error(conflict);
          }
        }
        signal?.throwIfAborted();
        const stream = await h.createWritable();
        try {
          await stream.write(blob);
          signal?.throwIfAborted();
          await stream.close();
        } catch (e) {
          await stream.abort().catch(() => {});
          throw e;
        }
        d.handle = h;
        d.path = undefined;
        d.mtime = (await h.getFile()).lastModified;
        d.name = h.name;
      }
      d.initial = doc;
      notice(L("已保存 ", "Saved ") + d.name);
      audit("save", "saved", !!signal);
      return { status: "saved" };
    } catch (e) {
      audit("save", outcome(e), !!signal);
      throw e;
    } finally {
      locking.current = false;
      wait(false);
    }
  }
  function play() {
    watchEntry("");
    const code = current.state.doc.toString();
    const pre =
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:\"><style>body{font:14px/1.6 Consolas,monospace;color:" +
      (dark ? "#bdd8f8" : "#28364d") +
      ";white-space:pre-wrap}</style>";
    const script =
      '<script>const print=(...xs)=>document.body.append(xs.map(v=>typeof v==="object"?JSON.stringify(v):String(v)).join(" ")+"\\n");console.log=console.warn=console.error=print;window.onerror=m=>print(m)</script>';
    render(
      pre +
        "<body>" +
        (current.name.endsWith(".html")
          ? code
          : script +
            "<script>" +
            code.replace(/<\/script/gi, "<\\/script") +
            "</script>") +
        "<!--" +
        uid() +
        "-->",
    );
    setBottom("output");
  }
  const canRun = /\.(js|html)$/.test(current.name);
  const commands: [string, () => void, string][] = [
    [t("新建文件", "New File"), create, "Ctrl N"],
    [t("打开文件", "Open File"), () => run(open), "Ctrl O"],
    [t("打开文件夹", "Open Folder"), () => run(directory), "Web#"],
    [t("保存", "Save"), () => run(() => save()), "Ctrl S"],
    [t("另存为", "Save As"), () => run(() => save(true)), "Ctrl ⇧ S"],
    [
      t("查找和替换", "Find and Replace"),
      () => openSearchPanel(view.current!),
      "Ctrl F",
    ],
    [t("转到行", "Go to Line"), () => gotoLine(view.current!), "Ctrl G"],
    [
      t("切换终端", "Toggle Terminal"),
      () => setBottom(bottom === "terminal" ? "" : "terminal"),
      "Ctrl `",
    ],
    [t("切换自动换行", "Toggle Word Wrap"), () => setWrap(!wrap), "Alt Z"],
    [t("切换主题", "Toggle Theme"), () => theme(!dark), ""],
    [t("放大字体", "Zoom In"), () => font(Math.min(26, size + 1)), ""],
    [t("缩小字体", "Zoom Out"), () => font(Math.max(11, size - 1)), ""],
  ];
  const parsed = /^(.*):(\d+)$/.exec(query);
  function jump() {
    if (!parsed) return;
    const v = view.current!,
      line = Math.max(1, Math.min(v.state.doc.lines, Number(parsed[2])));
    v.dispatch({
      selection: { anchor: v.state.doc.line(line).from },
      scrollIntoView: true,
    });
  }
  const options: [string, () => void, string][] = [
    ...results.map(({ row, line, text }): [string, () => void, string] => [
      base(row.path) + ":" + line + "  " + text,
      () =>
        run(async () => {
          await visit(row);
          const v = view.current!;
          v.dispatch({
            selection: {
              anchor: v.state.doc.line(Math.min(line, v.state.doc.lines)).from,
            },
            scrollIntoView: true,
          });
        }),
      row.path.slice(root.length + 1),
    ]),
    ...all.map((d): [string, () => void, string] => [
      d.name,
      () => {
        activate(d);
        jump();
      },
      t("已打开", "Open"),
    ]),
    ...(files.length ? files : tree)
      .filter((r) => !r.dir)
      .map((r): [string, () => void, string] => [
        r.path.slice(root.length + 1),
        () =>
          run(async () => {
            await visit(r);
            jump();
          }),
        t("文件", "File"),
      ]),
    ...commands,
  ].filter(([label]) =>
    label
      .toLowerCase()
      .replaceAll("\\", "/")
      .includes((parsed?.[1] ?? query).toLowerCase().replaceAll("\\", "/")),
  );
  function quick() {
    searchTask.current?.abort();
    hits([]);
    filter("");
    point(0);
    show(true);
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (palette || e.isComposing) return;
      const k = e.key.toLowerCase();
      if (e.altKey && k === "z") {
        e.preventDefault();
        setWrap(!wrap);
        return;
      }
      if (!e.ctrlKey && !e.metaKey) return;
      if ((e.target as Element)?.closest?.(".term") && k !== "`") return;
      const action: Record<string, () => void> = {
        s: () => run(() => save(e.shiftKey)),
        o: () => run(open),
        n: create,
        p: quick,
        b: () => panel(!side),
        g: () => gotoLine(view.current!),
        f: () =>
          e.shiftKey ? void searchFiles() : openSearchPanel(view.current!),
        "`": () => setBottom(bottom === "terminal" ? "" : "terminal"),
      };
      if (action[k]) {
        e.preventDefault();
        e.stopPropagation();
        action[k]();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  const syntax = useMemo(() => language(current.name).name, [current.name]);
  const pos = current.state.selection.main.head,
    line = current.state.doc.lineAt(pos);
  return (
    <div className={"shell studioCode " + (dark ? "night" : "day")}>
      <Header
        leading={
          <>
            <Icon
              label={t("切换侧栏", "Toggle Sidebar")}
              onClick={() => panel(!side)}
            >
              <PanelLeft />
            </Icon>
            <button className="quick" onClick={quick}>
              <Search />
              {base(root) || t("搜索文件和命令", "Search files & commands")}
              <kbd>Ctrl P</kbd>
            </button>
          </>
        }
      >
        <Icon label={t("打开文件", "Open File")} onClick={() => run(open)}>
          <FileDown />
        </Icon>
        <Icon
          label={t("保存", "Save")}
          disabled={saving}
          onClick={() => run(() => save())}
        >
          <Save />
        </Icon>
        <Icon
          label={t("切换主题", "Toggle Theme")}
          onClick={() => theme(!dark)}
        >
          {dark ? <Sun /> : <Moon />}
        </Icon>
        {canRun && (
          <Icon label={t("运行预览", "Run Preview")} onClick={play}>
            <Play color="#42bf8b" />
          </Icon>
        )}
        <Tools tools={more} />
      </Header>
      <div className="workspace fill">
        {side && (
          <aside className="explore scroll">
            <div className="line">
              <b className="fill">{t("资源管理器", "Explorer")}</b>
              <Icon label={t("新建文件", "New File")} onClick={create}>
                <FilePlus2 />
              </Icon>
              <Icon
                label={t("打开文件夹", "Open Folder")}
                onClick={() => run(directory)}
              >
                <FolderOpen />
              </Icon>
            </div>
            <h3>{t("已打开", "Open Editors")}</h3>
            {all.map((d) => (
              <button
                key={d.id}
                className="rowFile"
                aria-pressed={d === current}
                onClick={() => activate(d)}
              >
                <FileCode2 />
                {d.name}
                {dirty(d) ? " •" : ""}
              </button>
            ))}
            {root ? (
              <>
                <h3>{base(root)}</h3>
                {tree.map((r) => (
                  <button
                    className="rowFile"
                    title={r.path}
                    key={r.path}
                    style={{ paddingLeft: 8 + 12 * r.depth }}
                    onClick={() => run(() => visit(r))}
                  >
                    {r.dir ? (
                      <>
                        {expanded.includes(r.path) ? (
                          <ChevronDown />
                        ) : (
                          <ChevronRight />
                        )}
                        <Folder />
                      </>
                    ) : (
                      <FileCode2 />
                    )}
                    {base(r.path)}
                  </button>
                ))}
              </>
            ) : (
              <div className="openFolder">
                <FolderOpen />
                <p>
                  {t(
                    "打开本地项目，浏览文件与目录。",
                    "Open a local folder to browse files and directories.",
                  )}
                </p>
                <button onClick={() => run(directory)}>
                  {t("打开文件夹", "Open Folder")}
                </button>
              </div>
            )}
            <div className="shortcuts">
              <button onClick={quick}>
                <Command />
                {t("命令面板", "Command Palette")}
              </button>
              <button onClick={() => setBottom("terminal")}>
                <TerminalSquare />
                {t("集成终端", "Terminal")}
              </button>
            </div>
          </aside>
        )}
        <main className="editStack fill">
          <div className="docTabs">
            {all.map((d) => (
              <div key={d.id} className={d === current ? "activeDoc" : ""}>
                <button onClick={() => activate(d)} title={d.path || d.name}>
                  <FileCode2 />
                  {d.name}
                  {dirty(d) ? " •" : ""}
                </button>
                <Icon
                  label={t("关闭 ", "Close ") + d.name}
                  onClick={() => close(d)}
                >
                  <X />
                </Icon>
              </div>
            ))}
            <Icon label={t("新增标签", "New Tab")} onClick={create}>
              <Plus />
            </Icon>
          </div>
          <div className="crumb line">
            <Files />
            {root && isInside(current.path ?? "", root)
              ? current
                  .path!.slice(root.replace(/[\\/]+$/, "").length + 1)
                  .split(/[\\/]/)
                  .join("  /  ")
              : current.name}
            <span className="fill" />
            <Icon
              label={t("查找和替换", "Find and Replace")}
              onClick={() => openSearchPanel(view.current!)}
            >
              <Search />
            </Icon>
          </div>
          <div ref={host} className="editorHost fill" />
          {
            <section
              className="bottomPanel"
              style={bottom ? {} : { display: "none" }}
            >
              <div className="line">
                <button
                  aria-pressed={bottom === "terminal"}
                  onClick={() => setBottom("terminal")}
                >
                  {t("终端", "Terminal")}
                </button>
                <button
                  aria-pressed={bottom === "output"}
                  onClick={() => setBottom("output")}
                >
                  {t("输出", "Output")}
                </button>
                <span className="fill" />
                <Icon
                  label={t("关闭面板", "Close Panel")}
                  onClick={() => setBottom("")}
                >
                  <X />
                </Icon>
              </div>
              <div
                style={{
                  display: bottom === "terminal" ? "flex" : "none",
                  flex: 1,
                  minHeight: 0,
                }}
              >
                <ConsolePane cwd={root} />
              </div>
              {bottom === "output" && (
                <iframe
                  sandbox="allow-scripts"
                  title={t("运行结果", "Run Output")}
                  srcDoc={preview}
                />
              )}
            </section>
          }
        </main>
      </div>
      {conflict && (
        <div
          style={{
            position: "fixed",
            inset: "12%",
            zIndex: 1000,
            background: "#20232a",
            color: "white",
            padding: 16,
          }}
        >
          <h3>
            {conflict.doc.name} ·{" "}
            {t(
              "左侧是磁盘文件，右侧可合并编辑",
              "Disk on left, edit merged result on right",
            )}
          </h3>
          <textarea
            style={{ width: "49%", height: "65%" }}
            readOnly
            value={conflict.text}
          />
          <textarea
            style={{ width: "49%", height: "65%" }}
            value={conflict.mine}
            onChange={(e) => setConflict({ ...conflict, mine: e.target.value })}
          />
          <button
            onClick={() => {
              const d = conflict.doc;
              activate(d);
              view.current!.dispatch({
                changes: {
                  from: 0,
                  to: d.state.doc.length,
                  insert: conflict.mine,
                },
              });
              d.mtime = conflict.mtime;
              d.initial = make(d.name, conflict.text, true).initial;
              setConflict(undefined);
            }}
          >
            {t("采用右侧，稍后保存", "Apply right side, save later")}
          </button>
          <button onClick={() => setConflict(undefined)}>
            {t("取消", "Cancel")}
          </button>
        </div>
      )}
      <footer className="line">
        <button
          onClick={() =>
            searching ? searchTask.current?.abort() : void searchFiles()
          }
        >
          {searching ? t("停止搜索", "Stop search") : "Ctrl+Shift+F"}
        </button>
        <button onClick={() => setBottom(bottom ? "" : "terminal")}>
          <SquareTerminal />
          {t("面板", "Panel")}
        </button>
        {saving
          ? t("保存中…", "Saving…")
          : dirty(current)
            ? t("未保存", "Unsaved")
            : current.path || current.handle
              ? t("已保存", "Saved")
              : t("就绪", "Ready")}
        <span className="fill" />
        <button onClick={() => gotoLine(view.current!)}>
          {t(
            `行 ${line.number}，列 ${pos - line.from + 1}`,
            `Ln ${line.number}, Col ${pos - line.from + 1}`,
          )}
        </button>
        <span>{current.crlf ? "CRLF" : "LF"} · UTF-8</span>
        <button
          onClick={() => setWrap(!wrap)}
          aria-pressed={wrap}
          title={t("自动换行", "Word Wrap")}
        >
          <WrapText />
        </button>
        {syntax}
      </footer>
      {palette && (
        <Dialog
          title={t("文件与命令", "Files & Commands")}
          close={() => show(false)}
        >
          <input
            autoFocus
            placeholder={t("输入文件名或命令…", "Type a file name or command…")}
            value={query}
            onChange={(e) => {
              filter(e.target.value);
              point(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && options[index]) {
                show(false);
                options[index][1]();
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const i = Math.max(
                  0,
                  Math.min(
                    options.length - 1,
                    index + (e.key === "ArrowDown" ? 1 : -1),
                  ),
                );
                point(i);
                document
                  .querySelectorAll(".choices button")
                  [i]?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          {results.length > 0 && (
            <details>
              <summary>
                {t("替换预览", "Preview replacements")} · {results.length}
              </summary>
              <div className="line">
                <input
                  placeholder={t("替换为", "Replace with")}
                  value={replaceValue}
                  onChange={(e) => setReplace(e.target.value)}
                />
                <button
                  disabled={!marked.length || searching}
                  onClick={() => run(replaceChecked)}
                >
                  {t("应用到编辑器", "Apply to buffers")} ({marked.length})
                </button>
              </div>
              <div style={{ maxHeight: "25vh", overflow: "auto" }}>
                {results.map((m, i) => (
                  <label key={i} style={{ display: "block" }}>
                    <input
                      type="checkbox"
                      checked={marked.includes(i)}
                      onChange={(e) =>
                        mark(
                          e.target.checked
                            ? [...marked, i]
                            : marked.filter((n) => n !== i),
                        )
                      }
                    />
                    {base(m.row.path)}:{m.line} · <del>{searchValue}</del> →{" "}
                    <ins>{replaceValue}</ins> · {m.text}
                  </label>
                ))}
              </div>
            </details>
          )}
          <div className="choices scroll">
            {!options.length &&
              t("没有匹配的文件或命令", "No matching files or commands")}
            {options.map(([name, act, key], i) => (
              <button
                key={i}
                aria-pressed={index === i}
                onClick={() => {
                  show(false);
                  act();
                }}
              >
                {name}
                <span className="fill" />
                <kbd>{key}</kbd>
              </button>
            ))}
          </div>
        </Dialog>
      )}
    </div>
  );
}
mount("code", Code);