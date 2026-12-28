import {useStudio,useStudioConnection,client,action,str,closePeers} from "./studioBridge";
import {keys} from "idb-keyval";
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { probe, type ProbeResult } from "@websharp/sdk";
import {
  ArrowUpRight,
  BookMarked,
  Check,
  ChevronRight,
  Clapperboard,
  Code2,
  Download,
  FileText,
  Globe,
  Info,
  LayoutGrid,
  Moon,
  PenTool,
  Presentation,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Table2,
} from "lucide-react";
import { useLang, type LangPref } from "./i18n";
import "./index.css";

type CategoryId = "all" | "ai-dev" | "creative" | "docs" | "security";
type ViewMode = "gallery" | "table";
type TagTone = "stone" | "blue" | "green" | "amber" | "rose";

interface StudioApp {
  id: string;
  file: string;
  icon: typeof Sparkles;
  category: Exclude<CategoryId, "all">;
  tagTone: TagTone;
  nameZh: string;
  nameEn: string;
  catZh: string;
  catEn: string;
  descZh: string;
  descEn: string;
  browserZh: string;
  browserEn: string;
  nativeZh: string;
  nativeEn: string;
  keywords: string;
}

const THEME_KEY = "websharp.portal.theme";

const STUDIO_APPS: StudioApp[] = [
  {
    id: "agent",
    file: "agent.html",
    icon: Sparkles,
    category: "ai-dev",
    tagTone: "blue",
    nameZh: "Agent",
    nameEn: "Agent",
    catZh: "AI 与开发",
    catEn: "AI & Dev",
    descZh:
      "支持 ChatGPT OAuth 与 OpenAI 兼容模型、/swarm 蜂群协作、子代理、原生桌面接管 (/cu) 与右侧 Diff/上下文检查器。",
    descEn:
      "Streaming AI workspace with ChatGPT OAuth, /swarm collaboration, subagents, native Computer Use (/cu), Diff review & context inspector.",
    browserZh: "模型对话、分支、上下文分布",
    browserEn: "Chat, branching, context meter",
    nativeZh: "工作区读写、终端、原生 Computer Use",
    nativeEn: "Local workspace, shell, native Computer Use",
    keywords: "ai chat agent swarm subagent diff computer use llm gpt",
  },
  {
    id: "code",
    file: "code.html",
    icon: Code2,
    category: "ai-dev",
    tagTone: "blue",
    nameZh: "代码编辑器",
    nameEn: "Code",
    catZh: "AI 与开发",
    catEn: "AI & Dev",
    descZh:
      "轻快的多标签代码编辑器，内置命令面板、查找替换、语法高亮与隔离 JS / HTML 实时预览。",
    descEn:
      "Fast multi-tab code editor with command palette, search & replace, syntax highlighting, and live JS/HTML preview.",
    browserZh: "多标签、命令面板、隔离预览",
    browserEn: "Multi-tab, palette, sandboxed preview",
    nativeZh: "打开本机目录树、原路径写回、交互终端",
    nativeEn: "Local folder tree, Ctrl+S writeback, PTY terminal",
    keywords: "editor ide typescript javascript python rust terminal pty",
  },
  {
    id: "illustrator",
    file: "illustrator.html",
    icon: PenTool,
    category: "creative",
    tagTone: "amber",
    nameZh: "矢量绘图",
    nameEn: "Illustrator",
    catZh: "设计与媒体",
    catEn: "Design & Media",
    descZh:
      "类 Adobe Illustrator 矢量工作室：贝塞尔钢笔、直接选择锚点与控制柄、渐变、图层树与标尺吸附。",
    descEn:
      "Adobe Illustrator-inspired vector studio with Bezier pen, anchor handles, gradients, layers, and snapping rulers.",
    browserZh: "钢笔/路径/图层、SVG / 2x PNG 导出",
    browserEn: "Pen/paths/layers, SVG & 2x PNG export",
    nativeZh: "本机文件打开与原生目录导出",
    nativeEn: "Open & export directly to local folders",
    keywords: "vector svg design bezier pen graphics draw artboard",
  },
  {
    id: "prompts",
    file: "prompts.html",
    icon: BookMarked,
    category: "docs",
    tagTone: "stone",
    nameZh: "提示词记录本",
    nameEn: "Prompts",
    catZh: "文档与知识",
    catEn: "Docs & Notes",
    descZh:
      "管理单模板与多角色提示词，实时解析 {{变量:默认值}}、预设调试、版本行级 Diff，并一键发给 Agent。",
    descEn:
      "Organize single & multi-role prompts with live {{variable}} playground, presets, version diffs, and Send to Agent.",
    browserZh: "变量调试、Token 估算、版本 Diff",
    browserEn: "Variables playground, tokens, version diff",
    nativeZh: "本机文件夹 JSON 双向同步",
    nativeEn: "Two-way local folder JSON sync",
    keywords: "prompt notebook templates variables versions diff agent",
  },
  {
    id: "quest",
    file: "quest.html",
    icon: ShieldCheck,
    category: "security",
    tagTone: "green",
    nameZh: "权限试炼",
    nameEn: "Permission Quest",
    catZh: "安全与沙箱",
    catEn: "Security & Sandbox",
    descZh:
      "5 关 60fps 互动小游戏，直观体验 probe 探测、应用私有目录、最小选区、OS 内核沙箱与实时撤权。",
    descEn:
      "Interactive 5-stage 60fps arcade demonstrating probe(), isolated app root, picker scope, OS sandbox, and revocation.",
    browserZh: "60fps 试炼场与实时权限遥测",
    browserEn: "60fps arcade & live protocol telemetry",
    nativeZh: "全链路验证沙箱、进程、网络与撤权",
    nativeEn: "Live sandbox, proc, network & revocation trials",
    keywords: "game test sandbox security permissions demo quest",
  },
  {
    id: "video",
    file: "video.html",
    icon: Clapperboard,
    category: "creative",
    tagTone: "amber",
    nameZh: "视频剪辑",
    nameEn: "Video",
    catZh: "设计与媒体",
    catEn: "Design & Media",
    descZh:
      "时间轴剪辑、逐帧定位、分割、变速、调色、字幕与配乐，支持浏览器 WebCodecs 导出与工程打包。",
    descEn:
      "Timeline video editor with frame stepping, splitting, speed, color adjustments, captions, music, and WebCodecs MP4.",
    browserZh: "时间轴剪辑、字幕、WebCodecs MP4",
    browserEn: "Timeline, captions, WebCodecs MP4",
    nativeZh: "调用本机 FFmpeg 逐帧渲染 H.264 / AAC",
    nativeEn: "Native local FFmpeg frame-accurate H.264 render",
    keywords: "video editor timeline ffmpeg mp4 media clip subtitle",
  },
  {
    id: "word",
    file: "word.html",
    icon: FileText,
    category: "docs",
    tagTone: "stone",
    nameZh: "文稿",
    nameEn: "Word",
    catZh: "文档与知识",
    catEn: "Docs & Notes",
    descZh:
      "干净流畅的富文本写作环境，支持标题大纲、表格、图片、查找替换，以及 DOCX / HTML / PDF 互通。",
    descEn:
      "Focused rich-text document editor with outline, tables, images, find & replace, and DOCX / HTML / PDF export.",
    browserZh: "富文本、表格、DOCX 读写与打印",
    browserEn: "Rich text, tables, DOCX roundtrip & print",
    nativeZh: "本机文稿读取与定向目录导出",
    nativeEn: "Local document reading & directory export",
    keywords: "word document docx writer rich text notes outline",
  },
  {
    id: "ppt",
    file: "ppt.html",
    icon: Presentation,
    category: "docs",
    tagTone: "stone",
    nameZh: "演示文稿",
    nameEn: "Slides",
    catZh: "文档与知识",
    catEn: "Docs & Notes",
    descZh:
      "多页幻灯片编排、形状与图层管理、演讲者备注、全屏放映，并支持 Ctrl+S 直接写回本地 PPTX。",
    descEn:
      "Multi-slide presentation studio with shapes, layers, speaker notes, full-screen play, and in-place Ctrl+S PPTX save.",
    browserZh: "多页编辑、放映、PPTX 读写",
    browserEn: "Slides, presenter mode, PPTX roundtrip",
    nativeZh: "本机 PPTX 读取与原路径保存",
    nativeEn: "Local PPTX open & writeback",
    keywords: "ppt slides presentation deck powerpoint pptx",
  },
];

