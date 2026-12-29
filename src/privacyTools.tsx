import { createRoot } from "react-dom/client";
import { get, keys, set, update } from "idb-keyval";
import JSZip from "jszip";
import { Tools, tool, pick, deliver } from "./actions";
import { auditKey, controlChannel, events, reviewKey } from "./privacyControl";
import { unpack, type Film } from "./film";
import { L } from "./i18n";

function bytes(x: unknown): number {
  if (x instanceof Blob) return x.size;
  if (x instanceof ArrayBuffer) return x.byteLength;
  if (x && typeof x === "object")
    return Object.values(x).reduce((n, v) => n + bytes(v), 0);
  return typeof x === "string" ? new Blob([x]).size : 8;
}
async function parse(file: File) {
  if (/\.pfilm$/i.test(file.name)) {
    const data = await unpack(file);
    for (const a of data.assets)
      if ((!a.file && a.art === undefined) || a.missing)
        throw Error("Missing media · " + a.name);
    return { app: "video", data };
  }
  const value = JSON.parse(await file.text(), (k, v) => {
    if (k === "bytes" && Array.isArray(v?.bytes)) {
      if (
        !v.bytes.every((n: number) => Number.isInteger(n) && n >= 0 && n < 256)
      )
        throw Error("Invalid byte");
      return Uint8Array.from(v.bytes).buffer;
    }
    return v;
  });
  if (value.format === "StudioDraft" && value.version !== 1)
    throw Error("Unsupported draft version");
  const data = value.format === "StudioDraft" ? value.data : value;
  const app =
    typeof data.html === "string" && typeof data.title === "string"
      ? "word"
      : Array.isArray(data.slides) &&
          data.slides.length &&
          data.slides.every((s: any) => Array.isArray(s.items))
        ? "ppt"
        : Array.isArray(data.layers) &&
            data.layers.length &&
            Array.isArray(data.shapes) &&
            data.artboard
          ? "illustrator"
          : Array.isArray(data.items) && Array.isArray(data.folders)
            ? "prompts"
            : Array.isArray(data) &&
                data.length &&
                data.every(
                  (t) => typeof t.id === "string" && Array.isArray(t.messages),
                )
              ? "agent"
              : "";
  if (!app || (value.format === "StudioDraft" && app !== value.app))
    throw Error("Invalid draft type");
  if (data.source && (app === "ppt" || app === "word")) {
    const file = app === "ppt" ? "ppt/presentation.xml" : "word/document.xml";
    if (!(data.source.bytes instanceof ArrayBuffer))
      throw Error("Missing source.bytes");
    const zip = await JSZip.loadAsync(data.source.bytes, { checkCRC32: true });
    if (
      !zip.file(file) ||
      !(app === "ppt"
        ? Array.isArray(data.source.pages)
        : typeof data.source.html === "string")
    )
      throw Error("Invalid source · " + file);
  }
  return { app, data };
}
const cacheSize = (f: Film) =>
  f.assets?.reduce((n, a) => n + (a.proxy?.size ?? 0), 0) ?? 0;
