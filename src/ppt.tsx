import { Tools, tool } from "./actions";
import { asUrl, pick } from "./actions";
import { preview } from "./pptParts";
import { action, useStudio, num } from "./studioBridge";
import { openAction } from "./disk";
import { arrange, editSlide } from "./slideOps";
import { useState, useEffect, useRef, type PointerEvent } from "react";
import {
  Type,
  Square,
  Circle,
  ImagePlus,
  ChevronUp,
  ChevronDown,
  Plus,
  Copy,
  Trash2,
  Play,
  ArrowUpToLine,
  ArrowDownToLine,
  Bold,
  Italic,
  AlignLeft,
  AlignCenter,
  AlignRight,
  X,
  ChevronRight,
  ChevronLeft,
  StickyNote,
  Save,
  Check,
  AlertCircle,
} from "lucide-react";
import {
  mount,
  Header,
  History,
  Icon,
  Files,
  Export,
  useProject,
  useApp,
  choose,
  dataURL,
  editing,
  uid,
} from "./common";
import { useLang } from "./i18n";
import {
  starter,
  slide,
  shape,
  exportDeck,
  importDeck,
  type Item,
  type Slide,
} from "./deck";
import "./ppt.css";
import { useDeckSave, pptName, type Target } from "./saveDeck";

function block(it: Item): React.CSSProperties {
  return {
    width: it.w,
    height: it.h,
    top: it.y,
    left: it.x,
    transform: "rotate(" + it.rotate + "deg)",
    background:
      it.kind === "rect" || it.kind === "ellipse" ? it.color : undefined,
    borderRadius: it.kind === "ellipse" ? "50%" : undefined,
    fontSize: it.size,
    fontWeight: it.bold ? 700 : 400,
    fontStyle: it.italic ? "italic" : "normal",
    color: it.color,
    textAlign: it.align,
  };
}
function content(it: Item) {
  return it.kind === "image" ? (
    <img
      draggable={false}
      style={{
        objectFit: it.fit ? "contain" : "cover",
        objectPosition: (it.fx ?? 50) + "% " + (it.fy ?? 50) + "%",
      }}
      src={it.value}
    />
  ) : it.kind === "text" ? (
    <span>{it.value}</span>
  ) : null;
}
function Canvas({
  page,
  children,
  zoom = 1,
}: {
  page: Slide;
  children?: React.ReactNode;
  zoom?: number;
}) {
  const el = useRef<HTMLDivElement>(null),
    [scale, fit] = useState(0.5);
  useEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      fit(e.contentRect.width / 1280),
    );
    observer.observe(el.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="slideFrame" ref={el}>
      <div
        className="slideSurface"
        style={{
          background: page.bg,
          transform: "scale(" + scale * zoom + ")",
        }}
      >
        {children ??
          page.items.map((it) => (
            <div key={it.id} className="object" style={block(it)}>
              {content(it)}
            </div>
          ))}
      </div>
    </div>
  );
}