// A cold native host may still be starting when the portal opens.
const probeRuntime = () => probe({ timeoutMs: 3500 });

function StudioPortal() {
  const { lang, pref, setPref, t } = useLang();
  const connection = useStudioConnection();

  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark") return saved;
      return window.matchMedia?.("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    } catch {
      return "light";
    }
  });

  const [view, setView] = useState<ViewMode>("gallery");
  const [category, setCategory] = useState<CategoryId>("all");
  const [query, setQuery] = useState("");
  const [langOpen, setLangOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdIndex, setCmdIndex] = useState(0);
  const [runtimeProbe, setRuntimeProbe] = useState<ProbeResult | null>(null);

  const langMenuRef = useRef<HTMLDivElement>(null);
  const cmdInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  useEffect(() => {
    document.title = t(
      "Web# Studio · 单文件本地 Web 应用套件",
      "Web# Studio · Standalone Local Web Apps",
    );
  }, [lang]);

  useEffect(() => {
    let alive = true;
    void probeRuntime()
      .then((res) => {
        if (alive) setRuntimeProbe(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Close language popover on outside click
  useEffect(() => {
    if (!langOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!langMenuRef.current?.contains(e.target as Node)) setLangOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [langOpen]);

  // Global Cmd+K / Ctrl+K quick jump palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => {
          const next = !v;
          if (next) {
            setCmdQuery("");
            setCmdIndex(0);
            requestAnimationFrame(() => cmdInputRef.current?.focus());
          }
          return next;
        });
      } else if (e.key === "Escape" && cmdOpen) {
        setCmdOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cmdOpen]);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return STUDIO_APPS.filter((app) => {
      if (category !== "all" && app.category !== category) return false;
      if (!q) return true;
      const hay = [
        app.id,
        app.file,
        app.nameZh,
        app.nameEn,
        app.catZh,
        app.catEn,
        app.descZh,
        app.descEn,
        app.catZh,app.catEn,app.nativeZh,app.nativeEn,app.browserZh,app.browserEn,app.keywords,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [category, query]);

  const cmdMatches = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    if (!q) return STUDIO_APPS;
    return STUDIO_APPS.filter((app) => {
      const hay = [
        app.id,
        app.file,
        app.nameZh,
        app.nameEn,
        app.descZh,
        app.descEn,
        app.catZh,app.catEn,app.nativeZh,app.nativeEn,app.browserZh,app.browserEn,app.keywords,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [cmdQuery]);

  const categories: { id: CategoryId; label: string }[] = [
    { id: "all", label: t("全部", "All") },
    { id: "ai-dev", label: t("AI 与开发", "AI & Dev") },
    { id: "creative", label: t("设计与媒体", "Design & Media") },
    { id: "docs", label: t("文档与知识", "Docs & Notes") },
    { id: "security", label: t("安全与沙箱", "Security") },
  ];

  const langOptions: { id: LangPref; label: string }[] = [
    { id: "auto", label: t("跟随系统", "System Auto") },
    { id: "zh", label: "简体中文" },
    { id: "en", label: "English" },
  ];

  const runtimeOnline = !!runtimeProbe?.available;
  const [drafts, setDrafts] = useState<string[]>([]);
  useEffect(() => {
    const refresh = () =>
      void keys()
        .then((keys) => setDrafts(keys.map(String)))
        .catch(() => {});
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  const [opening, setOpening] = useState(false);
  async function launchFile() {
    if (opening) return;
    setOpening(true);
    try {
      const picker = (
        window as Window & {
          showOpenFilePicker?: () => Promise<FileSystemFileHandle[]>;
        }
      ).showOpenFilePicker;
      const handle = picker ? (await picker())[0] : undefined;
      const file = handle
        ? await handle.getFile()
        : await new Promise<File | undefined>((resolve) => {
            const el = document.createElement("input");
            el.type = "file";
            el.onchange = () => resolve(el.files?.[0]);
            el.oncancel = () => resolve(undefined);
            el.click();
          });
      if (!file) return;
      const name = file.name.toLowerCase();
      let app = /\.pptx$/.test(name)
        ? "ppt"
        : /\.(txt|docx|html?)$/.test(name)
          ? "word"
          : /\.(svg|wai\.json)$/.test(name)
            ? "illustrator"
            : /\.pfilm$/.test(name)
              ? "video"
              : "code";
      if (
        app === "code" &&
        name.endsWith(".json") &&
        file.size < 16 * 1024 * 1024
      )
        try {
          const o = JSON.parse(await file.text());
          if (o.items && o.folders) app = "prompts";
          else if (o.artboard && o.shapes) app = "illustrator";
        } catch {}
      const { target } = (await client("studio_open", { app })) as {
        target: unknown;
      };
      try {
        await client("studio_invoke", {
          target,
          command: "openFile",
          input: { file, handle },
        });
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "DataCloneError"))
          throw e;
        await client("studio_invoke", {
          target,
          command: "openFile",
          input: { file },
        });
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        alert(String(e));
    } finally {
      setOpening(false);
      closePeers();
    }
  }
  useStudio("index", {
    key: "portal",
    version: query,
    read: () => ({
      apps: filteredApps.map((a) => ({
        id: a.id,
        name: a.nameEn,
        file: a.file,
      })),
      runtime: runtimeProbe?.runtimeVersion,
      localAccess: runtimeProbe?.localAccess,
    }),
    commands: {
      search: action(
        "query: filter Studio apps",
        (a) => {
          setQuery(str(a.query));
          setCategory("all");
        },
        "view",
      ),
      launch: action(
        "id: launch registered Studio page. Use studio_open for direct control.",
        (a) => {
          const app = STUDIO_APPS.find((x) => x.id === a.id);
          if (!app || !window.open(app.file, "_blank"))
            throw Error("Cannot launch");
        },
        "disk",
      ),
    },
  });

  return (
    <>
      {/* Sticky Minimal Notion Topbar */}
      <header className="ntTopbar">
        <nav className="ntBreadcrumb" aria-label={t("路径导航", "Breadcrumb")}>
          <button
            id="portal-breadcrumb-home"
            type="button"
            className="ntCrumbBtn"
            onClick={() => {
              setCategory("all");
              setQuery("");
            }}
          >
            <span className="ntMiniMark" aria-hidden="true">
              W#
            </span>
            <span>Web#</span>
          </button>
          <span className="ntSlash" aria-hidden="true">
            /
          </span>
          <span className="ntCrumbCurrent">Studio</span>
        </nav>

        <div className="ntTopActions">
          <button
            id="portal-runtime-status"
            type="button"
            className="ntTopBtn"
            title={
              runtimeOnline
                ? t(
                    "已检测到本机 Web# 运行时，打开任意应用将自动连接",
                    "Local Web# runtime detected; apps connect automatically",
                  )
                : t(
                    "当前处于纯浏览器模式，点击重新探测本机 Web#",
                    "Pure browser mode — click to re-probe local Web# runtime",
                  )
            }
            onClick={() => {
              void probeRuntime()
                .then((res) => setRuntimeProbe(res))
                .catch(() => {});
            }}
          >
            {runtimeProbe?.runtimeVersion && (
              <small>
                v{runtimeProbe.runtimeVersion} · {runtimeProbe.mode}
              </small>
            )}
            <span className={"ntStatusDot" + (runtimeOnline ? " ok" : "")} />
            <span className="ntHideSm">
              {runtimeOnline
                ? t(
                    `Web# 就绪 · ${runtimeProbe?.localAccess === "global" ? "全局" : runtimeProbe?.localAccess === "none" ? "禁止访问" : "沙箱"}`,
                    `Web# Ready · ${runtimeProbe?.localAccess === "global" ? "Global" : runtimeProbe?.localAccess === "none" ? "No access" : "Sandbox"}`,
                  )
                : runtimeProbe?.extensionInstalled &&
                    !runtimeProbe.hostConnected
                  ? t("运行时未连接", "Runtime offline")
                  : t("浏览器模式", "Browser Mode")}
            </span>
          </button>

          <button
            id="portal-quick-jump"
            type="button"
            className="ntTopBtn"
            onClick={() => {
              setCmdOpen(true);
              setCmdQuery("");
              setCmdIndex(0);
              requestAnimationFrame(() => cmdInputRef.current?.focus());
            }}
          >
            <Search />
            <span className="ntHideSm">{t("快速跳转", "Quick Jump")}</span>
            <kbd className="ntKbd">⌘K</kbd>
          </button>

          <div className="ntLangWrap" ref={langMenuRef}>
            <button
              id="portal-lang-btn"
              type="button"
              className="ntTopBtn iconOnly"
              aria-label={t("切换语言", "Language")}
              aria-expanded={langOpen}
              onClick={() => setLangOpen((v) => !v)}
            >
              <Globe />
            </button>
            {langOpen && (
              <div className="ntPopover" role="menu">
                {langOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={pref === opt.id}
                    onClick={() => {
                      setPref(opt.id);
                      setLangOpen(false);
                    }}
                  >
                    <span>{opt.label}</span>
                    {pref === opt.id && <Check />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            id="portal-theme-btn"
            type="button"
            className="ntTopBtn iconOnly"
            aria-label={
              theme === "dark"
                ? t("切换浅色模式", "Switch to Light Mode")
                : t("切换深色模式", "Switch to Dark Mode")
            }
            onClick={() => setTheme((v) => (v === "dark" ? "light" : "dark"))}
          >
            {theme === "dark" ? <Sun /> : <Moon />}
          </button>

          <a
            id="portal-github-link"
            className="ntTopBtn"
            href="https://github.com/vexpaer/websharp-studio"
            target="_blank"
            rel="noreferrer"
          >
            <span className="ntHideSm">GitHub</span>
            <ArrowUpRight />
          </a>
        </div>
      </header>

      {/* Understated Architectural Cover Strip */}
      <div className="ntCover" aria-hidden="true">
        <svg
          className="ntCoverPattern"
          viewBox="0 0 1440 160"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
        >
          <path
            d="M0 112 C 260 68, 520 144, 820 92 C 1060 50, 1260 116, 1440 76"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <path
            d="M0 134 C 310 92, 580 158, 900 108 C 1120 72, 1300 128, 1440 94"
            stroke="currentColor"
            strokeWidth="0.9"
          />
          <circle
            cx="1180"
            cy="48"
            r="72"
            stroke="currentColor"
            strokeWidth="0.9"
          />
          <circle
            cx="1180"
            cy="48"
            r="118"
            stroke="currentColor"
            strokeWidth="0.7"
          />
        </svg>
      </div>

      {/* Main Centered Editorial Column */}
      <main className="ntPage">
        <div className="ntEmblemWrap" aria-hidden="true">
          <span className="ntEmblemGlyph">W#</span>
        </div>

        <section className="ntHero">
          <h1 className="ntTitle">Web# Studio</h1>
          <p className="ntLead">
            {t(
              "八款零 CDN、开箱即用的单文件 HTML 应用套件。浏览器中即可直接创作；接入本机 Web# 运行时后，自动在 OS 内核沙箱内解锁本地文件、终端、FFmpeg 渲染与原生能力。",
              "Eight standalone, zero-CDN single-HTML applications. Use instantly in any browser, or connect the Web# local runtime to unlock sandboxed local files, terminals, native rendering, and workflows.",
            )}
          </p>
        </section>

        {/* Signature Notion Callout Block */}
        <section
          className="ntCallout"
          aria-label={t("快速开始", "Getting started")}
        >
          <div className="ntCalloutBody">
            <Info className="ntCalloutIcon" />
            <div className="ntCalloutText">
              <strong>
                {runtimeOnline
                  ? t(
                      "已检测到本机 Web# 运行时 — 所有应用已就绪",
                      "Local Web# runtime detected — native features ready",
                    )
                  : t(
                      "在线即刻体验，或下载离线单文件合集",
                      "Launch online instantly, or download the offline bundle",
                    )}
              </strong>
              <span>
                {runtimeOnline
                  ? t(
                      "点击下方任意应用即可自动建立受控会话，无需额外配置。权限与沙箱级别始终由扩展管理中心掌控。",
                      "Click any app below to auto-connect inside your OS kernel sandbox. Permissions stay under your control.",
                    )
                  : t(
                      "每个页面均可直接在线运行并支持离线双击打开；安装 Web# 扩展与本机服务后即可无缝解锁本地能力。",
                      "Every page runs directly in the browser or offline as a standalone HTML file. Install Web# to unlock local runtime primitives.",
                    )}
              </span>
            </div>
          </div>

          <div className="ntCalloutActions" style={{ flexWrap: "wrap" }}>
            <button
              disabled={opening}
              className="ntActionBtn primary"
              onClick={() => void launchFile()}
            >
              {opening
                ? t("请在新标签页继续", "Continue in the new tab")
                : t("打开本地文件…", "Open local file…")}
            </button>
            {connection?.resume && (
              <button className="ntActionBtn" onClick={connection.resume}>
                {t("恢复 Agent", "Resume Agent")}
              </button>
            )}
            <button
              className="ntActionBtn"
              onClick={connection?.disconnect ?? (() => window.dispatchEvent(new Event("studio-pair")))}
            >
              {connection ? t("断开 Agent", "Disconnect Agent") : t("连接 Agent", "Pair Agent")}
            </button>
            {drafts
              .slice()
              .reverse()
              .flatMap((key) => {
                const slot = key.split(".")[3];
                const a = STUDIO_APPS.find(
                  (a) =>
                    key === "studio." + a.id + ".1" + (slot ? "." + slot : ""),
                );
                return a
                  ? [
                      <a
                        key={key}
                        href={a.file + (slot ? "#draft=" + slot : "")}
                        className="ntActionBtn"
                      >
                        {t("恢复草稿", "Resume")} · {a.nameEn}{" "}
                        {slot?.slice(0, 4)}
                      </a>,
                    ]
                  : [];
              })
              .slice(0, 5)}
            {location.protocol !== "file:" && (
              <select
                className="ntActionBtn"
                aria-label="Download HTML"
                value=""
                onChange={(e) => {
                  if (!e.target.value) return;
                  const a = document.createElement("a");
                  a.href = e.target.value;
                  a.download = e.target.value;
                  a.click();
                }}
              >
                <option value="">{t("单独下载 HTML", "Download HTML")}</option>
                {STUDIO_APPS.map((a) => (
                  <option key={a.id} value={a.file}>
                    {a.nameEn}
                  </option>
                ))}
              </select>
            )}
            <a
              id="portal-try-quest"
              className="ntActionBtn primary"
              href="quest.html"
            >
              <ShieldCheck />
              <span>{t("体验权限试炼", "Try Permission Quest")}</span>
            </a>
            <a
              id="portal-download-zip"
              style={
                location.protocol === "file:" ? { display: "none" } : undefined
              }
              className="ntActionBtn"
              href="WebSharp-Studio.zip"
              download="WebSharp-Studio.zip"
            >
              <Download />
              <span>{t("下载离线包", "Offline ZIP")}</span>
            </a>
            <a
              id="portal-core-repo"
              className="ntActionBtn"
              href="https://github.com/vexpaer/WebSharp"
              target="_blank"
              rel="noreferrer"
            >
              <span>{t("安装 Web#", "Get Web#")}</span>
              <ArrowUpRight />
            </a>
          </div>
        </section>

        {/* Notion Inline Database: Applications */}
        <section className="ntDbSection" aria-labelledby="apps-db-heading">
          <div className="ntDbHeader">
            <h2 id="apps-db-heading" className="ntDbTitle">
              <span>{t("应用目录", "Applications")}</span>
              <span className="ntDbCount">{filteredApps.length}</span>
            </h2>
          </div>

          <div className="ntDbToolbar">
            <div className="ntDbLeft">
              <div
                className="ntViewTabs"
                role="tablist"
                aria-label={t("视图切换", "View switcher")}
              >
                <button
                  id="view-tab-gallery"
                  type="button"
                  role="tab"
                  aria-selected={view === "gallery"}
                  className={
                    "ntViewTab" + (view === "gallery" ? " active" : "")
                  }
                  onClick={() => setView("gallery")}
                >
                  <LayoutGrid />
                  <span>{t("画廊", "Gallery")}</span>
                </button>
                <button
                  id="view-tab-table"
                  type="button"
                  role="tab"
                  aria-selected={view === "table"}
                  className={"ntViewTab" + (view === "table" ? " active" : "")}
                  onClick={() => setView("table")}
                >
                  <Table2 />
                  <span>{t("表格", "Table")}</span>
                </button>
              </div>

              <span className="ntDividerV" aria-hidden="true" />

              <div
                className="ntFilterRow"
                role="group"
                aria-label={t("按分类筛选", "Filter by category")}
              >
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    id={`filter-${cat.id}`}
                    type="button"
                    className={
                      "ntFilterPill" + (category === cat.id ? " active" : "")
                    }
                    onClick={() => setCategory(cat.id)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="ntSearchInline">
              <Search aria-hidden="true" />
              <input
                id="portal-filter-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("筛选应用…", "Filter apps…")}
                aria-label={t("筛选应用", "Filter applications")}
              />
            </label>
          </div>

          {filteredApps.length === 0 ? (
            <div className="ntEmpty">
              {t(
                "没有匹配的应用，试试清空筛选关键词。",
                "No matching applications. Try clearing the filter.",
              )}
            </div>
          ) : view === "gallery" ? (
            <div className="ntGallery" data-testid="portal-gallery">
              {filteredApps.map((app) => {
                const Icon = app.icon;
                return (
                  <a
                    key={app.id}
                    id={`app-card-${app.id}`}
                    className="ntCard"
                    href={app.file}
                  >
                    <div className="ntCardTop">
                      <div className="ntCardIdentity">
                        <span className="ntAppIcon">
                          <Icon />
                        </span>
                        <div className="ntCardTitleGroup">
                          <span className="ntCardTitle">
                            {lang === "zh" ? app.nameZh : app.nameEn}
                          </span>
                          <span className="ntCardFile">{app.file}</span>
                        </div>
                      </div>
                      <ArrowUpRight className="ntArrow" />
                    </div>

                    <p className="ntCardDesc">
                      {lang === "zh" ? app.descZh : app.descEn}
                    </p>

                    <div className="ntCardProps">
                      <span className={`ntTag ${app.tagTone}`}>
                        {lang === "zh" ? app.catZh : app.catEn}
                      </span>
                      <span className="ntNativeHint">
                        {lang === "zh" ? app.nativeZh : app.nativeEn}
                      </span>
                    </div>
                  </a>
                );
              })}
            </div>
          ) : (
            <div className="ntTableWrap" data-testid="portal-table">
              <table className="ntTable">
                <thead>
                  <tr>
                    <th>{t("应用名称", "Application")}</th>
                    <th>{t("分类", "Category")}</th>
                    <th>{t("浏览器内可用", "In Browser")}</th>
                    <th>{t("连接 Web# 后", "With Web# Runtime")}</th>
                    <th>{t("入口", "Launch")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredApps.map((app) => {
                    const Icon = app.icon;
                    return (
                      <tr key={app.id}>
                        <td>
                          <a className="ntTableName" href={app.file}>
                            <Icon />
                            <span>
                              {lang === "zh" ? app.nameZh : app.nameEn}
                            </span>
                          </a>
                        </td>
                        <td>
                          <span className={`ntTag ${app.tagTone}`}>
                            {lang === "zh" ? app.catZh : app.catEn}
                          </span>
                        </td>
                        <td className="ntTableMuted">
                          {lang === "zh" ? app.browserZh : app.browserEn}
                        </td>
                        <td className="ntTableMuted">
                          {lang === "zh" ? app.nativeZh : app.nativeEn}
                        </td>
                        <td>
                          <a className="ntTableOpen" href={app.file}>
                            <span>{app.file}</span>
                            <ArrowUpRight size={12} />
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Notion Toggle Disclosure Blocks */}
        <section
          className="ntToggles"
          aria-label={t("文档与说明", "Notes & Documentation")}
        >
          <h2 className="ntSectionHeading">{t("使用说明", "Notes")}</h2>

          <details className="ntToggle" open>
            <summary>
              <ChevronRight className="ntToggleCaret" />
              <span>
                {t(
                  "零安装在线运行 & 单文件离线双击打开",
                  "Instant online access & single-file offline portability",
                )}
              </span>
            </summary>
            <div className="ntToggleBody">
              <p>
                {t(
                  "上方全部 8 款应用既托管在当前 GitHub Pages HTTPS 站点，也可以通过点击「下载离线包」获取 ",
                  "All 8 applications above run directly on this HTTPS GitHub Pages site and are also packaged inside ",
                )}
                <code>WebSharp-Studio.zip</code>
                {t(
                  "，解压后双击任意 .html 文件即可离线运行，不依赖外部 CDN。",
                  " — unzip and double-click any .html file offline with zero external CDN dependencies.",
                )}
              </p>
            </div>
          </details>

          <details className="ntToggle">
            <summary>
              <ChevronRight className="ntToggleCaret" />
              <span>
                {t(
                  "如何连接本机 Web# 运行时并确保安全？",
                  "How does the local Web# runtime stay safe?",
                )}
              </span>
            </summary>
            <div className="ntToggleBody">
              <p>
                {t("安装 ", "Install ")}
                <a
                  href="https://github.com/vexpaer/WebSharp"
                  target="_blank"
                  rel="noreferrer"
                >
                  Web# Runtime
                </a>
                {t(
                  "（支持 Windows / macOS / Linux 与主流浏览器扩展）后，打开当前 HTTPS 页面或本地 HTML 会自动建立受控连接。默认一切站点均运行在 OS 内核沙箱（AppContainer / Landlock / App Sandbox）中，每次目录选取、进程启动与网络访问都受细粒度授权控制。",
                  " (Windows / macOS / Linux + browser extension). Pages auto-connect inside an OS kernel sandbox (AppContainer / Landlock / App Sandbox) by default, with explicit per-scope user consent.",
                )}
              </p>
            </div>
          </details>

          <details className="ntToggle">
            <summary>
              <ChevronRight className="ntToggleCaret" />
              <span>
                {t(
                  "开发者指南、迁移手册与 AI Skill",
                  "Developer guides, migration handbook & AI Skill",
                )}
              </span>
            </summary>
            <div className="ntToggleBody">
              <p>
                {t(
                  "想把 Electron / Tauri / Python 工具迁移成单文件 Web# 应用？查看 ",
                  "Migrating an Electron, Tauri, or CLI app to single-HTML? Explore the ",
                )}
                <a
                  href="https://github.com/vexpaer/WebSharp/blob/main/docs/guides/quickstart.md"
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("快速上手指南", "Quickstart Guide")}
                </a>
                {" · "}
                <a
                  href="https://github.com/vexpaer/WebSharp/blob/main/docs/guides/migration.md"
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("迁移指南", "Migration Guide")}
                </a>
                {" · "}
                <a
                  href="https://github.com/vexpaer/WebSharp/blob/main/skills/websharp-dev/SKILL.md"
                  target="_blank"
                  rel="noreferrer"
                >
                  SKILL.md
                </a>
                {" · "}
                <a
                  href="https://github.com/vexpaer/WebSharp/blob/main/FUTURE.md"
                  target="_blank"
                  rel="noreferrer"
                >
                  FUTURE.md
                </a>
                。
              </p>
            </div>
          </details>
        </section>

        <footer className="ntFooter">
          <span>Web# Studio · Protocol v3</span>
          <div className="ntFooterLinks">
            <a
              href="https://github.com/vexpaer/WebSharp"
              target="_blank"
              rel="noreferrer"
            >
              Web# Core
            </a>
            <a
              href="https://github.com/vexpaer/websharp-studio"
              target="_blank"
              rel="noreferrer"
            >
              Studio Repo
            </a>
            <a href="quest.html">{t("权限试炼", "Permission Quest")}</a>
            <a href="privacy.html">{t("隐私政策", "Privacy")}</a>
            <a
              style={
                location.protocol === "file:" ? { display: "none" } : undefined
              }
              href="WebSharp-Studio.zip"
              download="WebSharp-Studio.zip"
            >
              WebSharp-Studio.zip
            </a>
          </div>
        </footer>
      </main>

      {/* Notion-Style Quick Jump Command Palette (Cmd+K) */}
      {cmdOpen && (
        <div
          className="ntBackdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setCmdOpen(false);
          }}
        >
          <div
            className="ntCmdDialog"
            role="dialog"
            aria-modal="true"
            aria-label={t("快速跳转应用", "Quick Jump")}
          >
            <div className="ntCmdInputRow">
              <Search aria-hidden="true" />
              <input
                ref={cmdInputRef}
                id="portal-cmd-input"
                value={cmdQuery}
                onChange={(e) => {
                  setCmdQuery(e.target.value);
                  setCmdIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setCmdIndex((i) =>
                      cmdMatches.length ? (i + 1) % cmdMatches.length : 0,
                    );
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setCmdIndex((i) =>
                      cmdMatches.length
                        ? (i - 1 + cmdMatches.length) % cmdMatches.length
                        : 0,
                    );
                  } else if (e.key === "Enter" && cmdMatches[cmdIndex]) {
                    e.preventDefault();
                    window.location.href = cmdMatches[cmdIndex].file;
                  }
                }}
                placeholder={t(
                  "输入应用名称或功能，回车立即打开…",
                  "Type an application name or keyword to jump…",
                )}
              />
              <kbd className="ntKbd">Esc</kbd>
            </div>
            <div className="ntCmdList">
              {cmdMatches.length === 0 ? (
                <div
                  style={{
                    padding: "24px 12px",
                    textAlign: "center",
                    fontSize: 13.5,
                    color: "var(--n-muted)",
                  }}
                >
                  {t("未找到匹配应用", "No matching applications")}
                </div>
              ) : (
                cmdMatches.map((app, i) => {
                  const Icon = app.icon;
                  return (
                    <a
                      key={app.id}
                      href={app.file}
                      className={
                        "ntCmdItem" + (i === cmdIndex ? " active" : "")
                      }
                      onMouseEnter={() => setCmdIndex(i)}
                    >
                      <div className="ntCmdItemLeft">
                        <Icon />
                        <div className="ntCmdItemMeta">
                          <strong>
                            {lang === "zh" ? app.nameZh : app.nameEn}
                          </strong>
                          <span>{lang === "zh" ? app.descZh : app.descEn}</span>
                        </div>
                      </div>
                      <span className="ntCardFile">{app.file}</span>
                    </a>
                  );
                })
              )}
            </div>
            <div className="ntCmdFoot">
              <span>
                {t("↑ ↓ 选择 · Enter 打开", "↑ ↓ Navigate · Enter Open")}
              </span>
              <span>Web# Studio</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StudioPortal />);
