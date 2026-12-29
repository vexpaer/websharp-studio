import JSZip from "jszip";
import type { Deck, Slide } from "./deck";
import Papa from "papaparse";
export type Plot = { csv: string; kind: string };
export function series(csv: string) {
  const [head, ...rows] = Papa.parse<string[]>(csv.trim(), {
    skipEmptyLines: true,
  }).data;
  if (
    !head ||
    head.length < 2 ||
    !rows.length ||
    rows.some(
      (x) =>
        x.length !== head.length ||
        x.slice(1).some((y) => !y.trim() || !Number.isFinite(+y)),
    )
  )
    throw Error("CSV 需要表头、分类列和数值列");
  return head
    .slice(1)
    .map((name, i) => ({
      name,
      labels: rows.map((x) => x[0]),
      values: rows.map((x) => +x[i + 1]),
    }));
}
export function scatterX(labels: string[]) {
  if (labels.some((v) => !v.trim() || !Number.isFinite(Number(v))))
    throw Error("Scatter: numeric X values required");
  return labels.map(Number);
}
export function preview(plot: Plot) {
  const sets = series(plot.csv);
  const c = document.createElement("canvas");
  c.width = 900;
  c.height = 480;
  const g = c.getContext("2d")!,
    v = sets.flatMap((s) => s.values),
    min = Math.min(0, ...v),
    max = Math.max(1, ...v);
  const xs = plot.kind === "scatter" ? scatterX(sets[0].labels) : [],
    low = Math.min(...xs),
    high = Math.max(...xs);
  const y = (n: number) => 420 - ((n - min) * 365) / (max - min);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 900, 480);
  g.font = "18px system-ui";
  sets.forEach((s, i) => {
    const color = ["#4265bd", "#d87537", "#198677", "#a95984"][i % 4];
    g.fillStyle = color;
    g.strokeStyle = color;
    g.lineWidth = 3;
    g.fillText(s.name, 40 + i * 180, 30);
    g.beginPath();
    const step = 820 / s.values.length;
    s.values.forEach((n, j) => {
      const x = xs.length
        ? 60 + (780 * (xs[j] - low)) / (high - low || 1)
        : 40 + step * (j + 0.5);
      if (!i) {
        g.fillStyle = "#555";
        g.fillText(s.labels[j], x - 16, 455, step);
        g.fillStyle = color;
      }
      if (plot.kind === "bar")
        g.fillRect(
          x - step * 0.35 + (i * step * 0.7) / sets.length,
          y(0),
          (step * 0.64) / sets.length,
          y(n) - y(0),
        );
      else {
        if (plot.kind === "line") g.lineTo(x, y(n));
        g.fillRect(x - 4, y(n) - 4, 8, 8);
      }
    });
    g.stroke();
  });
  return c.toDataURL();
}
const rel =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const all = (e: Document | Element, k: string) => [
  ...e.getElementsByTagNameNS("*", k),
];
const read = async (z: JSZip, p: string) =>
  new DOMParser().parseFromString(
    (await z.file(p)?.async("string")) ||
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
    "application/xml",
  );
const put = (z: JSZip, p: string, d: Document) =>
  z.file(p, new XMLSerializer().serializeToString(d));
const rp = (p: string) => p.replace(/([^/]+)$/, "_rels/$1.rels");
const path = (p: string, t: string) =>
  new URL(t, "https://zip.invalid/" + p).pathname.slice(1);