export function mountPrivacy(el: HTMLElement, refresh: () => Promise<void>) {
  const tools = {
    restore: tool(
      L("恢复备份", "Restore backup"),
      L(
        "校验 JSON 或 PFilm 后创建独立副本。只恢复可信备份，不继承文件授权。",
        "Validate a trusted JSON or PFilm backup. Creates a separate copy without file permissions.",
      ),
      {},
      async (_, s) => {
        const [file] = await pick(".json,.pfilm");
        const { app, data } = await parse(file);
        s.throwIfAborted();
        if (
          !confirm(
            app +
              " · " +
              file.name +
              " · " +
              bytes(data) +
              " B\n" +
              L("恢复到新草稿？", "Restore as new draft?"),
          )
        )
          return "Cancelled";
        const id = crypto.randomUUID();
        await set("studio." + app + ".1." + id, data);
        await refresh();
        return app + ".html#draft=" + id;
      },
    ),
    storage: tool(
      L("本地占用", "Storage"),
      L(
        "留空查看估算字节。输入下方的完整视频草稿编号，可仅清理代理。请先关掉编辑它的标签页。",
        "Leave empty to estimate bytes. Close the video editor before clearing proxies by draft key.",
      ),
      { key: ["Video draft key", ""] },
      async ({ key }) => {
        if (key) {
          if (!/^studio\.video\.1(?:\.[\da-f-]{36})?$/.test(key))
            throw Error("Check draft key");
          const draft = await get<Film>(key);
          if (!draft || !cacheSize(draft)) throw Error("No proxy media");
          if (
            confirm(
              L("清除代理缓存？", "Clear proxies?") +
                " " +
                cacheSize(draft) +
                " B",
            )
          )
            await update<Film | undefined>(
              key,
              (f) =>
                f && {
                  ...f,
                  assets: f.assets.map((a) => ({ ...a, proxy: undefined })),
                },
            );
        }
        const drafts = [];
        for (const k of await keys())
          if (
            typeof k === "string" &&
            /^studio\.(word|ppt|agent|video|illustrator|prompts)\.1(\.|$)/.test(
              k,
            )
          ) {
            const v = await get(k);
            if (v)
              drafts.push({
                key: k,
                bytes: bytes(v),
                proxies: cacheSize(v),
                media: k.includes(".video.")
                  ? v.assets.reduce(
                      (n: number, a: any) => n + (a.file?.size ?? 0),
                      0,
                    )
                  : 0,
              });
          }
        return {
          origin: await navigator.storage?.estimate(),
          drafts: drafts.sort((a, b) => b.bytes - a.bytes),
        };
      },
    ),
    connections: tool(
      L("已配对页面", "Connected tabs"),
      L(
        "留空列出同源连接。输入编号可单独断开，取消等待中的操作。",
        "Leave empty to list peers. Enter a connection ID to disconnect one tab.",
      ),
      { id: ["Connection ID", ""] },
      async ({ id }) => {
        const channel = new BroadcastChannel(controlChannel),
          peers: unknown[] = [];
        try {
          channel.onmessage = (e) => {
            if (e.data?.connected) peers.push(e.data.connected);
          };
          if (id && confirm(L("断开连接？", "Disconnect?") + " " + id)) {
            channel.postMessage({ revoke: id });
            await new Promise((r) => setTimeout(r, 100));
          }
          channel.postMessage({ query: true });
          await new Promise((r) => setTimeout(r, 420));
          return peers;
        } finally {
          channel.close();
        }
      },
    ),
    review: tool(
      L("模型发送前检查", "Model review"),
      L(
        "为同源 Agent 开启逐次请求预览，单独排除正文、附件和工具输出。",
        "Review each Agent model request on this origin. Exclude content, attachments or tool output.",
      ),
      { mode: ["Mode", "status", ["status", "on", "off"]] },
      ({ mode }) => {
        if (mode !== "status") localStorage.setItem(reviewKey, mode);
        return localStorage.getItem(reviewKey) || "off";
      },
    ),
    history: tool(
      L("本地操作记录", "Local activity"),
      L(
        "最近 250 条 Studio 命令及保存结果，不记正文与文件名。",
        "Last 250 Studio commands and save outcomes. No file names or document contents.",
      ),
      {
        days: ["Days", 7],
        op: ["Action", "view", ["view", "export", "clear"]],
      },
      ({ days, op }) => {
        if (days <= 0) throw Error("Days > 0");
        const start = Date.now() - days * 86400000,
          rows = events().filter((x) => Date.parse(x.time) >= start);
        if (op === "export")
          return deliver(
            new Blob([JSON.stringify(rows, null, 2)]),
            "studio-events.json",
          );
        if (
          op === "clear" &&
          confirm(L("清除记录？", "Clear entries?") + " " + rows.length)
        ) {
          localStorage.setItem(
            auditKey,
            JSON.stringify(events().filter((x) => Date.parse(x.time) < start)),
          );
          return "Cleared";
        }
        return rows.reverse();
      },
    ),
  };
  createRoot(el).render(
    <Tools tools={tools} label={L("数据与权限", "Data & access")} />,
  );
}
