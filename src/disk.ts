import { audit, outcome } from "./privacyControl";
import { useEffect } from "react";
import { writeOriginal, type NativeTarget } from "./nativeSave";
import type { Session } from "@websharp/sdk";
import { action } from "./studioBridge";
import { choose } from "./common";
import { useRef, useState } from "react";
import { download, errorText, useApp } from "./common";
import { L, useLang } from "./i18n";
const picker = window as Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
    excludeAcceptAllOption: boolean;
  }) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (options: {
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle[]>;
};

export type Target =
  | {
      handle: FileSystemFileHandle;
      modified: number;
    }
  | NativeTarget;
type Open = (file: File, target?: Target) => Promise<void>;

export function useDisk<T>(
  data: T,
  suggestedName: string,
  exts: string[],
  encode: (data: T, name: string, original?: File) => Promise<Blob>,
  hotkey = true,
) {
  const types = [
    {
      description: exts.join(" "),
      accept: { "application/octet-stream": exts },
    },
  ];
  const sourceFile = useRef<File | undefined>(undefined);
  const valid = (s: string) => exts.some((x) => s.toLowerCase().endsWith(x));
  const defaultName = () =>
    sourceFile.current?.name ??
    suggestedName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_");
  const currentSession = useRef<Session | undefined>(undefined);
  const { notice, rt } = useApp();
  currentSession.current = rt;
  const { t } = useLang();
  const target = useRef<Target | null>(null),
    busy = useRef(false);
  const [saved, mark] = useState<T | null>(null);
  const [state, setState] = useState<"saving" | "error" | "idle">("idle");
  const [downloaded, sent] = useState<T | null>(null);
  function bind(data?: T, source?: Target, original?: File) {
    if (busy.current) {
      notice(
        L(
          "正在保存，请稍后再切换文稿",
          "Saving in progress. Wait before switching files.",
        ),
      );
      return false;
    }
    sourceFile.current = original;
    target.current = source ?? null;
    mark(data ?? null);
    sent(null);
    setState("idle");
    return true;
  }
  async function save(as = false, signal?: AbortSignal) {
    if (busy.current) {
      if (signal) throw Error("Busy");
      return;
    }
    const deck = data;
    signal?.throwIfAborted();
    const previous = target.current;
    if (!as && previous && "session" in previous && previous.session !== rt) {
      const message = L(
        "文件授权已失效，请重新打开或另存",
        "File session expired. Reopen or Save As.",
      );
      setState("error");
      notice(message);
      if (signal) throw Error(message);
      return;
    }
    if (!as && previous && deck === saved) {
      notice(L("文件已是最新版本", "File is already up to date"));
      return { status: "unchanged" };
    }
    busy.current = true;
    setState("saving");
    try {
      const destination = as ? null : previous;
      const conflict = L(
        "磁盘文件已变更，请用 Ctrl+Shift+S 另存副本",
        "File changed on disk; use Ctrl+Shift+S to Save As",
      );
      if (destination && "path" in destination) {
        if (!rt || destination.session !== rt)
          throw Error(
            L("请重新连接 Web#，或另存副本", "Reconnect Web# or Save As"),
          );
        const blob = await encode(deck, destination.path, sourceFile.current);
        target.current = await writeOriginal(
          destination,
          blob,
          () => currentSession.current,
          conflict,
          signal,
        );
      } else {
        let handle = destination?.handle;
        if (!handle) {
          if (!picker.showSaveFilePicker) {
            const file = await encode(deck, defaultName(), sourceFile.current);
            signal?.throwIfAborted();
            download(file, defaultName());
            sent(deck);
            setState("idle");
            notice(
              L(
                "已请求下载，请在浏览器下载列表确认",
                "File download requested; check your browser downloads",
              ),
            );
            audit("save", "download_requested", !!signal);
            return { status: "download_requested" };
          }
          handle = await picker.showSaveFilePicker({
            suggestedName: defaultName(),
            types,
            excludeAcceptAllOption: true,
          });
          if (!valid(handle.name)) throw Error(exts.join(" / "));
        }
        const permission = (
          handle as FileSystemFileHandle & {
            requestPermission?: (o: {
              mode: "readwrite";
            }) => Promise<PermissionState>;
          }
        ).requestPermission;
        if (
          permission &&
          (await permission.call(handle, { mode: "readwrite" })) !== "granted"
        )
          throw Error(
            L(
              "没有文件写入权限，请允许写入或另存副本",
              "Write permission denied; grant access or Save As",
            ),
          );
        const blob = await encode(deck, handle.name, sourceFile.current);
        if (
          destination &&
          (await handle.getFile()).lastModified !== destination.modified
        )
          throw Error(conflict);
        signal?.throwIfAborted();
        const stream = await handle.createWritable();
        try {
          await stream.write(blob);
          signal?.throwIfAborted();
          await stream.close();
        } catch (e) {
          await stream.abort().catch(() => {});
          throw e;
        }
        const file = await handle.getFile();
        target.current = { handle, modified: file.lastModified };
        sourceFile.current = file;
      }
      mark(deck);
      sent(null);
      setState("idle");
      audit("save", "saved", !!signal);
      return { status: "saved" };
    } catch (e) {
      audit("save", outcome(e), !!signal);
      if (e instanceof DOMException && e.name === "AbortError")
        setState("idle");
      else {
        setState("error");
        notice(L("保存失败 · ", "Save failed · ") + errorText(e));
      }
      if (signal) throw e;
    } finally {
      busy.current = false;
    }
  }
  useEffect(() => {
    if (!hotkey) return;
    const key = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        e.key.toLowerCase() === "s"
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) void save(e.shiftKey);
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  const deck = data;
  const statusKey =
    state === "saving"
      ? "saving"
      : state === "error"
        ? "error"
        : saved === deck
          ? "saved"
          : downloaded === deck
            ? "downloaded"
            : saved
              ? "modified"
              : "unsaved";
  const status =
    statusKey === "saving"
      ? t("保存中…", "Saving…")
      : statusKey === "error"
        ? t("保存失败", "Save Failed")
        : statusKey === "saved"
          ? t("已保存", "Saved")
          : statusKey === "downloaded"
            ? t("已请求下载", "Download Requested")
            : statusKey === "modified"
              ? t("有更改", "Modified")
              : t("未保存", "Unsaved");
  return {
    save,
    bind,
    status,
    statusKey,
    filename:
      target.current &&
      ("path" in target.current
        ? target.current.path
        : target.current.handle.name),
    pickNative: rt
      ? async (open: Open) => {
          const { ref, displayPath: path } = await rt.fs.select({
            kind: "file",
            access: "readwrite",
          });
          if (!valid(path)) throw Error(exts.join(" / "));
          const { modifiedAt } = await rt.fs.stat(ref);
          const blob = await new Response(await rt.fs.read(ref)).blob();
          if (currentSession.current !== rt) throw Error("Session changed");
          await open(new File([blob], path.split(/[\\/]/).pop()!), {
            ref,
            path,
            session: rt,
            modified: modifiedAt,
          });
        }
      : undefined,
    pick: async (open: Open) => {
      if (picker.showOpenFilePicker) {
        const [handle] = await picker.showOpenFilePicker({ types });
        if (!handle) return;
        const file = await handle.getFile();
        if (!valid(file.name)) throw Error(exts.join(" / "));
        await open(file, { handle, modified: file.lastModified });
      } else {
        const [f] = await choose(exts.join(","));
        if (f) await open(f);
      }
    },
    agentSave: (signal: AbortSignal) => save(false, signal),
  };
}

export function openAction(
  disk: {
    pick: (open: Open) => Promise<void>;
    pickNative?: (open: Open) => Promise<void>;
  },
  open: Open,
) {
  return action(
    "Show local file picker. native=true uses Web# when available.",
    async (a, signal) => {
      if (a.file instanceof File) {
        const handle =
          typeof FileSystemFileHandle !== "undefined" &&
          a.handle instanceof FileSystemFileHandle
            ? a.handle
            : undefined;
        const f = handle ? await handle.getFile() : a.file;
        signal.throwIfAborted();
        await open(
          f,
          handle ? { handle, modified: f.lastModified } : undefined,
        );
        return "Opened";
      }
      const pick =
        a.native === false ? disk.pick : (disk.pickNative ?? disk.pick);
      let loaded = false;
      await pick(async (f, t) => {
        signal.throwIfAborted();
        await open(f, t);
        loaded = true;
      });
      if (!loaded) throw Error("Cancelled");
      return "Inspect the current document";
    },
    "disk",
  );
}
