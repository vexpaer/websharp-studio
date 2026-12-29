import type { Msg } from "./agentTypes";
import { L } from "./i18n";

export const controlChannel = "websharp.studio.connections.v1",
  auditKey = "studio.events.v1",
  reviewKey = "studio.review.v1";
export function events() {
  try {
    const a = JSON.parse(localStorage.getItem(auditKey) ?? "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}
const objectId = crypto.randomUUID().slice(0, 8);
export function audit(
  action: string,
  outcome: string,
  agent: boolean,
  object = objectId,
) {
  try {
    const app = location.pathname.split("/").pop()?.split(".")[0];
    const event = {
      time: new Date().toISOString(),
      app: /^(index|video|ppt|word|code|illustrator|prompts|privacy|agent)$/.test(
        app ?? "",
      )
        ? app
        : "studio",
      action,
      outcome,
      by: agent ? "Agent/API" : "User",
      object,
    };
    localStorage.setItem(
      auditKey,
      JSON.stringify([...events().slice(-249), event]),
    );
  } catch {}
}
export function outcome(e: unknown) {
  return /NotAllowed|denied|拒绝/i.test(String(e))
    ? "denied"
    : /Abort|Cancel|取消/i.test(String(e))
      ? "cancelled"
      : "failed";
}
const omitted = new WeakMap<AbortSignal, Set<string>>();
export async function reviewMessages(
  msgs: Msg[],
  signal: AbortSignal,
  model: string,
) {
  try {
    if (localStorage.getItem(reviewKey) !== "on") return msgs;
  } catch {
    return msgs;
  }
  signal.throwIfAborted();
  const hidden = omitted.get(signal) ?? new Set<string>();
  omitted.set(signal, hidden);
  const panel = document.createElement("dialog");
  panel.style.cssText =
    "background:white;color:#182439;padding:22px;border:1px solid #aaa;border-radius:15px;width:min(92vw,760px);max-height:85vh;margin:auto;font:14px system-ui";
  const heading = document.createElement("strong");
  heading.textContent = L("发送前检查 · ", "Review before sending · ") + model;
  const list = document.createElement("div");
  list.style.cssText = "max-height:58vh;overflow:auto;margin:12px 0";
  panel.append(heading, list);
  function part(kind: string, text: string, image = false) {
    const row = document.createElement("label"),
      check = document.createElement("input"),
      value = document.createElement(image ? "img" : "pre");
    row.style.cssText =
      "display:block;margin:8px 0;padding:8px;background:#f2f5fb;border-radius:8px";
    check.type = "checkbox";
    check.checked = !hidden.has(kind + text);
    check.onchange = () => {
      if (check.checked) hidden.delete(kind + text);
      else hidden.add(kind + text);
    };
    value.style.cssText =
      "display:block;max-height:135px;overflow:auto;max-width:100%;white-space:pre-wrap;overflow-wrap:anywhere;color:inherit;background:none";
    if (image && /^data:image\/(png|jpeg|webp);base64,/.test(text))
      (value as HTMLImageElement).src = text;
    else value.textContent = text;
    row.append(check, kind, value);
    list.append(row);
    return () => check.checked;
  }
  const assemble = msgs.map((m) => {
    const chunks = m.content
      .split(/(?=\n\n--- )/)
      .map((t) => ({ t, show: part(m.role, t) }));
    const image =
      m.meta?.kind === "tool" && m.meta.imageDataUrl
        ? part("Image", m.meta.imageDataUrl, true)
        : undefined;
    const calls = m.tool_calls?.map((c) => ({
      c,
      show: part(c.function.name, c.function.arguments),
    }));
    return (): Msg => ({
      ...m,
      reasoning: undefined,
      content: chunks.map((x) => (x.show() ? x.t : "[omitted]")).join(""),
      meta: image && !image() ? undefined : m.meta,
      tool_calls: calls?.map(({ c, show }) =>
        show() ? c : { ...c, function: { ...c.function, arguments: "{}" } },
      ),
    });
  });
  const cancel = document.createElement("button"),
    ok = document.createElement("button");
  cancel.textContent = L("取消请求", "Cancel request");
  ok.textContent = L("只发送勾选内容", "Send selected");
  panel.append(cancel, ok);
  document.body.append(panel);
  try {
    await new Promise<void>((resolve, reject) => {
      const stop = () => reject(new DOMException("Cancelled", "AbortError"));
      const done = (yes: boolean) => {
        signal.removeEventListener("abort", abort);
        yes ? resolve() : stop();
      };
      const abort = () => done(false);
      cancel.onclick = panel.oncancel = abort;
      ok.onclick = () => done(true);
      signal.addEventListener("abort", abort, { once: true });
      panel.showModal();
    });
    signal.throwIfAborted();
    return assemble.map((f) => f());
  } finally {
    panel.remove();
  }
}
