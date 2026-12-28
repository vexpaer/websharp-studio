import { shape, type Slide, type Item } from "./deck";
import { type Args, num, str, colour, obj } from "./studioBridge";
export function arrange(items: Item[], ids: string[], mode: string) {
  const sel = items.filter((v) => ids.includes(v.id));
  if (!sel.length || sel.length !== new Set(ids).size)
    throw Error("Invalid selection");
  const next = new Map<string, Partial<Item>>();
  const horizontal = ["left", "center", "right", "spaceX"].includes(mode);
  const axis = horizontal ? "x" : "y",
    size = horizontal ? "w" : "h";
  const start = sel.length === 1 ? 0 : Math.min(...sel.map((s) => s[axis]));
  const end =
    sel.length === 1
      ? horizontal
        ? 1280
        : 720
      : Math.max(...sel.map((s) => s[axis] + s[size]));
  if (mode === "spaceX" || mode === "spaceY") {
    if (sel.length < 3) throw Error("Select at least three objects");
    let pos = start;
    const gap =
      (end - start - sel.reduce((n, s) => n + s[size], 0)) / (sel.length - 1);
    for (const s of sel.sort((a, b) => a[axis] - b[axis])) {
      next.set(s.id, { [axis]: pos });
      pos += s[size] + gap;
    }
  } else {
    const k = ["left", "top"].includes(mode)
      ? 0
      : ["center", "middle"].includes(mode)
        ? 0.5
        : ["bottom", "right"].includes(mode)
          ? 1
          : NaN;
    if (!Number.isFinite(k)) throw Error("Invalid alignment");
    for (const s of sel)
      next.set(s.id, { [axis]: start + k * (end - start - s[size]) });
  }
  return items.map((i) => (next.has(i.id) ? { ...i, ...next.get(i.id) } : i));
}
function properties(a: Args, kind: Item["kind"]) {
  const patch: Partial<Item> = {};
  for (const key of ["x", "y", "rotate", "w", "h", "size"] as const)
    if (key in a)
      patch[key] = num(
        a[key],
        ["x", "y", "rotate"].includes(key) ? -4096 : 1,
        4096,
      );
  if (a.color !== undefined) patch.color = colour(a.color);
  if (kind === "text" && a.text !== undefined) patch.value = str(a.text);
  if (typeof a.bold === "boolean") patch.bold = a.bold;
  if (typeof a.italic === "boolean") patch.italic = a.italic;
  if (typeof a.fit === "boolean") patch.fit = a.fit;
  return patch;
}
export function editSlide(slide: Slide, ops: unknown) {
  if (!Array.isArray(ops) || !ops.length || ops.length > 150)
    throw Error("Expected ops[1..150]");
  let items = slide.items,
    notes = slide.notes,
    ids: string[] = [];
  for (const raw of ops) {
    const a = obj(raw);
    switch (a.op) {
      case "notes":
        notes = str(a.text);
        break;
      case "align": {
        if (!Array.isArray(a.ids)) throw Error("Expected ids");
        ids = a.ids.map((v) => str(v));
        items = arrange(items, ids, str(a.mode));
        break;
      }
      case "add": {
        const k = a.kind;
        if (k !== "text" && k !== "rect" && k !== "ellipse" && k !== "image")
          throw Error("Unknown shape");
        const value = k === "image" ? str(a.data, 3000000) : "";
        if (
          k === "image" &&
          !/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(value)
        )
          throw Error("Expected inline PNG, JPEG or WebP");
        const it = {
          ...shape(k, 90, 80, 600, 100, "#1c3250", value),
          ...properties(a, k),
        };
        items = [...items, it];
        ids.push(it.id);
        break;
      }
      case "patch": {
        const it = items.find((i) => i.id === a.id);
        if (!it) throw Error("Unknown shape");
        const delta = properties(a, it.kind);
        items = items.map((i) => (i === it ? { ...i, ...delta } : i));
        ids.push(it.id);
        break;
      }
      default:
        throw Error("Unknown slide operation");
    }
  }
  return { page: { ...slide, items, notes }, ids: Array.from(new Set(ids)) };
}
