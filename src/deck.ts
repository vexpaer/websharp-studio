import {
  scatterX,
  series,
  type Plot,
  preview,
  prepareSlides,
  addGraphic,
  parseChart,
} from "./pptParts";
import pptxgen from "pptxgenjs";
import JSZip from "jszip";
import { uid } from "./common";
import { L } from "./i18n";
import { scene } from "./scenes";
export type Item = {
  id: string;
  kind: "text" | "rect" | "ellipse" | "image";
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  size: number;
  bold: boolean;
  italic: boolean;
  align: "left" | "center" | "right";
  value: string;
  rotate: number;
  fit?: boolean;
  fx?: number;
  fy?: number;
  group?: string;
  sourceIndex?: number;
  plot?: Plot;
  repeated?: "logo" | "footer";
};
export type Slide = {
  cloneOf?: string;
  id: string;
  bg: string;
  items: Item[];
  notes: string;
};
export type Deck = {
  theme?: { font: string; color: string };
  repeated?: Item[];
  title: string;
  slides: Slide[];
  source?: {
    bytes: ArrayBuffer;
    sx: number;
    sy: number;
    pages: { path: string; notes?: string; original: Slide }[];
  };
};
export function shape(
  kind: Item["kind"],
  x: number,
  y: number,
  w: number,
  h: number,
  color = "#132d40",
  value = "",
  size = 34,
  bold = false,
): Item {
  return {
    id: uid(),
    kind,
    x,
    y,
    w,
    h,
    color,
    value,
    size,
    bold,
    rotate: 0,
    italic: false,
    align: "left",
  };
}
export const slide = (bg = "#ffffff", items: Item[] = []): Slide => ({
  id: uid(),
  bg,
  items,
  notes: "",
});
export function starter(): Deck {
  const img = (i: number, x = 0, y = 0, w = 1280, h = 720) =>
    shape("image", x, y, w, h, "#ffffff", scene(i));
  const txt = (
    text: string,
    x: number,
    y: number,
    w: number,
    size: number,
    c = "#ffffff",
    b = false,
  ) => shape("text", x, y, w, Math.round(size * 1.7), c, text, size, b);
  return {
    title: L("去看海的路上", "Journey to the Coast"),
    slides: [
      slide("#233044", [
        img(0),
        txt(
          L("去看海的路上", "Journey to the Coast"),
          86,
          114,
          940,
          90,
          "#ffffff",
          true,
        ),
        txt("A JOURNEY TO THE COAST", 94, 258, 660, 26),
        txt(
          L("十月  /  东岸手记", "October  /  East Shore Notes"),
          94,
          596,
          860,
          23,
        ),
      ]),
      slide("#f7f5ef", [
        img(1, 650, 0, 630, 720),
        txt(L("海岸与风", "Coast & Wind"), 76, 206, 520, 68, "#183941", true),
        shape(
          "text",
          78,
          342,
          500,
          200,
          "#37575b",
          L(
            "每一段海岸都有自己的节奏。\n当潮水退去，岩石、沙纹和风的方向，\n都比地图上的线条更清楚。",
            "Every coastline keeps its own rhythm.\nWhen the tide recedes, rocks, ripples, and wind\nspeak clearer than lines on any map.",
          ),
          27,
        ),
      ]),
      slide("#19363d", [
        txt(
          L("从清晨到日落", "From Dawn to Dusk"),
          72,
          70,
          1040,
          56,
          "#ffffff",
          true,
        ),
        ...[
          L("薄雾", "Mist"),
          L("暮色", "Dusk"),
          L("月升", "Moonrise"),
        ].flatMap((a, i) => [
          img([1, 0, 2][i], 74 + i * 388, 220, 356, 274),
          txt(a, 76 + i * 388, 524, 340, 32),
        ]),
      ]),
      slide("#182242", [
        img(2),
        txt(
          L("下一站，沿岸向北。", "Next stop, north along the shore."),
          80,
          130,
          1150,
          69,
          "#ffffff",
          true,
        ),
      ]),
    ],
  };
}
export async function exportDeck(deck: Deck) {
  if (deck.source) {
    const saved = await patchDeck(deck, deck.source);
    if (saved) return saved;
    if (
      !confirm(
        L(
          "本次结构修改需要重建 PPTX，部分高级对象可能丢失。确认继续？",
          "This change needs a rebuild and may discard unsupported objects. Continue?",
        ),
      )
    )
      throw new DOMException("Cancelled", "AbortError");
  }
  const ppt = new pptxgen();
  ppt.layout = "LAYOUT_WIDE";
  ppt.title = deck.title;
  ppt.author = "Web#";
  if (deck.theme)
    ppt.theme = {
      headFontFace: deck.theme.font,
      bodyFontFace: deck.theme.font,
    };
  for (const page of deck.slides) {
    const s = ppt.addSlide();
    s.background = { color: page.bg.slice(1) };
    s.addNotes(page.notes);
    for (const it of page.items) {
      const o = {
        x: it.x / 96,
        y: it.y / 96,
        w: it.w / 96,
        h: it.h / 96,
        rotate: it.rotate,
      };
      const color = it.color.slice(1);
      if (it.plot) {
        const data = series(it.plot.csv);
        if (it.plot.kind === "scatter")
          s.addChart(
            ppt.ChartType.scatter,
            [
              { name: "X", values: scatterX(data[0].labels) },
              ...data.map(({ name, values }) => ({ name, values })),
            ],
            { ...o, showLegend: true, lineSize: 0, lineDataSymbol: "circle" },
          );
        else
          s.addChart(
            it.plot.kind === "line" ? ppt.ChartType.line : ppt.ChartType.bar,
            data,
            { ...o, showLegend: true, barDir: "col" },
          );
      } else if (it.kind === "text")
        s.addText(it.value, {
          ...o,
          fontFace: deck.theme?.font ?? "Microsoft YaHei",
          fontSize: it.size * 0.75,
          bold: it.bold,
          italic: it.italic,
          align: it.align,
          valign: "middle",
          margin: 0,
          color,
          paraSpaceAfter: 0,
          breakLine: false,
        });
      else if (it.kind === "image") {
        const image = new Image();
        image.src = it.value;
        await image.decode();
        const c = document.createElement("canvas");
        c.width = it.w * 1.5;
        c.height = it.h * 1.5;
        const z = (it.fit ? Math.min : Math.max)(
          c.width / image.width,
          c.height / image.height,
        );
        c.getContext("2d")!.drawImage(
          image,
          (c.width - image.width * z) * ((it.fx ?? 50) / 100),
          (c.height - image.height * z) * ((it.fy ?? 50) / 100),
          image.width * z,
          image.height * z,
        );
        s.addImage({ ...o, data: c.toDataURL("image/png") });
      } else
        s.addShape(
          it.kind === "ellipse" ? ppt.ShapeType.ellipse : ppt.ShapeType.rect,
          { ...o, line: { transparency: 100 }, fill: { color } },
        );
    }
  }
  return (await ppt.write({ outputType: "blob" })) as Blob;
}
export async function importDeck(file: File): Promise<Deck> {
  const bytes = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(bytes);
  async function xml(path: string) {
    return new DOMParser().parseFromString(
      (await zip.file(path)?.async("string")) || "<root/>",
      "application/xml",
    );
  }
  const all = (n: Document | Element, k: string) =>
    Array.from(n.getElementsByTagNameNS("*", k));
  const one = (n: Document | Element, k: string) => all(n, k)[0];
  const attr = (e: Element | undefined, k: string, f = "") =>
    e?.getAttribute(k) || f;
  const readColor = (e: Element | undefined, f: string) => {
    const v = e && attr(one(e, "srgbClr"), "val");
    return v && /^[a-f0-9]{6}$/i.test(v) ? "#" + v : f;
  };
  const pres = await xml("ppt/presentation.xml"),
    sz = one(pres, "sldSz");
  const sx = 1280 / Number(attr(sz, "cx", "12192000")),
    sy = 720 / Number(attr(sz, "cy", "6858000"));
  const slides: Slide[] = [];
  const pages: NonNullable<Deck["source"]>["pages"] = [];
  const refs = all(
    await xml("ppt/_rels/presentation.xml.rels"),
    "Relationship",
  );
  const order = all(pres, "sldId");
  const paths = order.length
    ? order.map((node) => {
        const target = attr(
          refs.find((r) => attr(r, "Id") === attr(node, "r:id")),
          "Target",
        );
        const path = new URL(
          target,
          "https://package.invalid/ppt/",
        ).pathname.slice(1);
        if (!target || !zip.file(path))
          throw Error(L("幻灯片关系缺失", "Missing slide relationship"));
        return path;
      })
    : Object.keys(zip.files)
        .filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))
        .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  for (const path of paths) {
    const doc = await xml(path),
      page = slide(readColor(one(doc, "bg"), "#ffffff")),
      name = path.split("/").pop();
    const folder = path.slice(0, path.lastIndexOf("/") + 1);
    const resolvePart = (relative: string) =>
      new URL(relative, "https://package.invalid/" + folder).pathname.slice(1);
    const relationships = all(
      await xml(folder + "_rels/" + name + ".rels"),
      "Relationship",
    );
    const rel = (id: string) =>
      attr(
        relationships.find((r) => attr(r, "Id") === id),
        "Target",
      );
    const tree = one(doc, "spTree");
    if (!tree) continue;
    for (const [sourceIndex, el] of [...tree.children].entries()) {
      if (el.localName === "graphicFrame" && one(el, "chart")) {
        const plot = await parseChart(
          zip,
          resolvePart(rel(attr(one(el, "chart"), "r:id"))),
        ).catch(() => undefined);
        if (plot)
          try {
            const tr = one(el, "xfrm"),
              o = one(tr, "off"),
              e = one(tr, "ext");
            const it = shape(
              "image",
              +attr(o, "x") * sx,
              +attr(o, "y") * sy,
              +attr(e, "cx") * sx,
              +attr(e, "cy") * sy,
              "#222222",
              preview(plot),
            );
            page.items.push({ ...it, plot, sourceIndex });
          } catch {}
        continue;
      }
      if (!["pic", "sp"].includes(el.localName)) continue;
      const tr = one(el, "xfrm");
      if (!tr) continue;
      const start = one(tr, "off"),
        extent = one(tr, "ext");
      const value = all(el, "p")
        .map((p) =>
          all(p, "t")
            .map((t) => t.textContent)
            .join(""),
        )
        .join("\n")
        .trim();
      const style = one(el, "rPr"),
        alignment = attr(one(el, "pPr"), "algn");
      const it = shape(
        el.localName === "pic"
          ? "image"
          : value
            ? "text"
            : attr(one(el, "prstGeom"), "prst") === "ellipse"
              ? "ellipse"
              : "rect",
        +attr(start, "x") * sx,
        +attr(start, "y") * sy,
        +attr(extent, "cx") * sx,
        +attr(extent, "cy") * sy,
        readColor(
          value ? style : one(el, "spPr"),
          value ? "#242424" : "#8aa4b8",
        ),
        value,
        +attr(style, "sz", "2400") / 75,
        attr(style, "b") === "1",
      );
      it.sourceIndex = sourceIndex;
      it.rotate = +attr(tr, "rot") / 60000;
      it.italic = attr(style, "i") === "1";
      it.align =
        alignment === "ctr" ? "center" : alignment === "r" ? "right" : "left";
      if (it.kind === "image") {
        const target = resolvePart(rel(attr(one(el, "blip"), "r:embed")));
        const ext = target.split(".").pop()?.toLowerCase();
        if (
          !ext ||
          !["png", "jpg", "jpeg", "gif", "webp"].includes(ext) ||
          !zip.file(target)
        )
          continue;
        it.value =
          "data:image/" +
          (ext === "jpg" ? "jpeg" : ext) +
          ";base64," +
          (await zip.file(target)!.async("base64"));
      }
      if (it.w > 0 && it.h > 0) page.items.push(it);
    }
    const notes = relationships.find((x) =>
      attr(x, "Type").endsWith("/notesSlide"),
    );
    if (notes) {
      const note = await xml(resolvePart(attr(notes, "Target")));
      page.notes = all(note, "sp")
        .filter((el) => attr(one(el, "ph"), "type") === "body")
        .flatMap((el) => all(el, "t").map((t) => t.textContent))
        .join("\n");
    }
    pages.push({
      path,
      notes: notes ? resolvePart(attr(notes, "Target")) : undefined,
      original: page,
    });
    slides.push(page);
  }
  if (!slides.length)
    throw Error(L("未找到可编辑的幻灯片", "No editable slides found"));
  return {
    title: file.name.replace(/\.pptx$/i, ""),
    slides,
    source: { bytes, pages, sx, sy },
  };
}

