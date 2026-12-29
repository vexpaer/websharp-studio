import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PanelsTopLeft, X } from "lucide-react";
import { action, type Args } from "./studioBridge";
import { L } from "./i18n";
import "./actions.css";

type Field = [
  string,
  string | number | boolean,
  (string[] | "multi" | "password")?,
];
type Fields = Record<string, Field>;
type Value<T> = T extends [string, number, ...unknown[]]
  ? number
  : T extends [string, boolean, ...unknown[]]
    ? boolean
    : string;
export function tool<F extends Fields>(
  title: string,
  help: string,
  fields: F,
  run: (v: { [K in keyof F]: Value<F[K]> }, signal: AbortSignal) => unknown,
  effect: "view" | "edit" | "disk" | "control" = "edit",
) {
  const validate = (args: Args, signal: AbortSignal) => {
    const parsed: Args = {};
    for (const [k, [label, initial, opts]] of Object.entries(fields)) {
      const v = args[k] ?? initial;
      if (
        typeof v !== typeof initial ||
        (typeof v === "number" && !Number.isFinite(v)) ||
        (Array.isArray(opts) && !opts.includes(String(v)))
      )
        throw Error("Invalid " + label);
      parsed[k] = v;
    }
    return run(parsed as { [K in keyof F]: Value<F[K]> }, signal);
  };
  const schema = Object.entries(fields)
    .map(
      ([k, [, v, o]]) =>
        k + " (" + (Array.isArray(o) ? o.join("|") : typeof v) + ")",
    )
    .join(", ");
  return {
    ...action(title + " · " + help + " " + schema, validate, effect),
    title,
    fields,
    instructions: help,
  };
}
export type Actions = Record<
  string,
  ReturnType<typeof action> & {
    title: string;
    fields: Fields;
    instructions: string;
  }
>;
export function Tools({ tools, label }: { tools: Actions; label?: string }) {
  const [key, select] = useState(""),
    [result, report] = useState(""),
    [busy, setBusy] = useState(false);
  const ctrl = useRef<AbortController | null>(null),
    dialog = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    function open(e: Event) {
      const { name, result } = (e as CustomEvent).detail;
      if (!busy && Object.hasOwn(tools, name)) {
        select(name);
        report(result);
      }
    }
    window.addEventListener("studio-show-tool", open);
    return () => window.removeEventListener("studio-show-tool", open);
  }, [tools, busy]);
  const active = tools[key];
  function change(k: string) {
    if (busy) return;
    report("");
    select(k);
    dialog.current?.querySelector("main")?.scrollTo(0, 0);
  }
  function close() {
    ctrl.current?.abort();
    select("");
    report("");
  }
  return (
    <>
      <button
        type="button"
        className="workTrigger"
        aria-label={label ?? L("更多工具", "More tools")}
        title={label ?? L("更多工具", "More tools")}
        onClick={() => change(Object.keys(tools)[0])}
      >
        <PanelsTopLeft size={16} />
        {label ?? L("工具", "Tools")}
      </button>
      {active &&
        createPortal(
          <dialog
            className="workPanel"
            ref={(d) => {
              dialog.current = d;
              if (d && !d.open) d.showModal();
            }}
            onCancel={close}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <header>
              <strong>{label ?? L("更多工具", "More tools")}</strong>
              <button onClick={close} aria-label="Close">
                <X size={18} />
              </button>
            </header>
            <section>
              <nav>
                {Object.entries(tools).map(([k, v]) => (
                  <button
                    type="button"
                    key={k}
                    aria-pressed={key === k}
                    disabled={busy}
                    onClick={() => change(k)}
                  >
                    {v.title}
                  </button>
                ))}
              </nav>
              <main>
                <h2>{active.title}</h2>
                <p>{active.instructions}</p>
                <form
                  key={key}
                  autoComplete="off"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (busy) return;
                    const data = new FormData(e.currentTarget),
                      input: Args = {};
                    for (const [k, [, v]] of Object.entries(active.fields))
                      input[k] =
                        typeof v === "boolean"
                          ? data.has(k)
                          : typeof v === "number"
                            ? Number(data.get(k))
                            : data.get(k);
                    const job = (ctrl.current = new AbortController());
                    setBusy(true);
                    report("");
                    try {
                      const out = await active.run(input, job.signal);
                      if (!job.signal.aborted)
                        report(
                          typeof out === "string"
                            ? out
                            : JSON.stringify(
                                out ?? L("已完成", "Done"),
                                null,
                                2,
                              ),
                        );
                    } catch (err) {
                      if (!job.signal.aborted)
                        report(
                          String(err instanceof Error ? err.message : err),
                        );
                    } finally {
                      setBusy(false);
                      ctrl.current = null;
                      requestAnimationFrame(() =>
                        dialog.current
                          ?.querySelector("[role=status],img")
                          ?.scrollIntoView({ block: "nearest" }),
                      );
                    }
                  }}
                >
                  {Object.entries(active.fields).map(([k, [label, v, opt]]) => (
                    <label key={k}>
                      {label}
                      {Array.isArray(opt) ? (
                        <select name={k} defaultValue={String(v)}>
                          {opt.map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                      ) : typeof v === "boolean" ? (
                        <input type="checkbox" name={k} defaultChecked={v} />
                      ) : opt === "multi" ? (
                        <textarea name={k} rows={5} defaultValue={v} />
                      ) : (
                        <input
                          name={k}
                          defaultValue={v}
                          type={
                            typeof v === "number"
                              ? "number"
                              : opt === "password"
                                ? "password"
                                : "text"
                          }
                          step="any"
                        />
                      )}
                    </label>
                  ))}
                  <div className="workFoot">
                    <button type="submit" disabled={busy}>
                      {busy ? L("执行中…", "Running…") : active.title}
                    </button>
                    {busy && (
                      <button
                        type="button"
                        onClick={() => ctrl.current?.abort()}
                      >
                        {L("取消", "Cancel")}
                      </button>
                    )}
                  </div>
                </form>
                {result.startsWith("data:image/jpeg;base64,") ? (
                  <img style={{ width: "100%" }} alt="Preview" src={result} />
                ) : (
                  result && <pre role="status">{result}</pre>
                )}
              </main>
            </section>
          </dialog>,
          document.body,
        )}
    </>
  );
}
export function pick(accept: string, multiple = false, directory = false) {
  return new Promise<File[]>((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.webkitdirectory = directory;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.oncancel = () => reject(new DOMException("Cancelled", "AbortError"));
    input.click();
  });
}
export function deliver(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return { status: "download_requested", name };
}
export const asUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
export function jsonText(s: string) {
  try {
    return JSON.parse(s);
  } catch {
    throw Error(L("请检查 JSON 格式", "Invalid JSON"));
  }
}
