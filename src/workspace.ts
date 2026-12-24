import type { FileSelection, PathRef, Session } from "@websharp/sdk";

// Only a successful picker in the live session supplies authority.
const roots = new WeakMap<Session, Map<string, PathRef>>();

function pathKey(path: string) {
  // Normalize Windows drive letters and separators, never fold POSIX paths.
  if (/^[a-z]:/i.test(path))
    return path[0].toUpperCase() + path.slice(1).replaceAll("/", "\\");
  return path;
}

export function relativeTo(base: string, path: string): string | undefined {
  if (!base) return;
  const parent = pathKey(base);
  const target = pathKey(path);
  if (target === parent) return "";
  const sep = /^[a-z]:|^\\\\/i.test(parent) ? "\\" : "/";
  const prefix = parent.endsWith(sep) ? parent : parent + sep;
  if (!target.startsWith(prefix)) return;
  const parts = target.slice(prefix.length).split(sep);
  if (parts.some((part) => !part || part === ".." || part === ".")) return;
  return parts.join("/");
}

export async function pickPath(rt: Session, selection: FileSelection) {
  const { ref, displayPath } = await rt.fs.select(selection);
  let paths = roots.get(rt);
  if (!paths) roots.set(rt, (paths = new Map()));
  paths.set(pathKey(displayPath), ref);
  return displayPath;
}

export function pickedRef(rt: Session, path: string) {
  return roots.get(rt)?.get(pathKey(path));
}

export function workspaceRef(rt: Session, path: string): PathRef {
  let chosen: { ref: PathRef; length: number; child: string } | undefined;
  for (const [base, ref] of roots.get(rt) ?? []) {
    const child = relativeTo(base, path);
    if (child === "") return ref;
    if (child && (!chosen || base.length > chosen.length))
      chosen = { ref, length: base.length, child };
  }
  if (chosen) return rt.fs.child(chosen.ref, chosen.child);
  if (rt.initial.sandboxMode === "unsandboxed") return { root: "host", path };
  throw new Error("请重新选择文件或文件夹 / Select the file or folder again");
}
