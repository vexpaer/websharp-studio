import JSZip from "jszip";
import katex from "katex";
import { diffChars } from "diff";
import type { Editor } from "@tiptap/react";
import { tool } from "./actions";
import { L } from "./i18n";
const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  m = "http://schemas.openxmlformats.org/officeDocument/2006/math",
  r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const all = (n: Document | Element, k: string) =>
  Array.from(n.getElementsByTagNameNS(w, k));
const parse = (x: string) =>
  new DOMParser().parseFromString(x, "application/xml");
const xml = (n: Node) => new XMLSerializer().serializeToString(n);
function el(
  doc: Document,
  k: string,
  attrs: Record<string, string> = {},
  value?: string,
) {
  const n = doc.createElementNS(w, "w:" + k);
  for (const [a, b] of Object.entries(attrs)) n.setAttributeNS(w, "w:" + a, b);
  if (value != null) {
    n.textContent = value;
    n.setAttributeNS(
      "http://www.w3.org/XML/1998/namespace",
      "xml:space",
      "preserve",
    );
  }
  return n;
}
function contents(n: Element) {
  return all(n, "t")
    .map((t) => t.textContent)
    .join("");
}
function writeRuns(nodes: Element[], value: string) {
  const old = nodes.map((n) => n.textContent || "").join("");
  const out = nodes.map(() => "");
  let i = 0,
    j = 0;
  for (const part of diffChars(old, value)) {
    if (part.added) {
      out[i] += part.value;
      continue;
    }
    for (const c of part.value) {
      while (i < nodes.length - 1 && j >= (nodes[i].textContent || "").length) {
        i++;
        j = 0;
      }
      if (!part.removed) out[i] += c;
      j += c.length;
    }
  }
  nodes.forEach((n, i) => {
    if (n.textContent !== out[i]) {
      n.textContent = out[i];
      n.setAttributeNS(
        "http://www.w3.org/XML/1998/namespace",
        "xml:space",
        "preserve",
      );
    }
  });
}
export async function patchText(
  bytes: ArrayBuffer,
  before: Document,
  after: Document,
) {
  const blocks = (doc: Document) =>
    Array.from(doc.querySelectorAll("h1,h2,h3,h4,h5,h6,p,pre"));
  const a = blocks(before),
    b = blocks(after);
  if (!a.length || a.length !== b.length) return;
  const z = await JSZip.loadAsync(bytes),
    doc = parse(await z.file("word/document.xml")!.async("string"));
  const ps = all(doc, "p").filter((p) => contents(p).length > 0);
  const exact = ps.length === a.filter((n) => n.textContent).length;
  let from = 0;
  for (let i = 0; i < a.length; i++) {
    const old = a[i].textContent || "",
      next = b[i].textContent || "";
    if (!old && old === next) continue;
    const pos = ps.findIndex((p, j) => j >= from && contents(p) === old);
    if (pos < 0 || a[i].tagName !== b[i].tagName) return;
    const p = ps[pos];
    from = pos + 1;
    if (a[i].outerHTML === b[i].outerHTML) continue;
    if (
      (!exact && ps.filter((p) => contents(p) === old).length !== 1) ||
      ["fldChar", "instrText", "ins", "del", "drawing", "fldSimple"].some(
        (k) => all(p, k).length,
      )
    )
      return;
    const ts = all(p, "t");
    if (!ts.length || Math.max(old.length, next.length) > 24000) return;
    const isBold = (n: Element) =>
      !!n.querySelector("strong,b") &&
      Array.from(n.querySelectorAll("strong,b"))
        .map((v) => v.textContent)
        .join("") === n.textContent;
    if (
      old === next &&
      isBold(a[i]) !== isBold(b[i]) &&
      (!b[i].querySelector("strong,b") || isBold(b[i]))
    ) {
      for (const n of all(p, "r")) {
        const rp = all(n, "rPr")[0] || el(doc, "rPr");
        if (!rp.parentNode) n.prepend(rp);
        all(rp, "b").forEach((x) => x.remove());
        rp.append(el(doc, "b", { val: isBold(b[i]) ? "1" : "0" }));
      }
    } else if (old !== next) writeRuns(ts, next);
    else return;
    a[i].replaceChildren("#");
    b[i].replaceChildren("#");
  }
  if (before.body.innerHTML !== after.body.innerHTML) return;
  z.file("word/document.xml", xml(doc));
  return z.generateAsync({ type: "blob" });
}
type RecordItem = {
  kind: string;
  at: number;
  anchor: string;
  value: string;
  option?: string;
  id: number;
};
export type WordNotes = RecordItem[];
function equation(doc: Document, input: string) {
  const root = parse(
    katex.renderToString(input, {
      output: "mathml",
      throwOnError: true,
      trust: false,
      maxExpand: 300,
    }),
  ).documentElement;
  const node = (k: string, ...kids: Element[]) => {
    const n = doc.createElementNS(m, "m:" + k);
    n.append(...kids);
    return n;
  };
  function convert(n: Element): Element[] {
    const tag = n.localName,
      children = [...n.children];
    if (tag === "annotation") return [];
    if (
      ["mrow", "semantics", "math", "span", "mstyle", "mpadded"].includes(tag)
    )
      return children.flatMap(convert);
    const wrap = (k: string, i: number) => node(k, ...convert(children[i]));
    if (tag === "mfrac") return [node("f", wrap("num", 0), wrap("den", 1))];
    if (tag === "msqrt")
      return [
        node("rad", node("deg"), node("e", ...children.flatMap(convert))),
      ];
    if (["msup", "msub", "msubsup"].includes(tag))
      return [
        node(
          tag === "msup" ? "sSup" : tag === "msub" ? "sSub" : "sSubSup",
          wrap("e", 0),
          wrap(tag === "msup" ? "sup" : "sub", 1),
          ...(tag === "msubsup" ? [wrap("sup", 2)] : []),
        ),
      ];
    if (children.length || tag === "parsererror")
      throw Error("Unsupported math: " + tag);
    const t = node("t");
    t.textContent = n.textContent;
    return [node("r", t)];
  }
  return node("oMath", ...convert(root));
}
export function wordTools(
  ed: Editor | null,
  notes: WordNotes,
  save: (list: WordNotes) => void,
) {
  function block() {
    if (!ed) throw Error("Loading");
    const sel = ed.state.selection;
    let at = -1,
      n = -1,
      anchor = "",
      pos = -1;
    ed.state.doc.descendants((b, p) => {
      if (b.isTextblock) {
        n++;
        if (sel.from > p && sel.from < p + b.nodeSize) {
          at = n;
          anchor = b.textContent;
          pos = p;
        }
        return false;
      }
    });
    if (at < 0) throw Error("Select a paragraph");
    return { at, anchor, pos };
  }
  function add(kind: string, value: string, option?: string) {
    const { at, anchor } = block();
    if (
      kind === "revision" &&
      notes.some((n) => n.kind === kind && n.at === at)
    )
      throw Error("Resolve the existing revision first");
    if (!value.trim() && kind !== "section") throw Error("Empty");
    const id = 1 + Math.max(0, ...notes.map((n) => n.id));
    save([...notes, { kind, value, at, anchor, option, id }]);
    return { id, paragraph: at + 1, value };
  }
  return {
    annotations: tool(
      L("审阅与域列表", "Review & fields"),
      L(
        "显示待写入 DOCX 的修订、批注、分节、公式和引用。位置按段落编号。",
        "List pending DOCX additions by paragraph.",
      ),
      {},
      () => notes.map((n) => ({ ...n, at: n.at + 1 })),
      "view",
    ),
    suggest: tool(
      L("建议或批注", "Suggest or comment"),
      L(
        "针对光标所在整段，保留为可接受、拒绝的 DOCX 修订或批注。",
        "Target the paragraph at the caret.",
      ),
      {
        kind: ["类型 / Type", "comment", ["comment", "revision"]],
        text: ["内容 / Text", "", "multi"],
      },
      (a) => add(a.kind, a.text),
    ),
    decide: tool(
      L("处理审阅", "Resolve annotation"),
      L(
        "输入列表编号。删除可取消任意待写入项，替换可编辑公式。",
        "Select entry ID. Replace edits a pending field.",
      ),
      {
        id: ["ID", 1],
        op: [
          "操作 / Action",
          "accept",
          ["accept", "reject", "replace", "reply"],
        ],
        text: ["内容 / Text", "", "multi"],
      },
      (a) => {
        const item = notes.find((n) => n.id === a.id);
        if (!item) throw Error("Unknown ID");
        if (a.op === "accept") {
          if (item.kind !== "revision") throw Error("Select revision");
          const b = block();
          if (b.anchor !== item.anchor || b.at !== item.at)
            throw Error("Select original paragraph");
          ed!.view.dispatch(
            ed!.state.tr.insertText(
              item.value,
              b.pos + 1,
              b.pos + 1 + b.anchor.length,
            ),
          );
        }
        if (["replace", "reply"].includes(a.op)) {
          if (item.kind === "formula") equation(document, a.text);
          save(
            notes.map((n) =>
              n !== item
                ? n
                : {
                    ...n,
                    value:
                      a.op === "reply" ? n.value + "\n↳ " + a.text : a.text,
                  },
            ),
          );
        } else save(notes.filter((n) => n !== item));
      },
    ),
    section: tool(
      L("分节与页码", "Sections"),
      L(
        "在当前段落后分节，设置下一节方向、页眉和页码。首页不同可隐藏该节首页页眉页脚。",
        "Start a new section after this paragraph. Zero continues numbering.",
      ),
      {
        orientation: [
          "方向 / Orientation",
          "portrait",
          ["portrait", "landscape"],
        ],
        header: ["页眉 / Header", ""],
        start: ["起始页码 / Start", 1],
        first: ["首页不同 / Different first page", false],
      },
      (a) => add("section", a.header, JSON.stringify(a)),
    ),
    caption: tool(
      L("题注与引用", "Captions & references"),
      L(
        "在当前段后添加题注或目录。引用填题注 ID。用 Word 更新域刷新页码。",
        "Add a caption, a reference by ID or a table of contents.",
      ),
      {
        type: ["类型 / Type", "figure", ["figure", "table", "ref", "toc"]],
        value: ["标题或 ID / Title or ID", "1"],
      },
      (a) => add(a.type, a.value),
    ),
    formula: tool(
      L("插入公式", "Insert equation"),
      L(
        "以可编辑数学对象写入当前段后，支持分式、根式和上下标。",
        "Insert editable fractions, roots and scripts after the paragraph.",
      ),
      { latex: ["LaTeX", "\\frac{x_1}{y^2}"] },
      (a) => {
        equation(document, a.latex);
        return add("formula", a.latex);
      },
    ),
  };
}
export async function enrichWord(blob: Blob, notes: WordNotes = []) {
  if (!notes.length) return blob;
  const z = await JSZip.loadAsync(await blob.arrayBuffer()),
    read = async (k: string) => parse(await z.file(k)!.async("string"));
  const doc = await read("word/document.xml"),
    types = await read("[Content_Types].xml"),
    rels = await read("word/_rels/document.xml.rels");
  const ps = all(doc, "p"),
    body = all(doc, "body")[0];
  const addPart = (name: string, type: string) => {
    const rid = "rStudio" + crypto.randomUUID();
    const rel = rels.createElementNS(
      rels.documentElement.namespaceURI,
      "Relationship",
    );
    rel.setAttribute("Type", r + "/" + type);
    rel.setAttribute("Target", name);
    rel.setAttribute("Id", rid);
    rels.documentElement.append(rel);
    const part = types.createElementNS(
      types.documentElement.namespaceURI,
      "Override",
    );
    part.setAttribute("PartName", "/word/" + name);
    part.setAttribute(
      "ContentType",
      "application/vnd.openxmlformats-officedocument.wordprocessingml." +
        type +
        "+xml",
    );
    types.documentElement.append(part);
    return rid;
  };
  let comments = z.file("word/comments.xml")
    ? await read("word/comments.xml")
    : undefined;
  const run = (v: string) => {
    const x = el(doc, "r");
    x.append(el(doc, "t", {}, v));
    return x;
  };
  const fld = (v: string, display: string) => {
    const f = el(doc, "fldSimple", { instr: v, dirty: "true" });
    f.append(run(display));
    return f;
  };
  const sequence = new Map<number, string>(),
    counts: Record<string, number> = { figure: 0, table: 0 };
  const ordered = [...notes].sort(
    (a, b) =>
      a.at - b.at ||
      Number(a.kind === "revision") - Number(b.kind === "revision") ||
      a.id - b.id,
  );
  for (const n of ordered)
    if (n.kind === "figure" || n.kind === "table")
      sequence.set(
        n.id,
        (n.kind === "figure" ? "图 " : "表 ") + ++counts[n.kind],
      );
  const tail = new Map<Element, Element>();
  let next =
    Math.max(
      0,
      ...[
        ...all(doc, "bookmarkStart"),
        ...all(doc, "ins"),
        ...all(doc, "del"),
        ...(comments ? all(comments, "comment") : []),
      ].map((x) => Number(x.getAttributeNS(w, "id")) || 0),
    ) + 1;
  for (const n of ordered) {
    const candidates = ps.filter((p) => contents(p) === n.anchor);
    const p =
      ps[n.at] && contents(ps[n.at]) === n.anchor
        ? ps[n.at]
        : candidates.length === 1
          ? candidates[0]
          : undefined;
    if (!p) throw Error("段落已变化，请重新定位 #" + n.id);
    const attrs = {
      author: "Web# Studio",
      id: String(next++),
      date: new Date().toISOString(),
    };
    if (n.kind === "comment") {
      if (!comments) {
        comments = parse('<w:comments xmlns:w="' + w + '"/>');
        addPart("comments.xml", "comments");
      }
      const c = el(doc, "comment", attrs),
        cp = el(doc, "p");
      cp.append(run(n.value));
      c.append(cp);
      comments.documentElement.append(c);
      const a = el(doc, "commentRangeStart", { id: attrs.id }),
        b = el(doc, "commentRangeEnd", { id: attrs.id }),
        ref = el(doc, "r");
      const first = [...p.children].find((c) => c.localName !== "pPr");
      p.insertBefore(a, first ?? null);
      ref.append(el(doc, "commentReference", { id: attrs.id }));
      p.append(b, ref);
      continue;
    }
    if (n.kind === "revision") {
      const runs = [...p.children].filter(
        (c) => c.localName === "r" && !all(c, "commentReference").length,
      );
      if (
        !runs.length ||
        runs.map(contents).join("") !== n.anchor ||
        runs.some((c) =>
          [...c.children].some((k) => !["rPr", "t"].includes(k.localName)),
        )
      )
        throw Error("复杂段落无法安全生成修订");
      const del = el(doc, "del", attrs),
        ins = el(doc, "ins", { ...attrs, id: String(next++) });
      runs[0].before(del, ins);
      for (const x of runs) {
        for (const t of all(x, "t"))
          t.replaceWith(el(doc, "delText", {}, t.textContent || ""));
        del.append(x);
      }
      ins.append(run(n.value));
      continue;
    }
    if (n.kind === "section") {
      if (p.parentElement !== body)
        throw Error("Section must be outside a table");
      const cfg = JSON.parse(n.option!),
        sp = all(body, "sectPr").at(-1) || el(doc, "sectPr");
      if (!sp.parentElement) body.append(sp);
      const pp = all(p, "pPr")[0] || el(doc, "pPr");
      if (!pp.parentElement) p.prepend(pp);
      if (all(pp, "sectPr").length) throw Error("Section already exists");
      pp.append(sp.cloneNode(true));
      for (const k of [
        "headerReference",
        "footerReference",
        "titlePg",
        "pgNumType",
      ])
        all(sp, k).forEach((e) => e.remove());
      const size = all(sp, "pgSz")[0] || el(doc, "pgSz");
      if (!size.parentElement) sp.append(size);
      for (const [k, v] of Object.entries({
        orient: String(cfg.orientation),
        w: cfg.orientation === "landscape" ? "16838" : "11906",
        h: cfg.orientation === "landscape" ? "11906" : "16838",
      }))
        size.setAttributeNS(w, "w:" + k, v);
      if (cfg.start > 0)
        sp.append(
          el(doc, "pgNumType", { start: String(Math.trunc(cfg.start)) }),
        );
      if (cfg.first) sp.append(el(doc, "titlePg"));
      for (const type of ["footer", "header"]) {
        const name = type + "-" + crypto.randomUUID() + ".xml",
          root = el(doc, type === "header" ? "hdr" : "ftr"),
          line = el(doc, "p");
        line.append(type === "header" ? run(n.value) : fld(" PAGE ", "1"));
        root.append(line);
        z.file("word/" + name, xml(root));
        const ref = el(doc, type + "Reference", { type: "default" });
        ref.setAttributeNS(r, "r:id", addPart(name, type));
        sp.prepend(ref);
      }
      continue;
    }
    const line = el(doc, "p");
    if (n.kind === "formula") line.append(equation(doc, n.value));
    else if (n.kind === "toc")
      line.append(fld(' TOC \\o "1-3" \\h \\z \\u ', "更新目录"));
    else if (n.kind === "ref") {
      if (!sequence.has(Number(n.value)))
        throw Error("引用目标已删除 #" + n.value);
      line.append(
        fld(
          " REF WebSharp" + Number(n.value) + " \\h ",
          sequence.get(Number(n.value))!,
        ),
      );
    } else {
      const label = sequence.get(n.id)!,
        id = attrs.id;
      line.append(
        el(doc, "bookmarkStart", { id, name: "WebSharp" + n.id }),
        run(label.slice(0, 2)),
        fld(" SEQ " + n.kind + " ", label.slice(2)),
        el(doc, "bookmarkEnd", { id }),
        run("  " + n.value),
      );
    }
    (tail.get(p) ?? p).after(line);
    tail.set(p, line);
  }
  for (const [k, d] of Object.entries({
    "word/document.xml": doc,
    "word/_rels/document.xml.rels": rels,
    "[Content_Types].xml": types,
    "word/comments.xml": comments,
  }))
    if (d) z.file(k, xml(d));
  return z.generateAsync({ type: "blob", compression: "DEFLATE" });
}

