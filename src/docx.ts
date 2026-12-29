import { patchText } from "./wordFeatures";
import JSZip from "jszip";
import { L } from "./i18n";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  ImageRun,
  Table,
  TableRow,
  TableCell,
  ExternalHyperlink,
  AlignmentType,
  HeadingLevel,
  WidthType,
  LevelFormat,
} from "docx";
import { raster } from "./scenes";
import mammoth from "mammoth/mammoth.browser.min.js";
import DOMPurify from "dompurify";
export async function readDoc(f: File) {
  if (f.name.toLowerCase().endsWith(".txt")) {
    const el = document.createElement("p");
    el.textContent = await f.text();
    return el.outerHTML.replaceAll("\n", "</p><p>");
  }
  const html = /\.html?$/i.test(f.name)
    ? await f.text()
    : (await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() }))
        .value;
  const fragment = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: [
      "style",
      "iframe",
      "object",
      "video",
      "audio",
      "svg",
      "math",
      "form",
      "source",
    ],
    FORBID_ATTR: ["srcset"],
  });
  fragment.querySelectorAll("img").forEach((img) => {
    if (!/^data:image\/(png|jpeg|webp|gif);base64,/i.test(img.src))
      img.remove();
  });
  const temp = document.createElement("div");
  temp.append(fragment);
  return temp.innerHTML;
}
function color(value: string) {
  const rgb = value.match(/\d+/g);
  return rgb
    ?.slice(0, 3)
    .map((x) => Number(x).toString(16).padStart(2, "0"))
    .join("");
}
type Span = TextRun | ImageRun | ExternalHyperlink;
async function inline(node: Node): Promise<Span[]> {
  const el = node as HTMLElement;
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement!;
    const family = parent
      .closest<HTMLElement>('[style*="font-family"]')
      ?.style.fontFamily.replace(/['"]/g, "");
    const size = parent.closest<HTMLElement>('[style*="font-size"]')?.style
      .fontSize;
    return [
      new TextRun({
        font: family,
        size: size
          ? Math.round(parseFloat(size) * (size.endsWith("pt") ? 2 : 1.5))
          : undefined,
        text: node.textContent || "",
        bold: !!parent.closest("strong,b,h1,h2,h3"),
        italics: !!parent.closest("em,i"),
        underline: parent.closest("u,a") ? {} : undefined,
        strike: !!parent.closest("s"),
        color: color(
          parent.closest<HTMLElement>('[style*="color"]')?.style.color || "",
        ),
      }),
    ];
  }
  if (el.nodeName === "BR") return [new TextRun({ break: 1 })];
  if (el instanceof HTMLImageElement) {
    const img = new Image();
    img.src = el.src;
    await img.decode();
    const scale = Math.min(580 / img.width, 780 / img.height, 1),
      width = Math.round(img.width * scale),
      height = Math.round(img.height * scale);
    const bytes = Uint8Array.from(
      atob((await raster(img.src, img.width, img.height)).split(",")[1]),
      (c) => c.charCodeAt(0),
    );
    return [
      new ImageRun({
        data: bytes,
        type: "png",
        transformation: { width, height },
      }),
    ];
  }
  const children = (
    await Promise.all(Array.from(node.childNodes, inline))
  ).flat();
  if (el instanceof HTMLAnchorElement && /^https?:/.test(el.href))
    return [new ExternalHyperlink({ children, link: el.href })];
  return children;
}
export async function writeDoc(html: string, title: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  async function paragraph(
    el: Element,
    list?: string,
    level = 0,
    instance = 1,
  ) {
    const align = (el as HTMLElement).style.textAlign;
    const heading = (
      {
        H1: HeadingLevel.HEADING_1,
        H2: HeadingLevel.HEADING_2,
        H3: HeadingLevel.HEADING_3,
      } as Record<string, (typeof HeadingLevel)[keyof typeof HeadingLevel]>
    )[el.tagName];
    return new Paragraph({
      children: await inline(el),
      heading,
      keepNext: !!heading,
      alignment:
        align === "center"
          ? AlignmentType.CENTER
          : align === "right"
            ? AlignmentType.RIGHT
            : align === "justify"
              ? AlignmentType.JUSTIFIED
              : AlignmentType.LEFT,
      bullet: list === "UL" ? { level } : undefined,
      numbering:
        list === "OL" ? { reference: "list", level, instance } : undefined,
      spacing: { after: 180, line: 360 },
    });
  }
  const blocks: (Paragraph | Table)[] = [];
  let sequence = 0;
  async function list(el: Element, level = 0, instance = ++sequence) {
    for (const item of el.children) {
      const body = item.cloneNode(true) as Element;
      body.querySelectorAll("ol,ul").forEach((n) => n.remove());
      blocks.push(
        await paragraph(body, el.tagName, Math.min(8, level), instance),
      );
      for (const sub of item.children)
        if (sub.matches("ol,ul")) await list(sub, level + 1, instance);
    }
  }
  for (const el of doc.body.children) {
    if (el instanceof HTMLTableElement) {
      const rows = await Promise.all(
        Array.from(
          el.rows,
          async (row) =>
            new TableRow({
              children: await Promise.all(
                Array.from(
                  row.cells,
                  async (cell) =>
                    new TableCell({
                      columnSpan: cell.colSpan,
                      rowSpan: cell.rowSpan,
                      children: cell.querySelector(":scope > p")
                        ? await Promise.all(
                            [...cell.children].map((n) => paragraph(n)),
                          )
                        : [await paragraph(cell)],
                    }),
                ),
              ),
            }),
        ),
      );
      blocks.push(
        new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }),
      );
    } else if (el.matches("ol,ul")) await list(el);
    else if (el.matches("hr"))
      blocks.push(new Paragraph({ pageBreakBefore: true }));
    else blocks.push(await paragraph(el));
  }
  return Packer.toBlob(
    new Document({
      title,
      numbering: {
        config: [
          {
            reference: "list",
            levels: Array.from({ length: 9 }, (_, level) => ({
              level,
              format: LevelFormat.DECIMAL,
              text: "%" + (level + 1) + ".",
              alignment: AlignmentType.START,
            })),
          },
        ],
      },
      sections: [
        {
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
            },
          },
          children: blocks,
        },
      ],
    }),
  );
}

// Patch plain text deltas in the original package. Keep every unrelated part.
export async function wordSave(
  html: string,
  title: string,
  source?: { bytes: ArrayBuffer; html: string },
) {
  if (!source) return writeDoc(html, title);
  if (html === source.html) return new Blob([source.bytes]);
  const parse = (s: string) => new DOMParser().parseFromString(s, "text/html");
  const before = parse(source.html),
    after = parse(html);
  const changed = await patchText(source.bytes, before, after);
  if (changed) return changed;
  if (
    !confirm(
      L(
        "本次改动需重建 DOCX，未支持的批注、样式或页眉等可能丢失。继续保存？",
        "Rebuilding this DOCX may discard unsupported formatting or comments. Save anyway?",
      ),
    )
  )
    throw new DOMException("Cancelled", "AbortError");
  return writeDoc(html, title);
}
