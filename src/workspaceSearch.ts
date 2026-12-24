import type { FileEntry, PathRef, Session } from "@websharp/sdk";
import { L } from "./i18n";
import { workspaceRef } from "./workspace";

const ignored = new Set([".git", "node_modules", "target", "dist", "release"]);
const fileLimit = 512 * 1024;
const byteBudget = 32 * 1024 * 1024;
const entryBudget = 4000;
const maxHits = 80;

// Keep directory cursors, cancellation and file reads within the existing session.
export async function searchWorkspace(
  rt: Session,
  target: string,
  pattern: string,
  signal: AbortSignal,
  onStream?: (text: string) => void,
): Promise<string> {
  signal.throwIfAborted();
  const root = workspaceRef(rt, target);
  const first = await rt.fs.stat(root);
  const dirs: { ref: PathRef; path: string }[] = [];
  const hits: string[] = [];
  const sep = target.includes("\\") ? "\\" : "/";
  let bytes = 0,
    entries = 0,
    skipped = 0,
    limited = false;

  async function inspect(ref: PathRef, path: string, item: FileEntry) {
    signal.throwIfAborted();
    if (item.kind === "directory") {
      if (ref === root || !ignored.has(item.name)) dirs.push({ ref, path });
      return;
    }
    if (item.kind !== "file") return;
    const size = Number(item.size ?? fileLimit);
    if (!Number.isSafeInteger(size) || size < 0 || size > fileLimit) {
      skipped++;
      return;
    }
    if (size === 0) return;
    if (bytes + size > byteBudget) {
      limited = true;
      return;
    }
    bytes += size;
    const stream = await rt.fs.read(ref, { length: String(size), signal });
    const text = await new Response(stream).text();
    signal.throwIfAborted();
    if (text.includes("\0")) {
      skipped++;
      return;
    }
    const lines = text.split(/\r?\n/);
    const before = hits.length;
    for (let i = 0; i < lines.length; i++) {
      const at = lines[i].indexOf(pattern);
      if (at < 0) continue;
      const start = Math.max(0, at - 100);
      hits.push(
        path + ":" + (i + 1) + ": " + lines[i].slice(start, start + 300).trim(),
      );
      if (hits.length >= maxHits) {
        limited = true;
        break;
      }
    }
    if (hits.length !== before) onStream?.(hits.join("\n").slice(0, 32768));
  }

  await inspect(root, target, first);
  while (dirs.length && !limited) {
    const { ref, path } = dirs.pop()!;
    const prefix = path.endsWith(sep) ? path : path + sep;
    let cursor: string | undefined;
    do {
      signal.throwIfAborted();
      const page = await rt.fs.list(ref, { cursor, limit: 256 });
      for (const item of page.items) {
        if (++entries > entryBudget) limited = true;
        if (limited) break;
        await inspect(rt.fs.child(ref, item.name), prefix + item.name, item);
      }
      cursor = page.next;
    } while (cursor && !limited);
  }
  signal.throwIfAborted();
  const summary = hits.join("\n") || L("未找到匹配内容", "No matches found");
  return [
    summary.slice(0, 32768),
    skipped
      ? L("跳过大文件或二进制文件 ", "Large or binary files skipped: ") +
        skipped
      : "",
    limited || summary.length > 32768
      ? L(
          "已达到搜索上限，仅显示部分结果。",
          "Search limit reached. Results are partial.",
        )
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