function Slides() {
  const h = useProject("studio.ppt.1", starter),
    { run } = useApp(),
    { t } = useLang(),
    d = h.data;
  const disk = useDeckSave(d);
  async function openDeck(f: File, target?: Target) {
    const deck = await importDeck(f);
    if (
      confirm(
        target
          ? t(
              "打开此演示并替换当前内容？Ctrl+S 会直接写回原件。未支持的对象可能无法预览。保留原件请用 Ctrl+Shift+S 另存为。",
              "Open this presentation and replace current content? Ctrl+S writes back to the original file; unsupported animations or charts may be lost. Use Ctrl+Shift+S to Save As.",
            )
          : t(
              "导入常用文本、形状和图片，替换当前演示？",
              "Import text, shapes, and images and replace the current presentation?",
            ),
      ) &&
      disk.bind(deck, target, f)
    ) {
      h.replace(deck);
      go(0);
    } else throw new DOMException("Cancelled", "AbortError");
  }
  const [idx, navigate] = useState(0),
    [selected, primary] = useState(""),
    [others, setOthers] = useState<string[]>([]),
    [guides, setGuides] = useState<{ x?: number; y?: number }>({}),
    [text, edit] = useState(""),
    [present, play] = useState(false),
    [notes, note] = useState(true),
    [side, panel] = useState(innerWidth > 900);
  const index = Math.min(idx, d.slides.length - 1),
    page = d.slides[index],
    item = page.items.find((it) => it.id === selected);
  function select(id: string, extra: string[] = []) {
    primary(id);
    setOthers(extra.filter((x) => x !== id));
  }
  const selection = [selected, ...others].filter((id) =>
    page.items.some((x) => x.id === id),
  );
  const [box, setBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  }>();
  function marquee(e: PointerEvent) {
    if (e.button !== 0) return;
    const rect = e.currentTarget
        .querySelector(".slideSurface")!
        .getBoundingClientRect(),
      scale = rect.width / 1280;
    const x = (e.clientX - rect.left) / scale,
      y = (e.clientY - rect.top) / scale;
    const initial = e.shiftKey ? selection : [];
    if (!initial.length) select("");
    edit("");
    function move(ev: globalThis.PointerEvent) {
      const x2 = (ev.clientX - rect.left) / scale,
        y2 = (ev.clientY - rect.top) / scale;
      if (Math.abs(x - x2) + Math.abs(y - y2) < 4) return;
      const left = Math.min(x, x2),
        top = Math.min(y, y2),
        width = Math.abs(x2 - x),
        height = Math.abs(y2 - y);
      setBox({ left, top, width, height });
      const ids = [
        ...new Set([
          ...initial,
          ...page.items
            .filter(
              (i) =>
                i.x >= left &&
                i.y >= top &&
                i.x + i.w <= left + width &&
                i.y + i.h <= top + height,
            )
            .map((i) => i.id),
        ]),
      ];
      select(ids[0] || "", ids.slice(1));
    }
    function end() {
      setBox(undefined);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }
  function group() {
    const next = item?.group ? undefined : uid();
    update({
      items: page.items.map((i) =>
        selection.includes(i.id) ? { ...i, group: next } : i,
      ),
    });
  }
  function go(n: number) {
    navigate(Math.max(0, Math.min(n, d.slides.length - 1)));
    select("");
    edit("");
  }
  function update(p: Partial<Slide>, remember = true) {
    h.change(
      (deck) => ({
        ...deck,
        slides: deck.slides.map((s, i) => (i === index ? { ...s, ...p } : s)),
      }),
      remember,
    );
  }
  function patch(id: string, attrs: Partial<Item>, remember = true) {
    h.change(
      (deck) => ({
        ...deck,
        slides: deck.slides.map((s, i) =>
          i === index
            ? {
                ...s,
                items: s.items.map((x) =>
                  x.id === id ? { ...x, ...attrs } : x,
                ),
              }
            : s,
        ),
      }),
      remember,
    );
  }
  function add(it: Item) {
    update({ items: [...page.items, it] });
    select(it.id);
    panel(innerWidth > 760);
  }
  function duplicate() {
    if (!item) return;
    const groups = new Map(page.items.map((v) => [v.group, uid()]));
    const copies = page.items
      .filter((v) => selection.includes(v.id))
      .map((v) => ({
        ...v,
        id: uid(),
        x: v.x + 18,
        y: v.y + 18,
        group: v.group ? groups.get(v.group) : undefined,
      }));
    update({ items: [...page.items, ...copies] });
    select(
      copies[0].id,
      copies.slice(1).map((v) => v.id),
    );
  }
  function remove() {
    update({ items: page.items.filter((x) => !selection.includes(x.id)) });
    select("");
  }
  function insert(s: Slide) {
    if (d.theme && !s.cloneOf)
      s = {
        ...s,
        items: s.items.map((v) =>
          v.kind === "text" ? { ...v, color: d.theme!.color } : v,
        ),
      };
    if (d.repeated && !s.cloneOf)
      s = {
        ...s,
        items: [...s.items, ...d.repeated.map((it) => ({ ...it, id: uid() }))],
      };
    const slides = [...d.slides];
    slides.splice(index + 1, 0, s);
    h.change({ ...d, slides });
    navigate(index + 1);
    select("");
  }
  function move(n: number) {
    if (n < 0 || n >= d.slides.length) return;
    const slides = [...d.slides];
    slides.splice(index, 1);
    slides.splice(n, 0, page);
    h.change({ ...d, slides });
    go(n);
  }
  function reset() {
    if (
      confirm(t("替换当前演示文稿？", "Replace current presentation?")) &&
      disk.bind()
    ) {
      h.replace({ title: t("未命名演示", "Untitled Deck"), slides: [slide()] });
      go(0);
    }
  }
  function stop() {
    speaker.current?.close();
    play(false);
    if (document.fullscreenElement) void document.exitFullscreen();
  }
  function drag(e: PointerEvent, it: Item, resize = false) {
    if (e.button !== 0 || text === it.id) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey) {
      const ids = selection.includes(it.id)
        ? selection.filter((x) => x !== it.id)
        : [...selection, it.id];
      select(ids[0] || "", ids.slice(1));
      return;
    }
    const moving =
      it.group && !e.altKey
        ? page.items.filter((v) => v.group === it.group).map((v) => v.id)
        : selection.includes(it.id)
          ? selection
          : [it.id];
    select(it.id, moving);
    edit("");
    const scale =
      e.currentTarget.closest(".slideSurface")!.getBoundingClientRect().width /
      1280;
    let first = true;
    function motion(event: globalThis.PointerEvent) {
      const dx = Math.round((event.clientX - e.clientX) / scale),
        dy = Math.round((event.clientY - e.clientY) / scale);
      if (first && Math.abs(dx) + Math.abs(dy) < 3) return;
      if (resize)
        patch(
          it.id,
          { w: Math.max(20, it.w + dx), h: Math.max(20, it.h + dy) },
          first,
        );
      else {
        const rest = page.items.filter((i) => !moving.includes(i.id));
        const guide: { x?: number; y?: number } = {};
        function snap(axis: "x" | "y", delta: number) {
          if (event.altKey) return delta;
          const size = axis === "x" ? "w" : "h";
          const points = axis === "x" ? [0, 640, 1280] : [0, 360, 720];
          for (const r of rest)
            points.push(r[axis], r[axis] + r[size] / 2, r[axis] + r[size]);
          for (const v of [0, it[size] / 2, it[size]]) {
            const now = it[axis] + v + delta,
              target = points.find((x) => Math.abs(x - now) < 5 / scale);
            if (target !== undefined) {
              guide[axis] = target;
              return delta + target - now;
            }
          }
          return delta;
        }
        const x = snap("x", dx),
          y = snap("y", dy);
        setGuides(guide);
        update(
          {
            items: page.items.map((i) =>
              moving.includes(i.id) ? { ...i, x: i.x + x, y: i.y + y } : i,
            ),
          },
          first,
        );
      }
      first = false;
    }
    const done = () => {
      setGuides({});
      window.removeEventListener("pointermove", motion);
      window.removeEventListener("pointerup", done);
      window.removeEventListener("pointercancel", done);
    };
    window.addEventListener("pointermove", motion);
    window.addEventListener("pointerup", done);
    window.addEventListener("pointercancel", done);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        e.key.toLowerCase() === "s"
      ) {
        e.preventDefault();
        if (h.ready && !e.repeat) void disk.save(e.shiftKey);
        return;
      }
      if (editing(e)) return;
      if (e.key === "Escape") {
        if (present) stop();
        else select("");
        return;
      }
      if (present || !item) {
        if (["ArrowRight", "ArrowDown", " "].includes(e.key)) go(index + 1);
        if (["ArrowLeft", "ArrowUp"].includes(e.key)) go(index - 1);
        return;
      }
      if (["Delete", "Backspace"].includes(e.key)) remove();
      if (e.key === "d" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        duplicate();
      }
      if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        patch(item.id, {
          x:
            item.x +
            step * (+(e.key === "ArrowRight") - +(e.key === "ArrowLeft")),
          y:
            item.y + step * (+(e.key === "ArrowDown") - +(e.key === "ArrowUp")),
        });
      }
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  function slideIndex(n: unknown) {
    return n === undefined ? index : Math.trunc(num(n, 1, d.slides.length)) - 1;
  }
  function clonePage() {
    insert({
      ...page,
      id: uid(),
      cloneOf: page.cloneOf ?? page.id,
      items: page.items.map((v) => ({ ...v, id: uid() })),
    });
  }
  const speaker = useRef<Window | null>(null),
    seconds = useRef<Record<string, number>>({}),
    pausedClock = useRef(false),
    budget = useRef(60);
  useEffect(() => {
    if (!present || !speaker.current) return;
    const win = speaker.current;
    function display() {
      if (win.closed) return;
      const remaining = budget.current - (seconds.current[page.id] || 0);
      win.document.querySelector("pre")!.style.color =
        remaining < 0 ? "#ff9d84" : "#eef";
      win.document.querySelector("pre")!.textContent =
        remaining +
        " s " +
        t("剩余", "left") +
        " · " +
        (index + 1) +
        " / " +
        d.slides.length +
        "   ·   " +
        (seconds.current[page.id] || 0) +
        " s\n\n" +
        page.notes +
        "\n\n→ " +
        (d.slides[index + 1]?.items
          .filter((i) => i.kind === "text")
          .map((v) => v.value)
          .join(" · ") || "—");
    }
    const [prev, pause, next] = win.document.querySelectorAll("button");
    const jump = win.document.querySelector("input")!;
    jump.value = String(index + 1);
    jump.max = String(d.slides.length);
    jump.onchange = () => go(Math.round(+jump.value) - 1);
    prev.onclick = () => go(index - 1);
    next.onclick = () => go(index + 1);
    pause.onclick = () => {
      pausedClock.current = !pausedClock.current;
      pause.textContent = pausedClock.current ? "▶" : "Ⅱ";
    };
    display();
    const timer = setInterval(() => {
      if (win.closed) return clearInterval(timer);
      if (!pausedClock.current)
        seconds.current[page.id] = (seconds.current[page.id] || 0) + 1;
      display();
      localStorage.setItem(
        "studio.timing." + d.slides[0].id,
        JSON.stringify(seconds.current),
      );
    }, 1000);
    return () => clearInterval(timer);
  }, [page, present, index]);
  const more = {
    copySlide: tool(
      t("复制模板页", "Duplicate slide"),
      t("保留原版式，在本页后插入副本。", "Keep the source layout and notes."),
      {},
      clonePage,
    ),
    dropSlide: tool(
      t("移除本页", "Remove slide"),
      t("至少保留一页，可撤销。", "Keep at least one slide."),
      {},
      () => {
        if (d.slides.length < 2) throw Error("Last slide");
        h.change({ ...d, slides: d.slides.filter((x) => x !== page) });
        go(index - 1);
      },
    ),
    replaceImage: tool(
      t("原位换图", "Replace image"),
      t(
        "先选择图片，或指定对象 ID。留空从本机选取。",
        "Select a picture or supply its ID. Leave data blank for a picker.",
      ),
      { id: ["ID", selected], data: ["PNG/JPEG data URL", ""] },
      async (a) => {
        const pic = page.items.find(
          (v) => v.id === a.id && v.kind === "image" && !v.plot,
        );
        if (!pic) throw Error("请选择图片 / Select an image");
        const value =
          a.data ||
          (await asUrl((await pick("image/png,image/jpeg,image/webp"))[0]));
        if (!/^data:image\/(png|jpeg|webp);base64,/i.test(value))
          throw Error("Unsupported image");
        const image = new Image();
        image.src = value;
        await image.decode();
        patch(pic.id, { value });
      },
      "disk",
    ),
    chart: tool(
      t("数据图表", "Data chart"),
      t(
        "第一行写系列名，第一列写类别。选中已有图表即可更新，可在 PowerPoint 编辑数据。",
        "Paste CSV, with categories in column one. Select an existing chart to update.",
      ),
      {
        kind: [
          "类型 / Chart",
          item?.plot?.kind ?? "bar",
          ["bar", "line", "scatter"],
        ],
        csv: [
          "CSV",
          item?.plot?.csv ?? "类别,A,B\nQ1,24,35\nQ2,33,41",
          "multi",
        ],
      },
      (a) => {
        const value = preview(a);
        if (item?.plot) patch(item.id, { value, plot: a });
        else
          add({
            ...shape("image", 175, 110, 930, 495, "#222222", value),
            plot: a,
          });
      },
    ),
    theme: tool(
      t("主题字体和强调色", "Theme"),
      t(
        "更新主题和使用指定颜色的正文。输入逗号分隔的例外页码。",
        "Change theme fonts and accent. Exclude page numbers from direct recoloring.",
      ),
      {
        font: ["字体 / Font", d.theme?.font ?? "Microsoft YaHei"],
        color: ["强调色 / Accent", "#345bc0"],
        from: ["原文字色 / From", item?.color ?? "#132d40"],
        skip: ["例外 / Exclude", ""],
      },
      (a) => {
        if (!/^#[0-9a-f]{6}$/i.test(a.color)) throw Error("Invalid color");
        h.change({
          ...d,
          theme: { font: a.font, color: a.color },
          slides: d.slides.map((s, i) =>
            a.skip
              .split(",")
              .map(Number)
              .includes(i + 1)
              ? s
              : {
                  ...s,
                  items: s.items.map((it) =>
                    it.kind === "text" && it.color === a.from
                      ? { ...it, color: a.color }
                      : it,
                  ),
                },
          ),
        });
      },
    ),
    repeatObjects: tool(
      t("统一页脚和标志", "Logo & footer"),
      t(
        "选择一张图作为标志，在保留原位的同时同步到其他页面。例外页用逗号分隔。",
        "Select a logo, set a footer, and exclude pages by number. New blank slides inherit these objects.",
      ),
      {
        logo: ["使用选中图片 / Use selection", false],
        footer: ["页脚 / Footer", ""],
        skip: ["排除 / Skip", ""],
      },
      (a) => {
        if (a.logo && (!item || item.kind !== "image" || item.plot))
          throw Error("Select an image");
        const repeated: Item[] = [];
        if (a.logo)
          repeated.push({
            ...item!,
            id: uid(),
            sourceIndex: undefined,
            repeated: "logo",
          });
        if (a.footer)
          repeated.push({
            ...shape("text", 60, 660, 1160, 40, "#506782", a.footer),
            size: 20,
            repeated: "footer",
          });
        const skip = a.skip.split(",").map(Number);
        h.change({
          ...d,
          repeated,
          slides: d.slides.map((s, i) => {
            if (skip.includes(i + 1)) return s;
            const objects = s.items
              .filter((v) => !v.repeated || (a.logo && v === item))
              .map((v) =>
                a.logo && v === item ? { ...v, repeated: "logo" as const } : v,
              );
            return {
              ...s,
              items: [
                ...objects,
                ...repeated
                  .filter((v) => !(v.repeated === "logo" && s === page))
                  .map((v) => ({ ...v, id: uid() })),
              ],
            };
          }),
        });
      },
    ),
    layoutCheck: tool(
      t("版面检查", "Check layout"),
      t(
        "按画布尺寸、文本测量和上层图片的遮挡比例列出需复核的页面。",
        "Flag off-slide objects, likely text overflow and pictures covering text.",
      ),
      {},
      () => {
        const ctx = document.createElement("canvas").getContext("2d")!;
        return d.slides.flatMap((s, i) =>
          s.items.flatMap((v, j) => {
            const issues: string[] = [];
            if (v.x < 0 || v.y < 0 || v.x + v.w > 1281 || v.y + v.h > 721)
              issues.push("bounds");
            if (v.kind === "text") {
              ctx.font =
                (v.bold ? "bold " : "") +
                v.size +
                "px " +
                (d.theme?.font ?? "sans-serif");
              const lines = v.value
                .split("\n")
                .reduce(
                  (n, x) =>
                    n +
                    Math.max(
                      1,
                      Math.ceil(ctx.measureText(x).width / Math.max(1, v.w)),
                    ),
                  0,
                );
              if (lines * v.size * 1.1 > v.h + 2) issues.push("overflow");
              for (const b of s.items.slice(j + 1))
                if (
                  b.kind === "image" &&
                  Math.max(
                    0,
                    Math.min(v.x + v.w, b.x + b.w) - Math.max(v.x, b.x),
                  ) *
                    Math.max(
                      0,
                      Math.min(v.y + v.h, b.y + b.h) - Math.max(v.y, b.y),
                    ) >
                    v.w * v.h * 0.15
                )
                  issues.push("covered by " + b.id);
            }
            return issues.length
              ? [{ page: i + 1, id: v.id, x: v.x, y: v.y, issues }]
              : [];
          }),
        );
      },
      "view",
    ),
    presenter: tool(
      t("演讲者视图", "Presenter view"),
      t(
        "开启备注窗口并放映。使用方向键翻页，Esc 结束。",
        "Open a notes window with rehearsal timer.",
      ),
      { limit: ["每页秒数 / Seconds per slide", 60] },
      (a) => {
        budget.current = Math.max(1, a.limit);
        const win = window.open("", "_blank", "width=650,height=520");
        if (!win) throw Error("Popup blocked");
        win.document.body.innerHTML =
          '<style>body{color:#eef;background:#182132;padding:24px}pre{white-space:pre-wrap;font:22px/1.6 system-ui}button{padding:12px 24px}</style><button>←</button> <button>Ⅱ</button> <button>→</button> <input aria-label="Page" type="number" min="1" style="width:5em;padding:12px"><pre></pre>';
        speaker.current = win;
        seconds.current = {};
        pausedClock.current = false;
        play(true);
      },
      "disk",
    ),
    rehearsal: tool(
      t("排练记录", "Rehearsal report"),
      t("按当前顺序列出每页秒数。", "Review seconds spent on each slide."),
      {},
      () => {
        const times = JSON.parse(
          localStorage.getItem("studio.timing." + d.slides[0].id) || "{}",
        );
        return d.slides.map((s, i) => ({
          page: i + 1,
          seconds: times[s.id] || 0,
          over: (times[s.id] || 0) > budget.current,
        }));
      },
      "view",
    ),
  };
  useStudio("ppt", {
    checkpoint: () => d,
    restore: (state) => h.change(state as typeof d),
    locate: (path) => {
      const m = /^slides\[(\d+)\](?:\.items\[(\d+)\])?/.exec(path);
      if (m) {
        go(Number(m[1]) - 1);
        const it = d.slides[Number(m[1]) - 1]?.items[Number(m[2]) - 1];
        if (it) select(it.id);
      }
    },
    restoreParts: (before, after) => {
      const a = before as typeof d,
        b = after as typeof d;
      if (
        a.slides.length !== b.slides.length ||
        d.slides.length !== b.slides.length ||
        a.slides.some(
          (s, i) => s.id !== b.slides[i].id || s.id !== d.slides[i].id,
        ) ||
        d.theme !== b.theme ||
        d.repeated !== b.repeated
      )
        throw Error("Conflict: structure or theme changed");
      const conflicts: number[] = [],
        restored: number[] = [];
      const slides = d.slides.map((s, i) => {
        if (a.slides[i] === b.slides[i]) return s;
        if (s !== b.slides[i]) {
          conflicts.push(i + 1);
          return s;
        }
        restored.push(i + 1);
        return a.slides[i];
      });
      if (!restored.length) throw Error("Conflict: edited slides");
      h.change({ ...d, theme: a.theme, repeated: a.repeated, slides });
      return { restored, conflicts };
    },
    preview: () => document.querySelector(".board .slideSurface"),

    key: h.instance,
    version: d,
    ready: h.ready,
    save: disk.agentSave,
    read: (a) => {
      const i = slideIndex(a.page),
        s = d.slides[i];
      return {
        title: d.title,
        slides: d.slides.map((s, i) => ({
          id: s.id,
          page: i + 1,
          heading: s.items.find((v) => v.kind === "text")?.value.slice(0, 80),
        })),
        current: index + 1,
        selection,
        page: i + 1,
        notes: s.notes,
        items: s.items.map((v) => ({
          ...v,
          value: v.kind === "image" ? "[image]" : v.value,
        })),
        disk: disk.statusKey,
      };
    },
    commands: {
      ...more,
      openFile: openAction(disk, openDeck),
      preview: action(
        "page: one-based page number",
        (a) => go(slideIndex(a.page)),
        "view",
      ),
      edit: action(
        "page (one-based), ops: array of {op:align,ids,mode:left|right|center|top|bottom|middle|spaceX|spaceY}, {op:patch,id,text?,x?,y?,w?,h?,size?,color?,bold?}, {op:add,kind:text|image|rect|ellipse,text?,data?:imageDataURL,x,y,w,h}, {op:notes,text}. Coordinates 1280x720. One undo.",
        (a) => {
          const i = slideIndex(a.page),
            out = editSlide(d.slides[i], a.ops);
          h.change({
            ...d,
            slides: d.slides.map((s, j) => (i === j ? out.page : s)),
          });
          go(i);
          select(out.ids[0] || "", out.ids.slice(1));
          return { affected: out.ids, page: i + 1 };
        },
      ),
      addPage: action("Insert a blank slide after current", () =>
        insert(slide(page.bg)),
      ),
      undo: action("Undo one edit", h.undo),
      redo: action("Redo", h.redo),
    },
  });
  if (!h.ready) return null;
  if (present)
    return (
      <div className="show" onClick={() => go(index + 1)}>
        <Canvas page={page} />
        <div className="line" onClick={(e) => e.stopPropagation()}>
          <Icon
            label={t("上一页", "Previous Slide")}
            onClick={() => go(index - 1)}
          >
            <ChevronLeft />
          </Icon>
          {index + 1} / {d.slides.length}
          <Icon label={t("下一页", "Next Slide")} onClick={() => go(index + 1)}>
            <ChevronRight />
          </Icon>
          <Icon label={t("退出放映", "Exit Slideshow")} onClick={stop}>
            <X />
          </Icon>
        </div>
      </div>
    );
  return (
    <div className="shell" style={{ fontFamily: d.theme?.font }}>
      <Header
        title={d.title}
        rename={(title) => h.change({ ...d, title }, false)}
        leading={
          <>
            <Files
              accept=".pptx"
              reset={reset}
              open={openDeck}
              pick={disk.pick ? () => disk.pick!(openDeck) : undefined}
              pickNative={
                disk.pickNative ? () => disk.pickNative!(openDeck) : undefined
              }
              extra={
                <>
                  <button onClick={() => void disk.save()}>
                    {t("保存", "Save")} <small>Ctrl+S</small>
                  </button>
                  <button onClick={() => void disk.save(true)}>
                    {t("另存为…", "Save As…")} <small>Ctrl+Shift+S</small>
                  </button>
                  <button
                    onClick={() => {
                      if (
                        !confirm(
                          t(
                            "用示例替换当前演示文稿？",
                            "Replace current presentation with sample?",
                          ),
                        ) ||
                        !disk.bind()
                      )
                        return;
                      h.replace(starter());
                      go(0);
                    }}
                  >
                    {t("载入示例", "Load Sample")}
                  </button>
                </>
              }
            />
            <History history={h} />
            <button
              className="pptSave"
              title={`${t("保存到本地", "Save to disk")} · Ctrl+S · ${disk.filename ?? pptName(d.title)}`}
              onClick={() => void disk.save()}
              data-status={disk.status}
              aria-label={t("保存演示文稿", "Save presentation")}
            >
              {disk.statusKey === "saved" ? (
                <Check />
              ) : disk.statusKey === "error" ? (
                <AlertCircle />
              ) : (
                <Save />
              )}
              <span role="status">{disk.status}</span>
            </button>
          </>
        }
      >
        <button
          onClick={() => {
            play(true);
            void document.documentElement.requestFullscreen().catch(() => {});
          }}
        >
          <Play />
          {t("放映", "Present")}
        </button>
        <Export items={{ [pptName(d.title)]: () => exportDeck(d) }} />
        <Tools tools={more} />
      </Header>
      <div className="toolbar">
        <button onClick={() => insert(slide(page.bg))}>
          <Plus />
          {t("新幻灯片", "New Slide")}
        </button>
        <Icon label={t("复制幻灯片", "Duplicate Slide")} onClick={clonePage}>
          <Copy />
        </Icon>
        <Icon
          label={t("删除幻灯片", "Delete Slide")}
          disabled={d.slides.length === 1}
          onClick={() => {
            h.change({ ...d, slides: d.slides.filter((x) => x !== page) });
            go(index - 1);
          }}
        >
          <Trash2 />
        </Icon>
        <div className="divider" />
        <button
          onClick={() => {
            const txt = shape(
              "text",
              350,
              300,
              580,
              110,
              "#222222",
              t("双击编辑文字", "Double-click to edit"),
              48,
              true,
            );
            add(txt);
            edit(txt.id);
          }}
        >
          <Type />
          {t("文本", "Text")}
        </button>
        <button
          onClick={() => add(shape("rect", 400, 210, 400, 270, "#d68356"))}
        >
          <Square />
          {t("矩形", "Rectangle")}
        </button>
        <button
          onClick={() => add(shape("ellipse", 486, 210, 300, 300, "#8cbab0"))}
        >
          <Circle />
          {t("圆形", "Ellipse")}
        </button>
        <button
          onClick={() =>
            run(async () => {
              const [f] = await choose("image/png,image/jpeg,image/webp");
              if (f)
                add(
                  shape(
                    "image",
                    320,
                    180,
                    640,
                    360,
                    "#ffffff",
                    await dataURL(f),
                  ),
                );
            })
          }
        >
          <ImagePlus />
          {t("图片", "Image")}
        </button>
        <div className="fill" />
        {selection.length > 1 && (
          <button
            onClick={group}
            title={t(
              "编组保存在 Studio 草稿中",
              "Groups are stored in Studio drafts",
            )}
          >
            {item?.group ? t("解组", "Ungroup") : t("编组", "Group")}
          </button>
        )}
        {item?.kind === "text" && (
          <button
            onClick={() => {
              const node = document.querySelector<HTMLElement>(
                ".board .selectedObj span",
              );
              if (!node) return;
              const size = Math.max(
                8,
                Math.floor(
                  item.size *
                    Math.min(
                      1,
                      item.h / node.scrollHeight,
                      item.w / node.scrollWidth,
                    ),
                ),
              );
              if (size !== item.size) patch(item.id, { size });
            }}
          >
            {t("缩字适应", "Fit text")}
          </button>
        )}
        {selection.length > 0 && (
          <select
            aria-label={t("对齐与分布", "Arrange")}
            value=""
            onChange={(e) =>
              update({ items: arrange(page.items, selection, e.target.value) })
            }
          >
            <option disabled value="">
              {t("对齐与分布", "Arrange")}
            </option>
            {[
              "left",
              "center",
              "right",
              "top",
              "middle",
              "bottom",
              "spaceX",
              "spaceY",
            ].map((v, i) => (
              <option
                key={v}
                value={v}
                disabled={i >= 6 && selection.length < 3}
              >
                {t(
                  [
                    "左对齐",
                    "水平居中",
                    "右对齐",
                    "顶端对齐",
                    "垂直居中",
                    "底端对齐",
                    "水平等距",
                    "垂直等距",
                  ][i],
                  v,
                )}
              </option>
            ))}
          </select>
        )}
        <button aria-pressed={side} onClick={() => panel(!side)}>
          {t("格式", "Format")}
        </button>
      </div>
      <div className="deckWork fill">
        <aside className="pane slides">
          {d.slides.map((s, i) => (
            <button
              key={s.id}
              draggable
              onDragStart={(e) => {
                go(i);
                e.dataTransfer.setData("text/plain", String(i));
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                move(i);
              }}
              className={i === index ? "chosen" : ""}
              onClick={() => go(i)}
              aria-label={t("幻灯片 ", "Slide ") + (i + 1)}
            >
              <small>{i + 1}</small>
              <Canvas page={s} />
            </button>
          ))}
          <div className="line">
            <Icon
              label={t("上移页面", "Move Slide Up")}
              disabled={!index}
              onClick={() => move(index - 1)}
            >
              <ChevronUp />
            </Icon>
            <Icon
              label={t("下移页面", "Move Slide Down")}
              disabled={index === d.slides.length - 1}
              onClick={() => move(index + 1)}
            >
              <ChevronDown />
            </Icon>
          </div>
        </aside>
        <section className="central fill">
          <div className="board fill" onPointerDown={marquee}>
            <Canvas page={page}>
              {page.items.map((it) => (
                <div
                  key={it.id}
                  style={block(it)}
                  className={
                    "object editable " +
                    (selection.includes(it.id) ? "selectedObj" : "")
                  }
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    drag(e, it);
                  }}
                  onDoubleClick={() => {
                    if (it.kind === "text") edit(it.id);
                  }}
                >
                  {text === it.id ? (
                    <textarea
                      autoFocus
                      onFocus={(e) => e.target.select()}
                      value={it.value}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") edit("");
                      }}
                      onChange={(e) => patch(it.id, { value: e.target.value })}
                      onBlur={() => edit("")}
                    />
                  ) : (
                    content(it)
                  )}
                  {it === item && (
                    <i
                      className="resize"
                      onPointerDown={(e) => drag(e, it, true)}
                    />
                  )}
                </div>
              ))}
              {box && (
                <i
                  style={{
                    ...box,
                    position: "absolute",
                    background: "#297dff24",
                    border: "1px solid #297dff",
                    pointerEvents: "none",
                  }}
                />
              )}
              {guides.x !== undefined && (
                <i
                  style={{
                    position: "absolute",
                    left: guides.x,
                    top: 0,
                    height: 720,
                    borderLeft: "2px dashed #fb4387",
                    pointerEvents: "none",
                  }}
                />
              )}
              {guides.y !== undefined && (
                <i
                  style={{
                    position: "absolute",
                    top: guides.y,
                    left: 0,
                    width: 1280,
                    borderTop: "2px dashed #fb4387",
                    pointerEvents: "none",
                  }}
                />
              )}
            </Canvas>
          </div>
          {notes && (
            <textarea
              className="notes"
              placeholder={t("添加演讲者备注…", "Add speaker notes…")}
              value={page.notes}
              onChange={(e) => update({ notes: e.target.value })}
            />
          )}
        </section>
        {side && (
          <aside className="pane right stack inspector">
            <div className="line">
              <h3>
                {item
                  ? t("对象格式", "Object Format")
                  : t("幻灯片格式", "Slide Format")}
              </h3>
              <div className="fill" />
              <Icon
                label={t("关闭格式", "Close Format")}
                onClick={() => panel(false)}
              >
                <X />
              </Icon>
            </div>
            <label className="line">
              {t("背景色", "Background")}
              <span className="fill" />
              <input
                type="color"
                value={page.bg}
                onChange={(e) => update({ bg: e.target.value })}
              />
            </label>
            {item ? (
              <>
                {item.kind === "image" && (
                  <>
                    <button onClick={() => patch(item.id, { fit: !item.fit })}>
                      {item.fit ? t("填充", "Fill") : t("适应", "Fit")}
                    </button>
                    {!item.fit &&
                      (["fx", "fy"] as const).map((k) => (
                        <label key={k}>
                          {k === "fx" ? "X" : "Y"}
                          <input
                            type="range"
                            min="0"
                            max="100"
                            value={item[k] ?? 50}
                            onChange={(e) =>
                              patch(item.id, { [k]: +e.target.value })
                            }
                          />
                        </label>
                      ))}
                  </>
                )}
                {item.kind !== "image" && (
                  <label className="line">
                    {t("颜色", "Color")}
                    <span className="fill" />
                    <input
                      type="color"
                      value={item.color}
                      onChange={(e) =>
                        patch(item.id, { color: e.target.value })
                      }
                    />
                  </label>
                )}
                {item.kind === "text" && (
                  <>
                    <textarea
                      aria-label={t("文字内容", "Text content")}
                      value={item.value}
                      onChange={(e) =>
                        patch(item.id, { value: e.target.value })
                      }
                    />
                    <div className="line">
                      <input
                        type="number"
                        aria-label={t("字号", "Font size")}
                        min={6}
                        max={300}
                        value={item.size}
                        onChange={(e) =>
                          patch(item.id, { size: Math.max(1, +e.target.value) })
                        }
                      />
                      <Icon
                        label={t("粗体", "Bold")}
                        active={item.bold}
                        onClick={() => patch(item.id, { bold: !item.bold })}
                      >
                        <Bold />
                      </Icon>
                      <Icon
                        label={t("斜体", "Italic")}
                        active={item.italic}
                        onClick={() => patch(item.id, { italic: !item.italic })}
                      >
                        <Italic />
                      </Icon>
                    </div>
                    <div className="line">
                      {[AlignLeft, AlignCenter, AlignRight].map((G, i) => (
                        <Icon
                          label={
                            [
                              t("左对齐", "Align Left"),
                              t("居中", "Align Center"),
                              t("右对齐", "Align Right"),
                            ][i]
                          }
                          key={i}
                          onClick={() =>
                            patch(item.id, {
                              align: (["left", "center", "right"] as const)[i],
                            })
                          }
                        >
                          <G />
                        </Icon>
                      ))}
                    </div>
                  </>
                )}
                <div className="coords">
                  {(["x", "y", "w", "h", "rotate"] as const).map((k, i) => (
                    <label key={k}>
                      {
                        [
                          t("水平位置", "X"),
                          t("垂直位置", "Y"),
                          t("宽度", "Width"),
                          t("高度", "Height"),
                          t("旋转角度", "Rotation"),
                        ][i]
                      }
                      <input
                        type="number"
                        value={Math.round(item[k])}
                        onChange={(e) =>
                          patch(item.id, {
                            [k]: Math.max(
                              k === "w" || k === "h" ? 1 : -4096,
                              Math.min(4096, +e.target.value),
                            ),
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
                <div className="line">
                  <Icon
                    label={t("置于顶层", "Bring to Front")}
                    onClick={() =>
                      update({
                        items: [
                          ...page.items.filter(
                            (x) => !selection.includes(x.id),
                          ),
                          item,
                        ],
                      })
                    }
                  >
                    <ArrowUpToLine />
                  </Icon>
                  <Icon
                    label={t("置于底层", "Send to Back")}
                    onClick={() =>
                      update({
                        items: [
                          item,
                          ...page.items.filter(
                            (x) => !selection.includes(x.id),
                          ),
                        ],
                      })
                    }
                  >
                    <ArrowDownToLine />
                  </Icon>
                  <Icon label={t("复制对象", "Duplicate")} onClick={duplicate}>
                    <Copy />
                  </Icon>
                  <Icon label={t("删除对象", "Delete")} onClick={remove}>
                    <Trash2 />
                  </Icon>
                </div>
              </>
            ) : (
              <>
                <h3>{t("版式", "Layout")}</h3>
                {[
                  t("空白", "Blank"),
                  t("标题与正文", "Title & Body"),
                  t("左右分栏", "Two Columns"),
                ].map((v, i) => (
                  <button
                    className="layoutOption"
                    key={i}
                    onClick={() => {
                      if (page.items.length) {
                        if (!i) return;
                        const texts = page.items.filter(
                          (it) => it.kind === "text",
                        );
                        update({
                          items: page.items.map((it) => {
                            if (it === texts[0])
                              return { ...it, x: 76, y: 54, w: 1120, h: 110 };
                            if (it === texts[1])
                              return {
                                ...it,
                                x: 76,
                                y: 195,
                                w: i === 2 ? 510 : 1120,
                                h: 440,
                              };
                            if (
                              i === 2 &&
                              it.kind === "image" &&
                              it === page.items.find((x) => x.kind === "image")
                            )
                              return {
                                ...it,
                                x: 650,
                                y: 195,
                                w: 550,
                                h: 440,
                                fit: true,
                              };
                            return it;
                          }),
                        });
                        return;
                      }
                      const items = i
                        ? [
                            shape(
                              "text",
                              78,
                              90,
                              1050,
                              120,
                              "#1e3845",
                              t("演示标题", "Slide Title"),
                              66,
                              true,
                            ),
                            shape(
                              "text",
                              80,
                              250,
                              i === 1 ? 1120 : 500,
                              300,
                              "#294a5c",
                              t("双击编辑内容", "Double-click to edit"),
                              34,
                            ),
                          ]
                        : [];
                      if (i === 2)
                        items.push(
                          shape("rect", 650, 200, 560, 420, "#c9d9dd"),
                        );
                      update({ bg: "#ffffff", items });
                    }}
                  >
                    {v}
                  </button>
                ))}
                <small>
                  {t(
                    "单击选择对象，拖动调整位置。双击文本即可编辑。",
                    "Click to select, drag to move. Double-click text to edit.",
                  )}
                </small>
              </>
            )}
          </aside>
        )}
      </div>
      <footer className="foot">
        {t(
          `第 ${index + 1} 页，共 ${d.slides.length} 页`,
          `Slide ${index + 1} of ${d.slides.length}`,
        )}
        <span className="fill" />
        {h.statusKey === "saved"
          ? t("草稿已自动保存", "Draft auto-saved")
          : h.statusKey === "saving"
            ? t("正在保存草稿…", "Saving draft…")
            : h.status}
        <button onClick={() => note(!notes)}>
          <StickyNote />
          {t("备注", "Notes")}
        </button>
      </footer>
    </div>
  );
}
mount("ppt", Slides);
