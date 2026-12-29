import { imageReferences, isolateImage } from "./mediaRefs";
import JSZip from "jszip";
import { useRef, useEffect } from "react";
import { tool, deliver, pick, asUrl } from "./actions";
import { L } from "./i18n";
import { readDoc } from "./docx";
type Entry = {
  name: string;
  file: File;
  handle?: FileSystemFileHandle;
  app: string;
};
type Link = { source: string; target: string; part: string; address?: string };
type Directory = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
};
type Win = Window & {
  showDirectoryPicker?: (o: { mode: string }) => Promise<Directory>;
  showOpenFilePicker?: (o: {
    multiple: true;
  }) => Promise<FileSystemFileHandle[]>;
};
const win = window as Win;
const split = (s: string) =>
  s
    .split(/\n|,/)
    .map((x) => x.trim())
    .filter(Boolean);
async function appFor(f: File) {
  if (/\.json$/i.test(f.name) && f.size < 16e6)
    try {
      const o = JSON.parse(await f.text());
      if (o.items && o.folders) return "prompts";
      if (o.artboard && o.shapes) return "illustrator";
    } catch {}
  return /\.pptx$/i.test(f.name)
    ? "ppt"
    : /\.docx$|\.txt$|\.html?$/i.test(f.name)
      ? "word"
      : /\.svg$|\.wai\.json$/i.test(f.name)
        ? "illustrator"
        : /\.pfilm$/i.test(f.name)
          ? "video"
          : "code";
}
async function png(file: File, width: number) {
  if (width < 1 || width > 8192) throw Error("Width 1–8192");
  const img = new Image();
  img.src = await asUrl(new Blob([file], { type: "image/svg+xml" }));
  await img.decode();
  const c = document.createElement("canvas");
  c.width = width;
  c.height = Math.max(
    1,
    Math.round((width * img.naturalHeight) / img.naturalWidth),
  );
  if (c.width * c.height > 40e6) throw Error("Image too large");
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise<Blob>((ok, no) =>
    c.toBlob((x) => (x ? ok(x) : no(Error("PNG failed")))),
  );
}
export function useHub(
  open: (file: File, h?: FileSystemFileHandle, app?: string) => Promise<void>,
) {
  const store = useRef<{ entries: Entry[]; links: Link[]; failures: string[] }>(
    { entries: [], links: [], failures: [] },
  ).current;
  useEffect(() => {
    const drag = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    async function drop(e: DragEvent) {
      if (
        !e.dataTransfer?.files.length ||
        document.querySelector("dialog[open]")
      )
        return;
      e.preventDefault();
      const files = Array.from(e.dataTransfer.files);
      if (
        new Set(files.map((x) => x.name)).size !== files.length ||
        files.length > 5000
      ) {
        alert("Duplicate names or too many files");
        return;
      }
      const entries = await Promise.all(
        files.map(async (file) => ({
          name: file.name,
          file,
          app: await appFor(file),
        })),
      );
      store.entries = entries;
      store.links = [];
      store.failures = [];
      window.dispatchEvent(
        new CustomEvent("studio-show-tool", {
          detail: {
            name: "launchMany",
            result: JSON.stringify(
              entries.map((e, i) => ({
                index: i + 1,
                name: e.name,
                app: e.app,
              })),
              null,
              2,
            ),
          },
        }),
      );
    }
    window.addEventListener("dragover", drag);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", drag);
      window.removeEventListener("drop", drop);
    };
  }, [store]);
  const files = () =>
    store.entries.map(({ name, app }, i) => ({ index: i + 1, name, app }));
  const manifest = () => ({ version: 1, files: files(), links: store.links });
  const get = (name: string) => {
    const row = store.entries.find((x) => x.name === name);
    if (!row) throw Error("Not found: " + name);
    return row;
  };
  const fresh = async (e: Entry) =>
    e.handle ? await e.handle.getFile() : e.file;
  const selected = (s: string) =>
    split(s).map((k) =>
      /^\d+$/.test(k) && store.entries[+k - 1] ? store.entries[+k - 1] : get(k),
    );
  return {
    project: tool(
      L("载入本地项目", "Load project"),
      L(
        "选择文件夹或一组文件。自动读取目录中的 websharp-project.json，跳过依赖与版本目录。",
        "Select a folder or files. A project manifest restores associations.",
      ),
      { folder: ["选择文件夹 / Folder", true] },
      async (a, signal) => {
        const entries: Entry[] = [];
        async function add(
          file: File,
          name: string,
          handle?: FileSystemFileHandle,
        ) {
          signal.throwIfAborted();
          if (
            entries.length >= 5000 ||
            name.startsWith("/") ||
            name.split("/").some((p) => p === "..")
          )
            throw Error("Invalid project path or > 5000 files");
          entries.push({ name, file, handle, app: await appFor(file) });
        }
        async function scan(dir: Directory, base = "") {
          for await (const child of dir.values()) {
            if ([".git", "node_modules", ".env", ".venv"].includes(child.name))
              continue;
            if (child.kind === "directory")
              await scan(child as Directory, base + child.name + "/");
            else {
              const h = child as FileSystemFileHandle;
              await add(await h.getFile(), base + h.name, h);
            }
          }
        }
        if (a.folder && win.showDirectoryPicker)
          await scan(await win.showDirectoryPicker({ mode: "readwrite" }));
        else if (!a.folder && win.showOpenFilePicker)
          for (const h of await win.showOpenFilePicker({ multiple: true }))
            await add(await h.getFile(), h.name, h);
        else
          for (const f of await pick("", true, a.folder)) {
            const path =
              f.webkitRelativePath?.split("/").slice(1).join("/") || f.name;
            if (!/(^|\/)(node_modules|\.git|\.env|\.venv)(\/|$)/.test(path))
              await add(f, path);
          }
        if (new Set(entries.map((x) => x.name)).size !== entries.length)
          throw Error("重复文件名，请选择根目录");
        const config = entries.find((e) => e.name === "websharp-project.json");
        const m = config ? JSON.parse(await config.file.text()) : {};
        if (config) entries.splice(entries.indexOf(config), 1);
        for (const e of entries) {
          const item = m.files?.find((x: Entry) => x.name === e.name);
          if (
            item &&
            ["word", "ppt", "code", "illustrator", "prompts", "video"].includes(
              item.app,
            )
          )
            e.app = item.app;
        }
        store.entries = entries;
        store.links = Array.isArray(m.links) ? m.links : [];
        store.failures = [];
        return {
          ...manifest(),
          missing: (m.files ?? [])
            .filter((q: Entry) => !entries.some((e) => e.name === q.name))
            .map((q: Entry) => q.name),
        };
      },
      "disk",
    ),
    launchMany: tool(
      L("打开方式", "Open with"),
      L(
        "每行一个文件编号，可加空格指定应用，如 1 code。留空查看清单。",
        "One file index per line, optionally followed by the app, e.g. 1 code.",
      ),
      { items: ["编号与应用 / Files", "", "multi"] },
      async (a, s) => {
        if (!a.items.trim()) return files();
        const results = [];
        for (const spec of split(a.items)) {
          s.throwIfAborted();
          try {
            const [id, app] = spec.split(/\s+/),
              e = selected(id)[0];
            if (app) {
              if (
                ![
                  "word",
                  "ppt",
                  "video",
                  "illustrator",
                  "prompts",
                  "code",
                ].includes(app)
              )
                throw Error("Unknown app");
              e.app = app;
            }
            await open(await fresh(e), e.handle, e.app);
            results.push([e.name, e.app, "opened"]);
          } catch (err) {
            results.push([spec, String(err)]);
          }
        }
        return results;
      },
      "disk",
    ),
    links: tool(
      L("更新关联图片", "Linked images"),
      L(
        "指定 Office 文件编号，留空部件名列出内嵌图片。输入同格式图片编号与部件路径后可登记或更新。",
        "List media in an Office file, link a same-format source or refresh one part.",
      ),
      {
        target: ["Office 文件编号", "1"],
        source: ["图片编号", ""],
        part: ["内部路径，如 ppt/media/image1.png", ""],
        address: ["可选，仅此页的关系地址 / Optional address", ""],
        write: ["写回此部件 / Write back", false],
      },
      async (a, s) => {
        const target = selected(a.target)[0],
          file = await fresh(target);
        if (!/\.(pptx|docx)$/i.test(file.name))
          throw Error("Choose DOCX or PPTX");
        const z = await JSZip.loadAsync(await file.arrayBuffer());
        const parts = Object.keys(z.files).filter((k) =>
          /^(ppt|word)\/media\/.+\.(png|jpe?g|svg)$/i.test(k),
        );
        if (!a.part)
          return {
            parts,
            addresses: (await imageReferences(z)).map(({ part, address }) => ({
              part,
              address,
            })),
            links: store.links,
          };
        const previous = store.links.find(
          (x) =>
            x.target === target.name &&
            x.part === a.part &&
            (x.address ?? "") === a.address,
        );
        const source = a.source
          ? selected(a.source)[0]
          : get(previous?.source ?? "");
        const ext = (p: string) =>
          p.toLowerCase().split(".").pop()?.replace("jpeg", "jpg");
        if (!parts.includes(a.part) || ext(source.name) !== ext(a.part))
          throw Error("Format mismatch");
        const link = {
          source: source.name,
          target: target.name,
          part: a.part,
          address: a.address,
        };
        const register = () => {
          store.links = [...store.links.filter((x) => x !== previous), link];
          return link;
        };
        if (!a.write) return register();
        if (
          !confirm(
            link.source +
              " → " +
              link.target +
              " / " +
              link.part +
              (a.address
                ? "\n" + a.address + " ?"
                : "\n所有共用此部件的位置将更新。继续？"),
          )
        )
          throw Error("Cancelled");
        if (a.address) link.part = await isolateImage(z, a.part, a.address);
        z.file(link.part, await (await fresh(source)).arrayBuffer());
        const out = await z.generateAsync({ type: "blob" });
        if (!target.handle) return deliver(out, "linked-" + file.name);
        if ((await fresh(target)).lastModified !== file.lastModified)
          throw Error("External edit");
        const w = await target.handle.createWritable();
        try {
          await w.write(out);
          s.throwIfAborted();
          await w.close();
        } catch (e) {
          await w.abort().catch(() => {});
          throw e;
        }
        return { status: "saved", ...register() };
      },
      "disk",
    ),
    packageProject: tool(
      L("项目清单与打包", "Package project"),
      L(
        "导出的清单与项目放在同一目录即可重新关联。打包会包含所有未排除文件。",
        "Place the manifest at the project root. ZIP includes every non-excluded file.",
      ),
      { zip: ["打包 ZIP", false], exclude: ["排除文件编号", ""] },
      async (a, s) => {
        if (!store.entries.length) throw Error("Load a project first");
        const excluded = selected(a.exclude),
          z = new JSZip(),
          m = manifest();
        m.files = m.files.filter((f) => !excluded.includes(get(f.name)));
        const missing = m.links.filter(
          (l) =>
            ![l.source, l.target].every((n) =>
              m.files.some((f) => f.name === n),
            ),
        );
        if (missing.length)
          throw Error("Missing links " + JSON.stringify(missing));
        const file = "websharp-project.json",
          data = JSON.stringify(m, null, 2);
        if (!a.zip) return deliver(new Blob([data]), file);
        if (!confirm("ZIP · " + m.files.length + " files?"))
          throw Error("Cancelled");
        for (const f of m.files) {
          s.throwIfAborted();
          z.file(f.name, await (await fresh(get(f.name))).arrayBuffer());
        }
        z.file(file, data);
        return deliver(
          await z.generateAsync({ type: "blob" }),
          "WebSharp-Project.zip",
        );
      },
      "disk",
    ),
    batchExport: tool(
      L("批量转换", "Batch export"),
      L(
        "SVG 转 PNG、DOCX 转 HTML。先查看文件对应关系，再导出 ZIP。",
        "Preview SVG to PNG and DOCX to HTML, then export ZIP.",
      ),
      {
        ids: ["编号（默认全部）", ""],
        width: ["PNG width", 1200],
        skip: ["跳过已有输出 / Skip existing", true],
        op: ["操作", "preview", ["preview", "export", "retry"]],
      },
      async (a, s) => {
        const rows =
          a.op === "retry"
            ? store.failures.map(get)
            : a.ids
              ? selected(a.ids)
              : store.entries.filter((e) => /\.(docx|svg)$/i.test(e.name));
        const all = rows.map((e) => {
          const output = e.name
            .replace(/\.docx$/i, ".html")
            .replace(/\.svg$/i, ".png");
          return {
            input: e.name,
            output,
            exists: store.entries.some((x) => x.name === output),
          };
        });
        const tasks = all.filter((v) => !a.skip || !v.exists);
        if (
          tasks.some((q) => q.input === q.output) ||
          new Set(tasks.map((x) => x.output)).size !== tasks.length
        )
          throw Error("Invalid or duplicate outputs");
        if (a.op === "preview")
          return all.map((v) => ({ ...v, skipped: a.skip && v.exists }));
        store.failures = [];
        const z = new JSZip();
        for (const task of tasks) {
          s.throwIfAborted();
          try {
            const file = await fresh(get(task.input));
            z.file(
              task.output,
              task.output.endsWith(".png")
                ? await (await png(file, a.width)).arrayBuffer()
                : "<!doctype html><meta charset=utf-8>" + (await readDoc(file)),
            );
          } catch {
            store.failures.push(task.input);
          }
        }
        if (Object.keys(z.files).length)
          deliver(await z.generateAsync({ type: "blob" }), "Exports.zip");
        return {
          converted: Object.keys(z.files).filter((n) => !n.endsWith("/")),
          failed: store.failures,
        };
      },
      "disk",
    ),
  };
}
