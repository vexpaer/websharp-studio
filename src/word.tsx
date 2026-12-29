import { Tools } from "./actions";
import {
  wordTools,
  enrichWord,
  reopenReview,
  type WordNotes,
} from "./wordFeatures";
import { useStudio, action, num, str } from "./studioBridge";
import { useDisk, openAction, type Target } from "./disk";
import { wordSave } from "./docx";
import { useEffect, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import TextStyle from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import Table from "@tiptap/extension-table";
import TableCell from "@tiptap/extension-table-cell";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import {
  Bold,
  Italic,
  Underline as Under,
  Strikethrough,
  List,
  ListOrdered,
  AlignLeft,
  AlignRight,
  AlignCenter,
  ImagePlus,
  Table2,
  Link2,
  Printer,
  Search,
  PanelLeft,
  Undo2,
  Redo2,
  Plus,
  Minus,
  Quote,
  Trash2,
  X,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  mount,
  Icon,
  Files,
  Header,
  Export,
  choose,
  useProject,
  useApp,
  dataURL,
} from "./common";
import { L, useLang } from "./i18n";
import { readDoc, writeDoc } from "./docx";
import "./word.css";

const Typography = TextStyle.extend({
  addAttributes() {
    return {
      fontFamily: {
        default: null,
        parseHTML: (el) => el.style.fontFamily || null,
        renderHTML: (a) =>
          a.fontFamily ? { style: "font-family: " + a.fontFamily } : {},
      },
      fontSize: {
        default: null,
        parseHTML: (el) => el.style.fontSize || null,
        renderHTML: (a) =>
          a.fontSize ? { style: "font-size: " + a.fontSize } : {},
      },
    };
  },
});

const sample = () => ({
  annotations: undefined as WordNotes | undefined,
  source: undefined as undefined | { html: string; bytes: ArrayBuffer },
  title: L("海岸观察笔记", "Coastal Field Notes"),
  html: L(
    "<h1>潮水退去以后</h1><p><em>海岸观察笔记　·　十月，东岸</em></p><p>天还没亮，潮水已经退到了防波堤的尽头。沿着湿润的沙滩往北走，脚下偶尔传来空心的轻响。那是昨夜留在沙面上的一层薄壳，还来不及被风吹散。</p><h2>潮间带的清晨</h2><p>我们把第一根标尺插在岩石旁。一个小时里，水线缓慢移动了三次。退潮时露出的浅水洼里，细小的虾群在海藻的阴影下聚拢。只要稍微蹲低一点，就能看见它们透明的触须。</p><blockquote><p>同一片海滩，每天只有几分钟看起来像昨天。</p></blockquote><h2>下一次出发</h2><ul><li><p>在同一块礁石旁记录水线和风向。</p></li><li><p>沿北侧步道拍摄固定机位的照片。</p></li><li><p>带上细头铅笔和防水记录纸。</p></li></ul><p></p>",
    "<h1>After the Tide Recedes</h1><p><em>Coastal Field Notes · October, East Shore</em></p><p>Before dawn, the tide has already retreated to the end of the breakwater. Walking north along the damp sand, hollow crackles echo underfoot from thin shells left overnight.</p><h2>Morning in the Intertidal Zone</h2><p>We planted the first marker beside the rock ledge. Within an hour the waterline shifted three times. In shallow tide pools, translucent shrimp gathered in the shade of kelp.</p><blockquote><p>The same shoreline looks like yesterday for only a few minutes each day.</p></blockquote><h2>Next Expedition</h2><ul><li><p>Log the waterline and wind direction beside the same reef.</p></li><li><p>Capture tripod-aligned photos along the north trail.</p></li><li><p>Pack fine-tip pencils and waterproof field paper.</p></li></ul><p></p>",
  ),
});

function Word() {
  const project = useProject("studio.word.1", sample);
  return project.ready ? <Writer project={project} /> : null;
}

function Writer({
  project: p,
}: {
  project: ReturnType<typeof useProject<ReturnType<typeof sample>>>;
}) {
  const { run, notice } = useApp();
  const { t } = useLang();
  const [scale, zoom] = useState(100),
    [outline, toggle] = useState(innerWidth > 930),
    [find, search] = useState(false),
    [term, query] = useState(""),
    [replacement, replace] = useState(""),
    [index, focus] = useState(0);
  const editor = useEditor(
    {
      extensions: [
        StarterKit,
        Underline,
        Typography,
        Color,
        Link.configure({ openOnClick: false, autolink: false }),
        Image.configure({ allowBase64: true }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        TextAlign.configure({ types: ["heading", "paragraph"] }),
      ],
      content: p.data.html,
      onUpdate: ({ editor }) =>
        p.change((d) => ({ ...d, html: editor.getHTML() }), false),
      editorProps: {
        attributes: {
          "aria-label": L("正文", "Document body"),
          spellcheck: "false",
        },
      },
    },
    [p.instance],
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "f") {
          e.preventDefault();
          search(true);
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const disk = useDisk(
    p.data,
    p.data.title + ".docx",
    [".docx", ".html", ".htm", ".txt"],
    async (d, name) => {
      if (/\.txt$/i.test(name))
        return new Blob([
          Array.from(
            new DOMParser().parseFromString(d.html, "text/html").body.children,
            (n) => n.textContent,
          ).join("\n"),
        ]);
      if (/\.html?$/i.test(name)) {
        if (
          !confirm(
            t(
              "将按编辑器正文重建 HTML，可能移除样式、脚本和页面结构。继续？",
              "Saving the editor body may remove HTML layout, scripts or styles. Continue?",
            ),
          )
        )
          throw new DOMException("Cancelled", "AbortError");
        return new Blob([
          '<!doctype html><meta charset="utf-8"><article>',
          d.html,
          "</article>",
        ]);
      }
      return enrichWord(
        await wordSave(d.html, d.title, d.source),
        d.annotations,
      );
    },
  );
  async function openWord(f: File, target?: Target) {
    const review = /\.docx$/i.test(f.name)
      ? await reopenReview(await f.arrayBuffer())
      : undefined;
    const html = await readDoc(
      review?.notes.length ? new File([review.bytes], f.name) : f,
    );
    if (
      !confirm(
        t(
          "打开文件并替换当前草稿？",
          "Open file and replace the current draft?",
        ),
      )
    )
      throw new DOMException("Cancelled", "AbortError");
    load(
      f.name.replace(/\.[^.]+$/, ""),
      html,
      target,
      f,
      review?.bytes,
      review?.notes,
    );
  }
  function matches(term: string) {
    const hits: { from: number; to: number }[] = [];
    if (term)
      editor?.state.doc.descendants((n, pos) => {
        if (!n.isTextblock) return;
        const flat = n.textBetween(0, n.content.size, "", "\uFFFC");
        for (
          let at = flat.indexOf(term);
          at >= 0;
          at = flat.indexOf(term, at + term.length)
        )
          hits.push({ from: pos + 1 + at, to: pos + 1 + at + term.length });
        return false;
      });
    return hits;
  }
  const [layout, printMode] = useState(false);
  const blocks = () => {
    const result: {
      pos: number;
      type: string;
      level?: number;
      text: string;
      end: number;
    }[] = [];
    editor?.state.doc.descendants((n, pos) => {
      if (n.isTextblock)
        result.push({
          pos,
          type: n.type.name,
          level: n.attrs.level,
          text: n.textContent,
          end: pos + n.nodeSize - 1,
        });
    });
    return result;
  };
  const pages = () =>
    Math.max(1, Math.ceil((editor?.view.dom.scrollHeight || 0) / 971));
  const more = wordTools(editor, p.data.annotations ?? [], (annotations) =>
    p.change((d) => ({ ...d, annotations })),
  );
  useStudio("word", {
    checkpoint: () => p.data,
    restore: (x) => {
      const draft = x as typeof p.data;
      editor!.commands.setContent(draft.html, false);
      p.change(draft);
    },
    locate: (path) => {
      const n = Number(path.split(" ")[1]);
      document
        .querySelectorAll(".ProseMirror p,.ProseMirror h1,.ProseMirror h2")
        [n - 1]?.scrollIntoView({ block: "center" });
    },
    preview: () => document.querySelector(".ProseMirror"),

    key: p.instance,
    ready: !!editor,
    version: p.data,
    save: disk.agentSave,
    read: () => ({
      title: p.data.title,
      blocks: blocks(),
      selection: editor!.state.selection.toJSON(),
      estimatedPages: pages(),
      disk: disk.statusKey,
    }),
    commands: {
      ...more,
      openFile: openAction(disk, openWord),
      paragraph: action(
        "Change block at pos. Optional text, level (0 paragraph, 1-3 heading).",
        (a) => {
          const b = blocks().find((v) => v.pos === a.pos);
          if (!b) throw Error("Unknown paragraph");
          const ed = editor!,
            chain = ed.chain().setTextSelection(b.pos + 1);
          if (a.level !== undefined) {
            const level = num(a.level, 0, 3);
            if (!Number.isInteger(level)) throw Error("Invalid level");
            if (level) chain.setHeading({ level: level as 1 | 2 | 3 });
            else chain.setParagraph();
          }
          if (a.text !== undefined)
            chain.command(({ tr }) => {
              tr.insertText(str(a.text), b.pos + 1, b.end);
              return true;
            });
          return chain.scrollIntoView().run();
        },
      ),
      replace: action(
        "Exact find and text, optional 1-based occurrence, otherwise all.",
        (a) => {
          const hits = matches(str(a.find)),
            chosen =
              a.occurrence === undefined
                ? hits
                : [hits[num(a.occurrence, 1, hits.length) - 1]];
          const ed = editor!,
            tr = ed.state.tr;
          for (const hit of chosen.reverse())
            tr.insertText(str(a.text), hit.from, hit.to);
          ed.view.dispatch(tr);
          return { count: chosen.length };
        },
      ),
      append: action("Append plain text as a paragraph.", (a) =>
        editor!.commands.insertContentAt(editor!.state.doc.content.size, {
          type: "paragraph",
          content: [{ type: "text", text: str(a.text) }],
        }),
      ),
      table: action("Insert at selection with rows, cols", (a) =>
        editor!.commands.insertTable({
          rows: Math.floor(num(a.rows, 1, 100)),
          cols: Math.floor(num(a.cols, 1, 20)),
          withHeaderRow: true,
        }),
      ),
      undo: action("Undo", () => editor!.commands.undo()),
      redo: action("Redo", () => editor!.commands.redo()),
    },
  });
  useEffect(() => {
    if (!find || !editor || !term || !globalThis.Highlight) return;
    const marks = new Highlight();
    for (const m of matches(term)) {
      const range = document.createRange(),
        a = editor.view.domAtPos(m.from),
        b = editor.view.domAtPos(m.to);
      range.setStart(a.node, a.offset);
      range.setEnd(b.node, b.offset);
      marks.add(range);
    }
    CSS.highlights.set("word-search", marks);
    return () => {
      CSS.highlights.delete("word-search");
    };
  }, [editor, p.data, term, find]);
  if (!editor) return null;
  const ed = editor,
    chain = () => ed.chain().focus(),
    { title, html } = p.data;
  function load(
    title: string,
    html: string,
    target?: Target,
    file?: File,
    bytes?: ArrayBuffer,
    annotations?: WordNotes,
  ) {
    const original = ed.getHTML();
    ed.commands.setContent(html);
    html = ed.getHTML();
    const data = {
      title,
      html,
      annotations,
      source: bytes ? { bytes, html } : undefined,
    };
    if (disk.bind(file ? data : undefined, target, file)) p.replace(data);
    else ed.commands.setContent(original);
  }
  const headings = blocks()
      .filter((b) => b.type === "heading")
      .map((b) => ({ ...b, level: b.level! })),
    hits = matches(term);
  function moveSection(pos: number, to: number) {
    const h = headings.find((h) => h.pos === pos);
    if (!h) return;
    const doc = ed.state.doc,
      end =
        headings.find((n) => n.pos > pos && n.level <= h.level)?.pos ??
        doc.content.size;
    if (to >= pos && to <= end) return;
    ed.view.dispatch(
      ed.state.tr
        .delete(pos, end)
        .insert(to > end ? to - (end - pos) : to, doc.slice(pos, end).content),
    );
  }

  function go(i: number) {
    if (!hits.length) return;
    const j = (i + hits.length) % hits.length;
    focus(j);
    ed.chain().setTextSelection(hits[j]).scrollIntoView().run();
  }
  const btn = (
    label: string,
    G: typeof Bold,
    action: () => unknown,
    mark?: string,
  ) => (
    <Icon
      label={label}
      active={mark ? ed.isActive(mark) : undefined}
      onClick={action}
    >
      <G />
    </Icon>
  );
  const count = ed.getText().replace(/\s/g, "").length;
  return (
    <div className="shell">
      <Header
        title={title}
        rename={(title) => p.change((d) => ({ ...d, title }), false)}
        leading={
          <>
            <Files
              reset={() => {
                if (
                  confirm(
                    t(
                      "新建文稿会替换当前草稿，是否继续？",
                      "Create a blank document and replace the current draft?",
                    ),
                  )
                )
                  load(t("未命名文稿", "Untitled Document"), "<p></p>");
              }}
              accept=".docx,.txt,.html,.htm"
              open={openWord}
              pick={() => disk.pick(openWord)}
              pickNative={
                disk.pickNative ? () => disk.pickNative!(openWord) : undefined
              }
              extra={
                <>
                  <button onClick={() => void disk.save(true)}>
                    {t("另存为…", "Save As…")}
                  </button>
                  <button onClick={() => load(sample().title, sample().html)}>
                    {t("载入示例", "Load Sample")}
                  </button>
                </>
              }
            />
            <button
              title={disk.filename ?? "Ctrl+S"}
              onClick={() => void disk.save()}
            >
              {t("保存", "Save")} · {disk.status}
            </button>
            <div className="history line">
              {btn(t("撤销", "Undo"), Undo2, () => chain().undo().run())}
              {btn(t("重做", "Redo"), Redo2, () => chain().redo().run())}
            </div>
          </>
        }
      >
        {btn(t("查找和替换", "Find and Replace"), Search, () => search(!find))}
        {btn(t("打印或存为 PDF", "Print or Save PDF"), Printer, () =>
          window.print(),
        )}
        <Export
          items={{
            [title + ".docx"]: async () =>
              enrichWord(
                await wordSave(ed.getHTML(), title, p.data.source),
                p.data.annotations,
              ),
            [title + ".html"]: async () =>
              new Blob(
                [
                  '<!doctype html><meta charset="utf-8"><article>',
                  html,
                  "</article>",
                ],
                { type: "text/html" },
              ),
            [title + ".txt"]: async () =>
              new Blob([ed.getText()], { type: "text/plain" }),
          }}
        />
        <Tools tools={more} />
      </Header>
      <div
        className="toolbar"
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) e.preventDefault();
        }}
      >
        {btn(t("文档大纲", "Document Outline"), PanelLeft, () =>
          toggle(!outline),
        )}
        <div className="divider" />
        <select
          aria-label={t("段落样式", "Paragraph style")}
          value={ed.getAttributes("heading").level || 0}
          onChange={(e) => {
            const level = Number(e.target.value) as 1 | 2 | 3;
            if (level) chain().setHeading({ level }).run();
            else chain().setParagraph().run();
          }}
        >
          {[
            t("正文", "Normal"),
            t("标题 1", "Heading 1"),
            t("标题 2", "Heading 2"),
            t("标题 3", "Heading 3"),
          ].map((s, i) => (
            <option key={i} value={i}>
              {s}
            </option>
          ))}
        </select>
        <select
          aria-label={t("字体", "Font family")}
          value={ed.getAttributes("textStyle").fontFamily || ""}
          onChange={(e) =>
            chain().setMark("textStyle", { fontFamily: e.target.value }).run()
          }
        >
          <option value="">{t("系统字体", "System Font")}</option>
          <option value="Microsoft YaHei">
            {t("微软雅黑", "Microsoft YaHei")}
          </option>
          <option value="SimSun">{t("宋体", "SimSun")}</option>
          <option value="KaiTi">{t("楷体", "KaiTi")}</option>
          <option value="Georgia">Georgia</option>
          <option value="Arial">Arial</option>
          <option value="Consolas">Consolas</option>
        </select>
        <select
          aria-label={t("字号", "Font size")}
          value={ed.getAttributes("textStyle").fontSize || ""}
          onChange={(e) =>
            chain().setMark("textStyle", { fontSize: e.target.value }).run()
          }
        >
          <option value="">{t("字号", "Size")}</option>
          {[9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 42, 48, 56, 72].map(
            (size) => (
              <option key={size} value={size + "pt"}>
                {size}
              </option>
            ),
          )}
        </select>
        <div className="divider" />
        {btn(t("粗体", "Bold"), Bold, () => chain().toggleBold().run(), "bold")}
        {btn(
          t("斜体", "Italic"),
          Italic,
          () => chain().toggleItalic().run(),
          "italic",
        )}
        {btn(
          t("下划线", "Underline"),
          Under,
          () => chain().toggleUnderline().run(),
          "underline",
        )}
        {btn(
          t("删除线", "Strikethrough"),
          Strikethrough,
          () => chain().toggleStrike().run(),
          "strike",
        )}
        <input
          type="color"
          title={t("文字颜色", "Text color")}
          value={ed.getAttributes("textStyle").color || "#202126"}
          onChange={(e) => chain().setColor(e.target.value).run()}
        />
        <div className="divider" />
        {btn(t("左对齐", "Align Left"), AlignLeft, () =>
          chain().setTextAlign("left").run(),
        )}
        {btn(t("居中", "Align Center"), AlignCenter, () =>
          chain().setTextAlign("center").run(),
        )}
        {btn(t("右对齐", "Align Right"), AlignRight, () =>
          chain().setTextAlign("right").run(),
        )}
        <div className="divider" />
        {btn(
          t("项目符号", "Bullet List"),
          List,
          () => chain().toggleBulletList().run(),
          "bulletList",
        )}
        {btn(
          t("编号", "Numbered List"),
          ListOrdered,
          () => chain().toggleOrderedList().run(),
          "orderedList",
        )}
        {btn(
          t("引用", "Blockquote"),
          Quote,
          () => chain().toggleBlockquote().run(),
          "blockquote",
        )}
        <div className="divider" />
        {btn(
          t("插入链接", "Insert Link"),
          Link2,
          () => {
            const href = prompt(
              t(
                "输入 HTTPS 链接，留空移除",
                "Enter an HTTPS URL (leave empty to remove)",
              ),
              ed.getAttributes("link").href || "https://",
            );
            if (href === "") chain().unsetLink().run();
            else if (href && /^https?:\/\//.test(href))
              chain().extendMarkRange("link").setLink({ href }).run();
          },
          "link",
        )}
        {btn(t("插入图片", "Insert Image"), ImagePlus, () =>
          run(async () => {
            const [f] = await choose("image/jpeg,image/png,image/webp");
            if (f)
              chain()
                .setImage({ src: await dataURL(f) })
                .run();
          }),
        )}
        {btn(t("插入表格", "Insert Table"), Table2, () =>
          chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
        )}
        {ed.isActive("table") && (
          <>
            <button onClick={() => chain().addRowAfter().run()}>
              {t("加行", "+ Row")}
            </button>
            <button onClick={() => chain().addColumnAfter().run()}>
              {t("加列", "+ Col")}
            </button>
            <button onClick={() => chain().deleteRow().run()}>
              {t("删行", "- Row")}
            </button>
            <button onClick={() => chain().deleteColumn().run()}>
              {t("删列", "- Col")}
            </button>
            {btn(t("删除表格", "Delete Table"), Trash2, () =>
              chain().deleteTable().run(),
            )}
          </>
        )}
      </div>
      {find && (
        <div className="toolbar search">
          <input
            autoFocus
            placeholder={t("查找", "Find")}
            value={term}
            onChange={(e) => {
              query(e.target.value);
              focus(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") go(index + (e.shiftKey ? -1 : 1));
              if (e.key === "Escape") search(false);
            }}
          />
          <small>
            {hits.length ? index + 1 : 0}/
            {t(`${hits.length} 项`, `${hits.length} matches`)}
          </small>
          {btn(t("上一个", "Previous"), ChevronUp, () => go(index - 1))}
          {btn(t("下一个", "Next"), ChevronDown, () => go(index + 1))}
          <input
            placeholder={t("替换为", "Replace with")}
            value={replacement}
            onChange={(e) => replace(e.target.value)}
          />
          <button
            disabled={!hits[index]}
            onClick={() => {
              const h = hits[index];
              ed.view.dispatch(
                ed.state.tr.insertText(replacement, h.from, h.to),
              );
              focus(0);
            }}
          >
            {t("替换当前", "Replace current")}
          </button>
          <button
            disabled={!hits.length}
            onClick={() => {
              const tr = ed.state.tr;
              for (const h of [...hits].reverse())
                tr.insertText(replacement, h.from, h.to);
              ed.view.dispatch(tr);
              focus(0);
            }}
          >
            {t("全部替换", "Replace All")}
          </button>
          {btn(t("关闭查找", "Close Find"), X, () => search(false))}
        </div>
      )}
      <div className="desk fill">
        {outline && (
          <aside className="pane">
            <h3>{t("文档大纲", "Outline")}</h3>
            {ed.isActive("heading") && (
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const level = ed.getAttributes("heading").level,
                    attrs = ed.getAttributes("textStyle");
                  const tr = ed.state.tr;
                  for (const h of headings)
                    if (h.level === level && h.end > h.pos + 1)
                      tr.addMark(
                        h.pos + 1,
                        h.end,
                        ed.schema.marks.textStyle.create(attrs),
                      );
                  ed.view.dispatch(tr);
                }}
              >
                {t("同步同级标题样式", "Apply style to this level")}
              </button>
            )}
            {headings.map((h) => (
              <button
                key={h.pos}
                draggable
                onDragStart={(e) =>
                  e.dataTransfer.setData("application/x-heading", String(h.pos))
                }
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const n = e.dataTransfer.getData("application/x-heading");
                  if (n) moveSection(Number(n), h.pos);
                }}
                style={{ paddingLeft: 10 + 14 * (h.level - 1) }}
                onClick={() =>
                  chain()
                    .setTextSelection(h.pos + 1)
                    .scrollIntoView()
                    .run()
                }
              >
                {h.text}
              </button>
            ))}
            {!headings.length && (
              <small>
                {t("添加标题后会显示在这里", "Headings will appear here")}
              </small>
            )}
          </aside>
        )}
        <div className="paperScroll scroll fill">
          <div
            className={layout ? "paper paged" : "paper"}
            style={{ zoom: scale / 100 }}
          >
            <EditorContent editor={ed} />
          </div>
        </div>
      </div>
      <footer className="foot">
        <span>{t(`${count} 字符`, `${count} chars`)}</span>
        <span>·</span>
        {p.status}
        <button onClick={() => printMode(!layout)}>
          {t("分页预览", "Page guides")} · ≈ {pages()}
        </button>
        <button onClick={() => chain().setHorizontalRule().run()}>
          {t("分页符", "Page break")}
        </button>
        <div className="fill" />
        {btn(t("缩小", "Zoom Out"), Minus, () =>
          zoom(Math.max(40, scale - 10)),
        )}
        <input
          type="range"
          aria-label={t("缩放", "Zoom")}
          min="40"
          max="180"
          value={scale}
          onChange={(e) => zoom(+e.target.value)}
        />
        {btn(t("放大", "Zoom In"), Plus, () => zoom(Math.min(180, scale + 10)))}
        <button onClick={() => zoom(100)}>{scale}%</button>
      </footer>
    </div>
  );
}
mount("word", Word);
