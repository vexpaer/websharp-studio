// Studio commands run in the document's own renderer. No DOM selectors or host paths.
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { L } from "./i18n";
import { catalog } from "./studioTools";
export type StudioApp = (typeof catalog)[number];
export type Args = Record<string, unknown>;
export const str = (x: unknown, max = 100000) => {
  if (typeof x !== "string" || x.length > max)
    throw Error("Invalid or missing text");
  return x;
};
export function num(x: unknown, min = -100000, max = 100000) {
  if (typeof x !== "number" || !Number.isFinite(x) || x < min || x > max)
    throw Error("Number out of range");
  return x;
}
export function obj(x: unknown): Args {
  if (!x || typeof x !== "object" || Array.isArray(x))
    throw Error("Expected object");
  return x as Args;
}
export const colour = (x: unknown) => {
  if (typeof x !== "string" || !/^#[0-9a-f]{6}$/i.test(x))
    throw Error("Use #rrggbb");
  return x;
};
export const id = () => crypto.randomUUID();
type Effect = "view" | "edit" | "disk" | "control";
export const action = (
  help: string,
  run: (a: Args, signal: AbortSignal) => unknown,
  effect: Effect = "edit",
) => ({ help, run, effect });
type Adapter = {
  key: unknown;
  version: unknown;
  read: (a: Args) => unknown;
  commands?: Record<string, ReturnType<typeof action>>;
  save?: (signal: AbortSignal) => Promise<unknown>;
  ready?: boolean;
  scope?: unknown;
};
type Target = {
  app: StudioApp;
  tab: string;
  document: string;
  revision: number;
};
type Request = {
  action: "inspect" | "invoke" | "save" | "describe";
  target?: Target;
  command?: string;
  input?: Args;
};
type Receiver = (request: Request, signal?: AbortSignal) => Promise<unknown>;
declare global {
  interface Window {
    websharpStudio?: { request: Receiver };
    studioClient?: typeof client;
  }
}
const tag = "websharp.studio.v1";
// file: URLs have opaque origins. Carry a one-use launch receipt only in the
// sessionStorage for the new tab or its embedded fallback. Never take policy
// from model arguments, the URL, a pairing token or a remote message alone.
const launchKey = tag + ".launch.";
function takeLaunch(nonce: string) {
  try {
    const key = launchKey + nonce;
    const value = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    return value === location.href;
  } catch {
    return false;
  }
}
type InlineTab = (app: StudioApp, url: string) => Window;
function launchReceipt(url: URL, nonce: string, autoConnect: boolean) {
  const key = launchKey + nonce;
  if (autoConnect && url.protocol === "file:") {
    try {
      sessionStorage.setItem(key, url.href);
      return () => sessionStorage.removeItem(key);
    } catch {
      // Storage is unavailable. Keep the local confirmation.
    }
  }
  return () => {};
}
function err(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
function promptBar(
  message: string,
  onAction: () => void,
  label: string,
  cancel?: () => void,
) {
  const el = document.createElement("div");
  el.dataset.studio = "bar";
  el.setAttribute("role", "status");
  el.style.cssText =
    "position:fixed;left:50%;bottom:40px;transform:translateX(-50%);z-index:2147483630;max-width:96vw;display:flex;align-items:center;gap:10px;padding:7px 10px 7px 14px;border-radius:14px;background:#202634;color:white;font:13px system-ui;box-shadow:0 4px 20px #00142c36;";
  const title = document.createElement("span");
  title.textContent = message;
  el.append(title);
  function add(text: string, f: () => void) {
    const b = document.createElement("button");
    b.textContent = text;
    b.style.cssText =
      "border:0;border-radius:8px;color:#14213a;background:#d7e9ff;padding:5px 9px;cursor:pointer;white-space:nowrap;font:13px system-ui";
    b.onclick = f;
    el.append(b);
    return b;
  }
  const btn = add(label, onAction);
  if (cancel) add(L("取消", "Cancel"), cancel);
  document.body.append(el);
  return { el, btn, title, add };
}
export function gesture<T>(
  msg: string,
  run: () => Promise<T>,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const close = () => {
      p.el.remove();
      signal.removeEventListener("abort", cancel);
    };
    const cancel = () => {
      close();
      reject(Error("Cancelled"));
    };
    const p = promptBar(
      msg,
      () => {
        close();
        try {
          resolve(run());
        } catch (e) {
          reject(e);
        }
      },
      L("继续", "Continue"),
      cancel,
    );
    p.el.style.bottom = "94px";
    signal.addEventListener("abort", cancel, { once: true });
  });
}
// Pairing belongs to the tab. The floating controls belong to work in progress.
type Connection = { disconnect: () => void; resume?: () => void };
let connection: Connection | undefined;
export const getConnection = () => connection;
export function onConnectionChange(notify: () => void) {
  window.addEventListener("studio-connection", notify);
  return () => window.removeEventListener("studio-connection", notify);
}
export function useStudioConnection() {
  return useSyncExternalStore(onConnectionChange, getConnection);
}
function setConnection(next?: Connection) {
  if (connection === next) return;
  connection = next;
  window.dispatchEvent(new Event("studio-connection"));
}
export function useStudio(app: StudioApp, adapter: Adapter) {
  const current = useRef<ReturnType<typeof install> | undefined>(undefined);
  useLayoutEffect(() => {
    current.current = install(app, adapter);
    return () => current.current?.dispose();
  }, [app]);
  useLayoutEffect(() => current.current!.update(adapter));
}
export function install(app: StudioApp, initial: Adapter) {
  const tab = id();
  let doc = id(),
    revision = 1,
    active = initial,
    paused = false,
    retired = false;
  const info = (): Target => ({ app, tab, document: doc, revision });
  let busy: AbortController | undefined;
  const request: Receiver = async (req, signal) => {
    if (retired || paused) throw Error("Studio disconnected or paused");
    if (active.ready === false) throw Error("Loading. Retry inspect.");
    if (busy) throw Error("Busy");
    const t = req.target;
    if (t && (t.app !== app || t.tab !== tab || t.document !== doc))
      throw Error("Document changed. Reattach explicitly.");
    const description = {
      target: info(),
      commands: Object.entries(active.commands || {}).map(([name, c]) => ({
        name,
        input: c.help,
        effect: c.effect,
      })),
      save: !!active.save,
    };
    if (req.action === "describe") return description;
    if (!t) throw Error("Missing target");
    if (req.action === "inspect")
      return { ...description, data: active.read(obj(req.input ?? {})) };
    if (t.revision !== revision)
      throw Error("Stale revision. Inspect again before editing.");
    const op =
      req.action === "invoke" &&
      req.command &&
      Object.hasOwn(active.commands || {}, req.command)
        ? active.commands![req.command]
        : undefined;
    if (!op && !(req.action === "save" && active.save))
      throw Error("Unsupported command");
    const task = new AbortController();
    busy = task;
    const cancel = () => task.abort();
    try {
      signal?.throwIfAborted();
      signal?.addEventListener("abort", cancel, { once: true });
      let result: unknown;
      const run = async () => {
        task.signal.throwIfAborted();
        if (doc !== t.document || revision !== t.revision)
          throw Error("Document changed. Inspect again.");
        let value: unknown;
        flushSync(() => {
          value = op
            ? op.run(obj(req.input ?? {}), task.signal)
            : active.save!(task.signal);
        });
        return await value;
      };
      if (op?.effect === "disk" || req.action === "save")
        result = await gesture(
          "Studio · " +
            app +
            " · " +
            (req.command || L("保存原件", "Save file")),
          run,
          task.signal,
        );
      else result = await run();
      task.signal.throwIfAborted();
      return { target: info(), result: result ?? "ok" };
    } finally {
      signal?.removeEventListener("abort", cancel);
      busy = undefined;
    }
  };
  window.websharpStudio = { request };
  let remote: MessagePort | BroadcastChannel | undefined,
    bar: ReturnType<typeof promptBar> | undefined;
  const disconnect = () => {
    busy?.abort();
    remote?.postMessage({ closed: true });
    remote?.close();
    remote = undefined;
    bar?.el.remove();
    bar = undefined;
    paused = false;
    setConnection();
  };
  function connect(port: MessagePort | BroadcastChannel) {
    disconnect();
    remote = port;
    setConnection({ disconnect });
    const turns = new Set<string>();
    let running = "";
    function pause(value: boolean) {
      if (remote !== port) return;
      paused = value;
      if (paused) busy?.abort();
      setConnection({
        disconnect,
        resume: paused ? () => pause(false) : undefined,
      });
      renderControls();
    }
    function renderControls() {
      if (remote !== port) return;
      if (!turns.size && !running) {
        bar?.el.remove();
        bar = undefined;
        return;
      }
      const label = paused ? L("恢复", "Resume") : L("暂停", "Pause");
      if (bar) bar.btn.textContent = label;
      else {
        bar = promptBar("Web# Agent · " + app, () => pause(!paused), label);
        bar.el.dataset.agentControls = app;
        bar.add(L("接手", "Take over"), disconnect);
      }
    }
    port.onmessage = async ({ data }) => {
      if (remote !== port) return;
      if (data?.disconnect) return disconnect();
      if (typeof data?.turn === "string") {
        if (data.active) turns.add(data.turn);
        else turns.delete(data.turn);
        renderControls();
        return;
      }
      if (!data?.seq) return;
      if (data.cancel) {
        if (running === data.seq) busy?.abort();
        return;
      }
      if (busy) {
        port.postMessage({ seq: data.seq, error: "Busy" });
        return;
      }
      running = data.seq;
      renderControls();
      try {
        const out = await request(data.request);
        if (port === remote) port.postMessage({ seq: data.seq, out });
      } catch (e) {
        if (port === remote) port.postMessage({ seq: data.seq, error: err(e) });
      } finally {
        running = "";
        renderControls();
      }
    };
    port.postMessage({ ready: info() });
  }
  // Accept a per-launch channel only from the opener or the embedding Agent.
  const launch = new URLSearchParams(location.hash.slice(1));
  const nonce = launch.get("studioLaunch");
  const host =
    launch.has("studioFrame") && window.parent !== window
      ? window.parent
      : window.opener;
  const autoLaunch =
    nonce && location.protocol === "file:" && takeLaunch(nonce);
  const accept = (e: MessageEvent) => {
    if (
      !nonce ||
      !host ||
      e.source !== host ||
      e.origin !== window.origin ||
      e.data?.type !== tag ||
      e.data.nonce !== nonce ||
      !e.ports[0]
    )
      return;
    window.removeEventListener("message", accept);
    const port = e.ports[0];
    if (
      location.protocol === "file:" &&
      !(autoLaunch && e.data.autoConnect === true) &&
      !confirm(
        L(
          "允许打开此页的本地 Agent 连接当前编辑器？",
          "Allow the local Agent that opened this page to connect?",
        ),
      )
    ) {
      port.postMessage({ closed: true });
      return;
    }
    connect(port);
  };
  let announced = false;
  function announce() {
    if (!announced && nonce && host && active.ready !== false) {
      announced = true;
      window.addEventListener("message", accept);
      host.postMessage(
        { type: tag, nonce },
        location.protocol === "file:" ? "*" : location.origin,
      );
      try {
        history.replaceState(null, "", location.pathname + location.search);
      } catch {}
    }
  }
  let pairing: BroadcastChannel | undefined;
  function pair() {
    if (typeof BroadcastChannel === "undefined" || pairing) return;
    const token = id();
    const p = promptBar(
      L("在 Agent 输入 ", "In Agent enter ") + "/studio attach " + token,
      () => {
        void navigator.clipboard?.writeText("/studio attach " + token);
      },
      L("复制", "Copy"),
      close,
    );
    function close() {
      pairing?.close();
      pairing = undefined;
      p.el.remove();
      clearTimeout(timer);
    }
    const timer = setTimeout(close, 120000);
    pairing = new BroadcastChannel(tag + token);
    pairing.onmessage = (e) => {
      if (e.data?.join !== token || !pairing) return;
      const port = pairing;
      pairing = undefined;
      close();
      if (
        confirm(
          L("连接这个 Agent 到当前页面？", "Connect this Agent to this page?"),
        )
      )
        connect(port);
      else {
        port.postMessage({ closed: true });
        port.close();
      }
    };
  }
  function pairEvent() {
    if (!remote) pair();
  }
  window.addEventListener("studio-pair", pairEvent);
  const leave = () => {
    disconnect();
    pairing?.close();
    window.removeEventListener("message", accept);
  };
  window.addEventListener("studio-revoke", leave);
  window.addEventListener("pagehide", leave);
  announce();
  return {
    update(next: Adapter) {
      if (active.key !== next.key || active.scope !== next.scope) {
        doc = id();
        revision = 1;
        if (active.scope !== next.scope || !busy) disconnect();
      } else if (active.version !== next.version) revision++;
      active = next;
      announce();
    },
    dispose() {
      retired = true;
      leave();
      delete window.websharpStudio;
      window.removeEventListener("studio-revoke", leave);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("studio-pair", pairEvent);
    },
  };
}
type Peer = {
  target: Target;
  send: Receiver;
  close: () => void;
  activity: (turn: string, active: boolean) => void;
};
const peers = new Map<string, Peer>();
let lifetime = new AbortController();
export function closePeers() {
  lifetime.abort();
  lifetime = new AbortController();
  for (const p of peers.values()) p.close();
  peers.clear();
}
function handshake(
  port: MessagePort | BroadcastChannel,
  signal: AbortSignal,
  app?: StudioApp,
  popup?: Window,
) {
  return new Promise<Peer>((resolve, reject) => {
    let peer: Peer | undefined;
    const calls = new Map<
      string,
      (value: { out?: unknown; error?: string }) => void
    >();
    const clock = setTimeout(close, 60000);
    const monitor = popup
      ? setInterval(() => {
          if (popup.closed) close();
        }, 500)
      : undefined;
    function unwatch() {
      clearTimeout(clock);
      signal.removeEventListener("abort", close);
    }
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      unwatch();
      clearInterval(monitor);
      if (peer && peers.get(peer.target.tab) === peer)
        peers.delete(peer.target.tab);
      for (const callback of calls.values())
        callback({ error: "Disconnected" });
      port.postMessage({ disconnect: true });
      port.close();
      reject(Error("Tab closed or not connected"));
    }
    signal.addEventListener("abort", close, { once: true });
    const send: Receiver = (request, sig) =>
      new Promise((ok, no) => {
        sig?.throwIfAborted();
        const seq = id(),
          finish = (d: { out?: unknown; error?: string }) => {
            calls.delete(seq);
            clearTimeout(timer);
            sig?.removeEventListener("abort", abort);
            if (d.error) no(Error(d.error));
            else ok(d.out);
          };
        const abort = () => {
          port.postMessage({ seq, cancel: true });
          finish({ error: "Cancelled or timed out. Inspect before retry." });
        };
        const timer = setTimeout(abort, 120000);
        sig?.addEventListener("abort", abort, { once: true });
        calls.set(seq, finish);
        try {
          port.postMessage({ seq, request });
        } catch (e) {
          calls.delete(seq);
          clearTimeout(timer);
          sig?.removeEventListener("abort", abort);
          no(e);
        }
      });
    port.onmessage = ({ data }) => {
      if (data?.closed) return close();
      if (data?.ready && !peer) {
        if (
          (app && app !== data.ready.app) ||
          !catalog.includes(data.ready.app)
        )
          return close();
        const activity = (turn: string, active: boolean) => {
          if (!closed) port.postMessage({ turn, active });
        };
        peer = { target: data.ready, send, close, activity };
        peers.set(peer.target.tab, peer);
        unwatch();
        resolve(peer);
      } else if (data?.seq) calls.get(data.seq)?.(data);
    };
  });
}
// One model turn may span several editors and approvals. Standalone calls
// (including MCP) have no turn, so the renderer tracks just their request.
export function studioTurn(
  signal: AbortSignal,
  canAutoConnect: () => boolean,
  inline: InlineTab,
) {
  const token = id();
  const touched = new Set<Peer>();
  function touch(peer: Peer) {
    signal.throwIfAborted();
    if (touched.has(peer)) return;
    peer.activity(token, true);
    touched.add(peer);
  }
  function finish() {
    signal.removeEventListener("abort", finish);
    for (const peer of touched) peer.activity(token, false);
    touched.clear();
  }
  signal.addEventListener("abort", finish, { once: true });
  return {
    call: (name: string, args: Args) =>
      dispatch(name, args, signal, touch, canAutoConnect, inline),
    finish,
  };
}
export function client(
  name: string,
  args: Args = {},
  signal = new AbortController().signal,
): Promise<unknown> {
  return dispatch(name, args, signal);
}
async function dispatch(
  name: string,
  args: Args,
  signal: AbortSignal,
  touch?: (peer: Peer) => void,
  canAutoConnect?: () => boolean,
  inline?: InlineTab,
): Promise<unknown> {
  signal = AbortSignal.any([signal, lifetime.signal]);
  signal.throwIfAborted();
  if (name === "studio_list")
    return { apps: catalog, tabs: [...peers.values()].map((p) => p.target) };
  if (name === "studio_open" || name === "studio_attach") {
    let peer: Peer;
    if (name === "studio_attach") {
      const token = str(args.token, 36);
      if (!/^[0-9a-f-]{36}$/.test(token))
        throw Error("Use the pairing token from the target tab");
      const port = new BroadcastChannel(tag + token);
      const waiting = handshake(port, signal);
      port.postMessage({ join: token });
      peer = await waiting;
    } else {
      const app = args.app as StudioApp;
      if (!catalog.includes(app)) throw Error("Unknown app");
      const nonce = id(),
        url = new URL(app + ".html#studioLaunch=" + nonce, location.href);
      const open = () => window.open(url.href, "_blank");
      const auto = canAutoConnect?.() === true;
      const clearReceipt = launchReceipt(url, nonce, auto);
      let child: Window | null;
      try {
        child = open();
      } finally {
        clearReceipt();
      }
      let clearFrameReceipt: (() => void) | undefined;
      if (!child && auto && inline) {
        url.hash += "&studioFrame=1";
        clearFrameReceipt = launchReceipt(url, nonce, auto);
        try {
          child = inline(app, url.href);
        } catch (e) {
          clearFrameReceipt();
          throw e;
        }
      }
      child ??= await gesture(
        L("浏览器拦截了新标签页，点击打开 ", "Popup blocked. Click to open ") +
          app,
        async () => open(),
        signal,
      );
      if (!child) throw Error("Popup blocked");
      peer = await new Promise<Peer>((yes, no) => {
        function done() {
          clearFrameReceipt?.();
          clearTimeout(timer);
          window.removeEventListener("message", receive);
          signal.removeEventListener("abort", abort);
        }
        function abort() {
          done();
          no(Error("Open cancelled or timed out"));
        }
        function receive(e: MessageEvent) {
          if (
            e.source !== child ||
            e.origin !== window.origin ||
            e.data?.nonce !== nonce ||
            e.data?.type !== tag
          )
            return;
          done();
          const channel = new MessageChannel();
          const pending = handshake(channel.port1, signal, app, child!);
          child!.postMessage(
            { type: tag, nonce, autoConnect: canAutoConnect?.() === true },
            location.protocol === "file:" ? "*" : location.origin,
            [channel.port2],
          );
          yes(pending);
        }
        const timer = setTimeout(abort, 30000);
        window.addEventListener("message", receive);
        signal.addEventListener("abort", abort, { once: true });
      });
    }
    touch?.(peer);
    return peer.send({ action: "describe" }, signal);
  }
  const target = obj(args.target) as Target,
    peer = peers.get(target.tab);
  if (!peer) throw Error("No such tab. Run studio_list.");
  if (!["studio_inspect", "studio_invoke", "studio_save"].includes(name))
    throw Error("Unknown tool");
  const action = name.slice(7) as Request["action"];
  touch?.(peer);
  const result = await peer.send(
    {
      action,
      target,
      command: action === "invoke" ? str(args.command, 80) : undefined,
      input: obj(args.input ?? {}),
    },
    signal,
  );
  if ((result as any)?.target) peer.target = (result as any).target;
  return result;
}