// Only unwrap the whole-paragraph pairs and simple comments we produced.
// Other authors' changes, ranges spanning paragraphs, and rich comments stay
// in the original package for Word to interpret.
export async function reopenReview(bytes: ArrayBuffer) {
  const z = await JSZip.loadAsync(bytes),
    name = "word/document.xml";
  const doc = parse(await z.file(name)!.async("string"));
  const notes: WordNotes = [];
  const comments = z.file("word/comments.xml")
    ? parse(await z.file("word/comments.xml")!.async("string"))
    : undefined;
  const owned = (n: Element) => n.getAttributeNS(w, "author") === "Web# Studio";
  const pairId = (n: Element) => n.getAttributeNS(w, "id");
  for (const [at, p] of all(doc, "p").entries()) {
    const revisions = [...p.children].filter((n) =>
      ["del", "ins"].includes(n.localName),
    );
    const [del, ins] = revisions;
    if (
      revisions.length === 2 &&
      del.localName === "del" &&
      ins.localName === "ins" &&
      owned(del) &&
      owned(ins) &&
      all(ins, "t").length === 1 &&
      contents(p) === contents(ins) &&
      all(del, "delText").length
    ) {
      const value = contents(ins);
      for (const n of all(del, "delText"))
        n.replaceWith(el(doc, "t", {}, n.textContent || ""));
      del.replaceWith(...del.childNodes);
      ins.remove();
      notes.push({
        kind: "revision",
        value,
        at,
        anchor: contents(p),
        id: notes.length + 1,
      });
    }
    if (!comments) continue;
    for (const start of all(p, "commentRangeStart")) {
      const same = (n: Element) => pairId(n) === pairId(start);
      const comment = all(comments, "comment").find(same),
        end = all(p, "commentRangeEnd").find(same),
        ref = all(p, "commentReference").find(same);
      if (
        !comment ||
        !owned(comment) ||
        !ref ||
        !end ||
        all(comment, "t").length !== 1
      )
        continue;
      if (
        contents(p) !==
        [...p.children]
          .filter(
            (n) =>
              start.compareDocumentPosition(n) &
                Node.DOCUMENT_POSITION_FOLLOWING &&
              end.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING,
          )
          .map(contents)
          .join("")
      )
        continue;
      notes.push({
        kind: "comment",
        at,
        anchor: contents(p),
        value: contents(comment),
        id: notes.length + 1,
      });
      start.remove();
      end.remove();
      comment.remove();
      if (ref.parentElement?.childElementCount === 1)
        ref.parentElement.remove();
      else ref.remove();
    }
  }
  if (!notes.length) return { bytes, notes };
  z.file(name, xml(doc));
  if (comments) z.file("word/comments.xml", xml(comments));
  return {
    bytes: await z.generateAsync({
      type: "arraybuffer",
      compression: "DEFLATE",
    }),
    notes,
  };
}
