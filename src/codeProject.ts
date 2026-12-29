import ts from "typescript";
import { asUrl } from "./actions";
import type { Session } from "@websharp/sdk";
import { workspaceRef } from "./workspace";
export async function projectPage(
  entry: string,
  read: (name: string) => Promise<Blob>,
) {
  function local(base: string, s: string) {
    const parts = s.startsWith("/") ? [] : base.split("/").slice(0, -1);
    for (const name of decodeURIComponent(s.split(/[?#]/)[0]).split("/")) {
      if (!name || name === ".") continue;
      if (name === "..") {
        if (!parts.length) throw Error("Outside project: " + s);
        parts.pop();
      } else if (/[:\\\0]/.test(name)) throw Error("External resource: " + s);
      else parts.push(name);
    }
    return parts.join("/");
  }
  const text = async (file: string) => (await read(file)).text();
  const imports: Record<string, string> = Object.create(null);
  async function moduleJS(path: string, src: string) {
    const refs = ts.preProcessFile(src, true, true).importedFiles;
    for (const ref of [...refs].reverse()) {
      if (!/^[./]/.test(ref.fileName))
        throw Error("Only relative modules: " + ref.fileName);
      const file = local(path, ref.fileName),
        key = "@project/" + encodeURIComponent(file);
      if (!(key in imports)) {
        imports[key] = "";
        const content = await moduleJS(file, await text(file));
        imports[key] = await asUrl(
          new Blob([content], { type: "text/javascript" }),
        );
      }
      src =
        src.slice(0, ref.pos + 1) +
        key +
        src.slice(ref.pos + 1 + ref.fileName.length);
    }
    return src;
  }
  async function asset(base: string, name: string) {
    if (name.startsWith("data:") || name.startsWith("#")) return name;
    const file = local(base, name);
    const mime: Record<string, string> = {
      png: "image/png",
      jpeg: "image/jpeg",
      jpg: "image/jpeg",
      svg: "image/svg+xml",
      gif: "image/gif",
      webp: "image/webp",
      woff2: "font/woff2",
    };
    const type = mime[file.split(".").pop()!.toLowerCase()];
    if (!type) throw Error("Unsupported asset " + file);
    return asUrl(new Blob([await read(file)], { type }));
  }
  async function css(file: string, src: string) {
    for (const m of [
      ...src.matchAll(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/g),
    ].reverse()) {
      src =
        src.slice(0, m.index) +
        'url("' +
        (await asset(file, m[1])) +
        '")' +
        src.slice(m.index! + m[0].length);
    }
    return src;
  }
  const doc = new DOMParser().parseFromString(await text(entry), "text/html");
  doc
    .querySelectorAll(
      "base,iframe,object,embed,meta[http-equiv],link:not([rel=stylesheet])",
    )
    .forEach((x) => x.remove());
  for (const n of doc.querySelectorAll<HTMLLinkElement>(
    "link[rel=stylesheet]",
  )) {
    const file = local(entry, n.getAttribute("href")!);
    const style = doc.createElement("style");
    style.textContent = await css(file, await text(file));
    n.replaceWith(style);
  }
  for (const im of doc.querySelectorAll("img[src]"))
    im.setAttribute("src", await asset(entry, im.getAttribute("src")!));
  for (const n of doc.querySelectorAll("script")) {
    const name = n.getAttribute("src"),
      file = name ? local(entry, name) : entry;
    const value = name ? await text(file) : n.textContent || "";
    n.removeAttribute("src");
    n.textContent = (
      n.type === "module" ? await moduleJS(file, value) : value
    ).replace(/<\/script/gi, "<\\/script");
  }
  const map = doc.createElement("script");
  map.type = "importmap";
  map.textContent = JSON.stringify({ imports });
  doc.head.prepend(map);
  return (
    "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'\">" +
    doc.documentElement.outerHTML
  );
}
export function languageTools(
  files: Map<string, string>,
  path: string,
  pos: number,
  op: string,
  name: string,
) {
  const names = [...files.keys()];
  const host: ts.LanguageServiceHost = {
    getScriptFileNames: () => names,
    getScriptVersion: () => "1",
    getScriptSnapshot: (p) =>
      files.has(p) ? ts.ScriptSnapshot.fromString(files.get(p)!) : undefined,
    getCompilationSettings: () => ({
      allowJs: true,
      checkJs: true,
      noLib: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.Preserve,
    }),
    getCurrentDirectory: () => "/",
    getDefaultLibFileName: () => "lib.d.ts",
    fileExists: (f) => files.has(f),
    readFile: (f) => files.get(f),
    readDirectory: () => names,
  };
  const service = ts.createLanguageService(host);
  try {
    if (op === "diagnostics")
      return [
        ...service.getSyntacticDiagnostics(path),
        ...service.getSemanticDiagnostics(path),
      ]
        .filter((d) => ![2584, 2304].includes(d.code))
        .map((d) => ({
          file: path,
          offset: d.start,
          message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
        }));
    if (op === "rename" && !/^[$_a-zA-Z][\w$]*$/.test(name))
      throw Error("Invalid identifier");
    const found =
      op === "rename"
        ? service.findRenameLocations(path, pos, false, false, {
            providePrefixAndSuffixTextForRename: true,
          })
        : op === "definition"
          ? service.getDefinitionAtPosition(path, pos)
          : service.getReferencesAtPosition(path, pos);
    return (found ?? []).map((f) => ({
      file: f.fileName,
      offset: f.textSpan.start,
      length: f.textSpan.length,
      text:
        (("prefixText" in f && f.prefixText) || "") +
        name +
        (("suffixText" in f && f.suffixText) || ""),
    }));
  } finally {
    service.dispose();
  }
}
export async function execute(
  rt: Session | undefined,
  root: string,
  program: "git" | "npm",
  args: string[],
  signal: AbortSignal,
  input?: string,
) {
  if (!rt || !root) throw Error("Open a Web# workspace");
  signal.throwIfAborted();
  if (
    !confirm(
      root +
        "\n" +
        program +
        " " +
        args.join(" ") +
        (input ? "\n" + input : "") +
        "\n允许执行本地任务？ / Run locally?",
    )
  )
    throw Error("Cancelled");
  const job = await rt.proc.start(
    {
      executable: program,
      args,
      stdin: input ? "pipe" : "closed",
      cwd: workspaceRef(rt, root),
      lifetime: "session",
      timeoutMs: 120000,
    },
    { signal },
  );
  const stop = () => void job.stop({ force: true }).catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  try {
    if (input) {
      const w = (await job.openStdin(signal)).getWriter();
      try {
        await w.write(new TextEncoder().encode(input));
        await w.close();
      } catch (e) {
        stop();
        throw e;
      }
    }
    const decoder = new TextDecoder();
    let log = "";
    for await (const e of job.output({ follow: true, signal }))
      log = (log + decoder.decode(e.bytes, { stream: true })).slice(-60000);
    const info = await job.wait({ signal });
    return {
      status: info.exitCode === 0 ? "passed" : "failed",
      exit: info.exitCode,
      log,
      locations: [...log.matchAll(/([^\s()]+\.[jt]sx?):(\d+):(\d+)/g)].map(
        (x) => x[0],
      ),
    };
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

import { structuredPatch, applyPatch } from "diff";
export function partialText(
  base: string,
  edited: string,
  selected: string,
  revert = false,
) {
  const patch = structuredPatch("source", "source", base, edited);
  const ids = selected.split(",").map(Number);
  if (ids.some((n) => !Number.isInteger(n) || n < 1 || n > patch.hunks.length))
    throw Error("Invalid hunk number");
  const next = applyPatch(base, {
    ...patch,
    hunks: patch.hunks.filter((_, i) => ids.includes(i + 1) !== revert),
  });
  if (next === false) throw Error("Conflict in patch");
  return next;
}
export function gitPatch(diff: string, index: number) {
  const [head, ...hunks] = diff.split(/(?=^@@ -)/m);
  if (
    !Number.isInteger(index) ||
    !hunks[index - 1] ||
    !head.startsWith("diff --git ") ||
    diff.split(/^diff --git /m).length !== 2 ||
    /^(?:new|deleted) file mode/m.test(head) ||
    diff.includes("\ufffd")
  )
    throw Error("Select one tracked text file and a valid hunk");
  return head + hunks[index - 1];
}