function row(doc: Document, kind: string, attrs: Record<string, string>) {
  const n = doc.createElementNS(doc.documentElement.namespaceURI, kind);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  doc.documentElement.append(n);
  return n;
}
export async function prepareSlides(
  deck: Deck,
  src: NonNullable<Deck["source"]>,
  z: JSZip,
) {
  const pre = "ppt/presentation.xml",
    ct = "[Content_Types].xml",
    types = await read(z, ct),
    doc = await read(z, pre),
    rels = await read(z, rp(pre)),
    ids = all(doc, "sldId"),
    list = all(doc, "sldIdLst")[0];
  if (!list || ids.length !== src.pages.length) return;
  const pages = new Map<string, (typeof src.pages)[number]>();
  let top = Math.max(255, ...ids.map((n) => Number(n.getAttribute("id"))));
  const duplicateType = (p: string, next: string) => {
    const t = all(types, "Override").find(
      (v) => v.getAttribute("PartName") === "/" + p,
    );
    if (t)
      row(types, "Override", {
        PartName: "/" + next,
        ContentType: t.getAttribute("ContentType")!,
      });
  };
  const copy = async (
    p: string,
    next: string,
    changes: Map<string, string>,
  ) => {
    const f = z.file(p);
    if (!f) throw Error("Missing part " + p);
    z.file(next, await f.async("uint8array"));
    duplicateType(p, next);
    if (!z.file(rp(p))) return;
    const links = await read(z, rp(p));
    for (const n of all(links, "Relationship")) {
      if (n.getAttribute("TargetMode") === "External") continue;
      const old = path(p, n.getAttribute("Target")!),
        type = n.getAttribute("Type")!.split("/").pop();
      if (
        !changes.has(old) &&
        ["notesSlide", "chart", "package", "comments"].includes(type!)
      ) {
        const dest = old.replace(
          /([^/]+)$/,
          "copy-" + crypto.randomUUID() + "-$1",
        );
        changes.set(old, dest);
        await copy(old, dest, changes);
      }
      if (changes.has(old)) n.setAttribute("Target", "/" + changes.get(old));
    }
    put(z, rp(next), links);
  };
  for (const s of deck.slides) {
    const idx = src.pages.findIndex((q) => q.original.id === s.id);
    if (idx >= 0) {
      list.append(ids[idx]);
      pages.set(s.id, src.pages[idx]);
      continue;
    }
    const orig = src.pages.find((q) => q.original.id === s.cloneOf);
    const next = "ppt/slides/studio-" + crypto.randomUUID() + ".xml",
      rid = "rId" + crypto.randomUUID();
    const id = ids[0].cloneNode(true) as Element;
    id.setAttribute("id", String(++top));
    id.setAttributeNS(rel, "r:id", rid);
    list.append(id);
    row(rels, "Relationship", {
      Id: rid,
      Type: rel + "/slide",
      Target: "/" + next,
    });
    if (orig) {
      const changes = new Map([[orig.path, next]]);
      await copy(orig.path, next, changes);
      pages.set(s.id, {
        path: next,
        notes: orig.notes && changes.get(orig.notes),
        original: {
          ...orig.original,
          id: s.id,
          cloneOf: s.cloneOf,
          items: orig.original.items.map((v) => ({
            ...v,
            id:
              s.items.find((x) => x.sourceIndex === v.sourceIndex)?.id ?? v.id,
          })),
        },
      });
    } else {
      const seed = src.pages[0].path,
        links = await read(z, rp(seed));
      all(links, "Relationship")
        .filter((n) => !n.getAttribute("Type")?.endsWith("/slideLayout"))
        .forEach((n) => n.remove());
      put(z, rp(next), links);
      duplicateType(seed, next);
      z.file(
        next,
        '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' +
          rel +
          '"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sld>',
      );
      pages.set(s.id, {
        path: next,
        original: { id: s.id, items: [], notes: "", bg: "#ffffff" },
      });
    }
  }
  for (const [i, p] of src.pages.entries())
    if (!pages.has(p.original.id)) {
      const id = ids[i].getAttributeNS(rel, "id");
      ids[i].remove();
      all(rels, "Relationship")
        .find((n) => n.getAttribute("Id") === id)
        ?.remove();
      for (const f of [p.path, p.notes])
        if (f) {
          z.remove(f);
          z.remove(rp(f));
          all(types, "Override")
            .find((n) => n.getAttribute("PartName") === "/" + f)
            ?.remove();
        }
    }
  if (deck.theme) {
    for (const file of Object.keys(z.files).filter((k) =>
      /^ppt\/theme\/theme\d+\.xml$/.test(k),
    )) {
      const d = await read(z, file);
      for (const k of ["majorFont", "minorFont"])
        for (const f of all(d, k))
          for (const tag of ["latin", "ea"])
            all(f, tag)[0]?.setAttribute("typeface", deck.theme.font);
      for (const a of all(d, "accent1"))
        a.firstElementChild?.setAttribute("val", deck.theme.color.slice(1));
      put(z, file, d);
    }
  }
  put(z, ct, types);
  put(z, pre, doc);
  put(z, rp(pre), rels);
  return pages;
}
export async function addGraphic(
  z: JSZip,
  p: string,
  element: Element,
  data: string,
  plot?: Plot,
  part?: JSZip,
) {
  const ct = "[Content_Types].xml",
    types = await read(z, ct),
    rels = await read(z, rp(p)),
    id = "rId" + crypto.randomUUID();
  if (plot && part) {
    const orig = "ppt/charts/chart1.xml",
      target = "ppt/charts/chart-" + id + ".xml",
      links = await read(part, rp(orig));
    for (const n of all(links, "Relationship")) {
      const old = path(orig, n.getAttribute("Target")!),
        dest = "ppt/embeddings/" + id + ".xlsx";
      z.file(dest, await part.file(old)!.async("uint8array"));
      n.setAttribute("Target", "/" + dest);
      row(types, "Override", {
        PartName: "/" + dest,
        ContentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
    }
    z.file(target, await part.file(orig)!.async("string"));
    put(z, rp(target), links);
    row(types, "Override", {
      PartName: "/" + target,
      ContentType:
        "application/vnd.openxmlformats-officedocument.drawingml.chart+xml",
    });
    row(rels, "Relationship", {
      Id: id,
      Type: rel + "/chart",
      Target: "/" + target,
    });
    all(element, "chart")[0].setAttributeNS(rel, "r:id", id);
  } else {
    const img = new Image();
    img.src = data;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext("2d")!.drawImage(img, 0, 0);
    const target = "ppt/media/" + id + ".png";
    z.file(target, c.toDataURL().split(",")[1], { base64: true });
    row(types, "Override", {
      PartName: "/" + target,
      ContentType: "image/png",
    });
    row(rels, "Relationship", {
      Id: id,
      Type: rel + "/image",
      Target: "/" + target,
    });
    all(element, "blip")[0].setAttributeNS(rel, "r:embed", id);
  }
  put(z, rp(p), rels);
  put(z, ct, types);
}
export async function parseChart(z: JSZip, p: string) {
  const d = await read(z, p),
    set = all(d, "ser");
  const values = (s: Element, k: string) =>
    all(all(s, k)[0] || s, "pt").map((n) => all(n, "v")[0]?.textContent || "");
  if (!set.length) return;
  const scatter = all(d, "scatterChart").length > 0,
    labels = values(set[0], scatter ? "xVal" : "cat");
  if (
    !labels.length ||
    (!scatter && !all(d, "barChart").length && !all(d, "lineChart").length)
  )
    return;
  if (
    scatter &&
    set.some(
      (s) => JSON.stringify(values(s, "xVal")) !== JSON.stringify(labels),
    )
  )
    return;
  return {
    kind: scatter ? "scatter" : all(d, "barChart").length ? "bar" : "line",
    csv: Papa.unparse([
      ["分类", ...set.map((s) => values(s, "tx")[0] || "Series")],
      ...labels.map((x, i) => [
        x,
        ...set.map((s) => values(s, scatter ? "yVal" : "val")[i]),
      ]),
    ]),
  };
}