// Preserve untouched parts and slide relationships, including unsupported objects.
async function patchDeck(
  deck: Deck,
  src: NonNullable<Deck["source"]>,
): Promise<Blob | null> {

  const zip = await JSZip.loadAsync(src.bytes);
  const load = async (path: string) =>
    new DOMParser().parseFromString(
      await zip.file(path)!.async("string"),
      "application/xml",
    );
  const save = (path: string, x: Document) =>
    zip.file(path, new XMLSerializer().serializeToString(x));
  const all = (el: Document | Element, name: string) =>
    Array.from(el.getElementsByTagNameNS("*", name));
  const one = (el: Document | Element, name: string) => all(el, name)[0];
  function text(el: Element, value: string) {
    const ts = all(el, "t");
    if (!ts.length) {
      const p = one(el, "p");
      if (!p) return false;
      const ns = "http://schemas.openxmlformats.org/drawingml/2006/main";
      const run = p.ownerDocument.createElementNS(ns, "a:r"),
        t = p.ownerDocument.createElementNS(ns, "a:t");
      run.append(t);
      p.insertBefore(run, one(p, "endParaRPr") ?? null);
    }
    const lines = value.split("\n");
    if (lines.length > 1 && lines.length !== all(el, "p").length) return false;
    for (const [i, p] of all(el, "p").entries()) {
      const runs = all(p, "t");
      if (!runs.length && lines[i]) return false;
      for (const [j, t] of runs.entries())
        t.textContent = j === 0 ? lines[i] || "" : "";
    }
    return true;
  }
  const prepared = await prepareSlides(deck, src, zip);
  if (!prepared) return null;
  async function graphic(it: Item, path: string) {
    const tmp = await exportDeck({
      title: "Graphic",
      slides: [
        slide("#ffffff", [
          {
            ...it,
            x: it.x / (9525 * src.sx),
            y: it.y / (9525 * src.sy),
            w: it.w / (9525 * src.sx),
            h: it.h / (9525 * src.sy),
          },
        ]),
      ],
    });
    const part = await JSZip.loadAsync(await tmp.arrayBuffer());
    const temp = new DOMParser().parseFromString(
      await part.file("ppt/slides/slide1.xml")!.async("string"),
      "application/xml",
    );
    const elem = one(
      temp,
      it.plot ? "graphicFrame" : it.kind === "image" ? "pic" : "sp",
    );
    if (it.kind === "image")
      await addGraphic(zip, path, elem, it.value, it.plot, part);
    return elem;
  }
  for (const page of deck.slides) {
    const { path, notes, original } = prepared.get(page.id)!;
    if (JSON.stringify(page) === JSON.stringify(original)) continue;

    if (page.notes !== original.notes) {
      if (!notes || !zip.file(notes)) return null;
      const xml = await load(notes),
        body = all(xml, "sp").find(
          (el) => one(el, "ph")?.getAttribute("type") === "body",
        );
      if (!body || !text(body, page.notes)) return null;
      save(notes, xml);
    }
    const doc = await load(path),
      tree = one(doc, "spTree"),
      children = [...tree.children];
    if (page.bg !== original.bg) {
      const parent = one(doc, "cSld"),
        bg = new DOMParser().parseFromString(
          '<p:bg xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:bgPr><a:solidFill><a:srgbClr val="' +
            page.bg.slice(1) +
            '"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>',
          "application/xml",
        ).documentElement;
      one(parent, "bg")?.remove();
      parent.prepend(doc.importNode(bg, true));
    }
    const before = original.items.filter((x) =>
      page.items.some((y) => y.id === x.id),
    );
    if (before.some((x, i) => x.id !== page.items[i]?.id)) return null;
    for (const old of original.items) {
      const it = page.items.find((i) => i.id === old.id);
      const el = children[old.sourceIndex!];
      if (!it) {
        el.remove();
        continue;
      }
      if (
        it.kind === "image" &&
        (it.value !== old.value ||
          it.plot?.csv !== old.plot?.csv ||
          it.fx !== old.fx ||
          it.fy !== old.fy ||
          it.fit !== old.fit)
      ) {
        if (
          it.plot ||
          it.fit !== old.fit ||
          it.fx !== old.fx ||
          it.fy !== old.fy
        ) {
          const fresh = await graphic(it, path);
          one(fresh, "cNvPr").setAttribute(
            "id",
            one(el, "cNvPr").getAttribute("id")!,
          );
          el.replaceWith(doc.importNode(fresh, true));
          continue;
        }
        await addGraphic(zip, path, el, it.value);
      }
      if (it.color !== old.color && it.kind === "text") {
        const styles = all(el, "rPr");
        if (!styles.length) return null;
        for (const style of styles) {
          const ns = style.namespaceURI,
            fill = doc.createElementNS(ns, "a:solidFill"),
            rgb = doc.createElementNS(ns, "a:srgbClr");
          rgb.setAttribute("val", it.color.slice(1));
          fill.append(rgb);
          one(style, "solidFill")?.remove();
          style.prepend(fill);
        }
      }
      if (
        it.kind !== old.kind ||
        it.fit !== old.fit ||
        it.fx !== old.fx ||
        it.fy !== old.fy ||
        (it.kind !== "text" && it.color !== old.color) ||
        it.align !== old.align
      )
        return null;
      if (
        it.kind !== "image" &&
        it.value !== old.value &&
        (it.kind !== "text" || !text(el, it.value))
      )
        return null;
      const tr = one(el, "xfrm"),
        off = one(tr, "off"),
        ext = one(tr, "ext");
      if (it.x !== old.x)
        off.setAttribute("x", String(Math.round(it.x / src.sx)));
      if (it.y !== old.y)
        off.setAttribute("y", String(Math.round(it.y / src.sy)));
      if (it.w !== old.w)
        ext.setAttribute("cx", String(Math.round(it.w / src.sx)));
      if (it.h !== old.h)
        ext.setAttribute("cy", String(Math.round(it.h / src.sy)));
      if (it.rotate !== old.rotate)
        tr.setAttribute("rot", String(Math.round(it.rotate * 60000)));
      if (
        it.bold !== old.bold ||
        it.size !== old.size ||
        it.italic !== old.italic
      ) {
        const styles = all(el, "rPr");
        if (!styles.length) return null;
        for (const style of styles) {
          if (it.bold !== old.bold)
            style.setAttribute("b", it.bold ? "1" : "0");
          if (it.italic !== old.italic)
            style.setAttribute("i", it.italic ? "1" : "0");
          if (it.size !== old.size)
            style.setAttribute("sz", String(Math.round(it.size * 75)));
        }
      }
    }
    const added = page.items.slice(before.length);
    if (added.length) {
      let next =
        Math.max(
          1,
          ...all(tree, "cNvPr").map((x) => Number(x.getAttribute("id"))),
        ) + 1;
      for (const it of added) {
        const shape = await graphic(it, path);
        one(shape, "cNvPr").setAttribute("id", String(next++));
        tree.append(doc.importNode(shape, true));
      }
    }
    save(path, doc);
  }
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}
