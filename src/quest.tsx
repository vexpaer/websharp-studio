import {useStudio,action,num} from "./studioBridge";
import { useEffect, useRef, useState } from "react";
import {
  probe,
  WebSharpError,
  type PathRef,
  type ProbeResult,
  type Proc,
} from "@websharp/sdk";
import {
  Activity,
  Check,
  FolderOpen,
  Globe,
  Lock,
  Moon,
  Package,
  Play,
  Radar,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Square,
  Sun,
  Terminal,
  Trash2,
  Unplug,
  Zap,
} from "lucide-react";
import { Header, Icon, mount, uid, useApp } from "./common";
import { useLang } from "./i18n";
import "./quest.css";

type StageId = 1 | 2 | 3 | 4 | 5;
type LogKind = "ok" | "blocked" | "err" | "sim";

interface TelemetryEntry {
  id: string;
  time: string;
  op: string;
  kind: LogKind;
  code: string;
  ms?: number;
  summary: string;
  detail?: string;
}

interface Orb {
  x: number;
  y: number;
  r: number;
  hue: number;
  pulse: number;
}

interface Hazard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

const THEME_KEY = "websharp.quest.theme";
const LOCAL_SAVE_KEY = "websharp.quest.localSave";
const APP_SAVE_REF: PathRef = { root: "app", path: "quest-save.json" };

function nowLabel() {
  return new Date().toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function PermissionQuest() {
  const { rt, mode, localAccess, platform, notice, settings } = useApp();
  const { t } = useLang();

  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      return saved === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });

  const [stage, setStage] = useState<StageId>(1);
  const [completed, setCompleted] = useState<Record<StageId, boolean>>({
    1: false,
    2: false,
    3: false,
    4: false,
    5: false,
  });
  const [score, setScore] = useState(0);
  const [orbsCollected, setOrbsCollected] = useState(0);
  const [combo, setCombo] = useState(1);
  const [arenaBanner, setArenaBanner] = useState("");
  const [probeData, setProbeData] = useState<ProbeResult | null>(null);
  const [capabilities, setCapabilities] = useState<string[]>([]);
  const [pickedDir, setPickedDir] = useState<PathRef | null>(null);
  const [stageOutput, setStageOutput] = useState("");
  const [telTab, setTelTab] = useState<"log" | "caps">("log");
  const [logs, setLogs] = useState<TelemetryEntry[]>([]);
  const [netUrl, setNetUrl] = useState("https://example.com");
  const [workerRunning, setWorkerRunning] = useState(false);
  const [workerLines, setWorkerLines] = useState<string[]>([]);
  const [revokedCount, setRevokedCount] = useState(0);
  useStudio("quest", {
    key: "quest",
    version: stage,
    read: () => ({ stage, score, completed, orbsCollected }),
    commands: {
      stage: action(
        "stage: 1 to 5, view stage only",
        (a) => setStage(Math.trunc(num(a.stage, 1, 5)) as StageId),
        "view",
      ),
    },
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<Proc | null>(null);
  const workerAbortRef = useRef<AbortController | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const pointerTargetRef = useRef<{ x: number; y: number } | null>(null);
  const burstRef = useRef<(color: string, count?: number) => void>(() => {});
  const shieldLevelRef = useRef(0);

  const completedCount = Object.values(completed).filter(Boolean).length;
  shieldLevelRef.current = completedCount;

  useEffect(() => {
    document.body.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  function addLog(entry: Omit<TelemetryEntry, "id" | "time">) {
    setLogs((prev) => [
      { id: uid(), time: nowLabel(), ...entry },
      ...prev.slice(0, 79),
    ]);
  }

  function markStage(id: StageId, bannerMsg: string, points = 50) {
    setArenaBanner(bannerMsg);
    burstRef.current("#10b981", 26);
    setCompleted((prev) => {
      if (prev[id]) return prev;
      setScore((s) => s + points);
      return { ...prev, [id]: true };
    });
  }

  // Subscribe to session lifecycle events when connected
  useEffect(() => {
    if (!rt) {
      setCapabilities([]);
      return;
    }
    let active = true;
    void rt
      .info()
      .then((info) => {
        if (!active) return;
        setCapabilities(info.capabilities || []);
        addLog({
          op: "session.info",
          kind: "ok",
          code: "CONNECTED",
          summary: `${info.mode} · ${info.localAccess ?? "sandbox"} · ${info.platform ?? "unknown"} (${info.capabilities.length} caps)`,
        });
      })
      .catch(() => {});

    const offRevoked = rt.on("revoked", (ev) => {
      setRevokedCount((c) => c + 1);
      addLog({
        op: "session.on('revoked')",
        kind: "blocked",
        code: "REVOKED",
        summary: t(
          "捕获到实时撤权事件！应用已平滑退回纯浏览器降级模式。",
          "Captured live revocation event! Gracefully fell back to Pure Browser mode.",
        ),
        detail: JSON.stringify(ev),
      });
      markStage(
        5,
        t(
          "已捕获 session.on('revoked') 实时撤权事件！",
          "Captured live session.on('revoked') event!",
        ),
        100,
      );
    });
    const offClose = rt.on("close", (ev) => {
      addLog({
        op: "session.on('close')",
        kind: "blocked",
        code: "CLOSED",
        summary: t("会话已关闭", "Session closed"),
        detail: JSON.stringify(ev),
      });
    });

    return () => {
      active = false;
      offRevoked();
      offClose();
    };
  }, [rt]);

  // Run initial side-effect-free probe()
  useEffect(() => {
    void runProbe(true);
    return () => {
      workerAbortRef.current?.abort();
      void workerRef.current?.stop({ force: true }).catch(() => {});
    };
  }, []);

  // 60fps Canvas Arcade Game Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let anim = 0;
    const player = { x: 140, y: 138, vx: 0, vy: 0, r: 14 };
    const orbs: Orb[] = Array.from({ length: 5 }, (_, i) => ({
      x: 240 + i * 95,
      y: 65 + ((i * 53) % 150),
      r: 8,
      hue: 155 + i * 18,
      pulse: i * 0.9,
    }));
    const hazards: Hazard[] = [
      { x: 420, y: 90, vx: 1.8, vy: 1.4, r: 10 },
      { x: 560, y: 195, vx: -1.6, vy: -1.5, r: 10 },
    ];
    const particles: Particle[] = [];

    burstRef.current = (color: string, count = 18) => {
      for (let i = 0; i < count; i++) {
        const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const sp = 1.6 + Math.random() * 3.4;
        particles.push({
          x: player.x,
          y: player.y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 1,
          color,
        });
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      const k = e.key.toLowerCase();
      if (
        ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(
          k,
        )
      ) {
        keysRef.current.add(k);
        pointerTargetRef.current = null;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    let tick = 0;
    const frame = () => {
      tick++;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 720;
      const h = canvas.clientHeight || 276;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Move player via keys or click target
      let ax = 0;
      let ay = 0;
      const keys = keysRef.current;
      if (keys.has("w") || keys.has("arrowup")) ay -= 1;
      if (keys.has("s") || keys.has("arrowdown")) ay += 1;
      if (keys.has("a") || keys.has("arrowleft")) ax -= 1;
      if (keys.has("d") || keys.has("arrowright")) ax += 1;

      if (ax !== 0 || ay !== 0) {
        const len = Math.hypot(ax, ay) || 1;
        player.vx = player.vx * 0.8 + (ax / len) * 1.15;
        player.vy = player.vy * 0.8 + (ay / len) * 1.15;
      } else if (pointerTargetRef.current) {
        const dx = pointerTargetRef.current.x - player.x;
        const dy = pointerTargetRef.current.y - player.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 6) {
          player.vx = player.vx * 0.82 + (dx / dist) * Math.min(1.2, dist * 0.08);
          player.vy = player.vy * 0.82 + (dy / dist) * Math.min(1.2, dist * 0.08);
        } else {
          pointerTargetRef.current = null;
          player.vx *= 0.8;
          player.vy *= 0.8;
        }
      } else {
        player.vx *= 0.86;
        player.vy *= 0.86;
      }

      player.x = Math.max(player.r + 8, Math.min(w - player.r - 8, player.x + player.vx));
      player.y = Math.max(player.r + 8, Math.min(h - player.r - 8, player.y + player.vy));

      // Background grid
      ctx.fillStyle = "#0a0e17";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.07)";
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 32) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 32) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // Draw & collide Energy Orbs
      for (const orb of orbs) {
        orb.pulse += 0.07;
        const glowR = orb.r + Math.sin(orb.pulse) * 2.2;
        if (orb.x > w - 24) orb.x = 40 + Math.random() * (w - 80);
        const dist = Math.hypot(player.x - orb.x, player.y - orb.y);
        if (dist < player.r + orb.r + 4) {
          for (let i = 0; i < 12; i++) {
            const a = (Math.PI * 2 * i) / 12;
            particles.push({
              x: orb.x,
              y: orb.y,
              vx: Math.cos(a) * (1.5 + Math.random() * 2.2),
              vy: Math.sin(a) * (1.5 + Math.random() * 2.2),
              life: 1,
              color: "#34d399",
            });
          }
          orb.x = 32 + Math.random() * Math.max(80, w - 64);
          orb.y = 32 + Math.random() * Math.max(60, h - 64);
          setOrbsCollected((c) => {
            const next = c + 1;
            if (next === 3) {
              setCompleted((prev) => (prev[1] ? prev : { ...prev, 1: true }));
              setArenaBanner(
                t(
                  "关卡 1 达成：纯浏览器 60fps 试炼通过！",
                  "Stage 1 cleared: Pure-browser 60fps trial passed!",
                ),
              );
            }
            return next;
          });
          setCombo((c) => Math.min(8, c + 1));
          setScore((s) => s + 10);
        }
        ctx.beginPath();
        ctx.fillStyle = `hsla(${orb.hue}, 82%, 62%, 0.22)`;
        ctx.arc(orb.x, orb.y, glowR + 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.fillStyle = `hsl(${orb.hue}, 84%, 60%)`;
        ctx.arc(orb.x, orb.y, glowR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw & bounce Rogue Patrol Drones (Untrusted Probes)
      for (const hz of hazards) {
        hz.x += hz.vx;
        hz.y += hz.vy;
        if (hz.x < 18 || hz.x > w - 18) hz.vx *= -1;
        if (hz.y < 18 || hz.y > h - 18) hz.vy *= -1;
        hz.x = Math.max(18, Math.min(w - 18, hz.x));
        hz.y = Math.max(18, Math.min(h - 18, hz.y));
        const d = Math.hypot(player.x - hz.x, player.y - hz.y);
        if (d < player.r + hz.r + 3) {
          // Bounce rogue away via OS Sandbox Shield!
          const nx = (hz.x - player.x) / (d || 1);
          const ny = (hz.y - player.y) / (d || 1);
          hz.vx = nx * 2.4;
          hz.vy = ny * 2.4;
          hz.x += nx * 8;
          hz.y += ny * 8;
          setCombo(1);
          for (let i = 0; i < 10; i++) {
            const a = (Math.PI * 2 * i) / 10;
            particles.push({
              x: (player.x + hz.x) / 2,
              y: (player.y + hz.y) / 2,
              vx: Math.cos(a) * 2.5,
              vy: Math.sin(a) * 2.5,
              life: 0.9,
              color: "#f87171",
            });
          }
        }
        ctx.beginPath();
        ctx.fillStyle = "rgba(248, 113, 113, 0.2)";
        ctx.arc(hz.x, hz.y, hz.r + 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.fillStyle = "#f87171";
        ctx.arc(hz.x, hz.y, hz.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.font = "bold 10px monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("!", hz.x, hz.y + 0.5);
      }

      // Draw Particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.032;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Draw Web# Shield Drone (Player)
      const auraR = player.r + 8 + shieldLevelRef.current * 2.2;
      ctx.beginPath();
      ctx.strokeStyle =
        shieldLevelRef.current > 0
          ? "rgba(16, 185, 129, 0.55)"
          : "rgba(139, 124, 246, 0.45)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.arc(player.x, player.y, auraR, tick * 0.03, tick * 0.03 + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      const grad = ctx.createRadialGradient(
        player.x - 4,
        player.y - 4,
        2,
        player.x,
        player.y,
        player.r,
      );
      grad.addColorStop(0, "#6ee7b7");
      grad.addColorStop(1, "#059669");
      ctx.beginPath();
      ctx.fillStyle = grad;
      ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#06291e";
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("W#", player.x, player.y + 0.5);

      anim = requestAnimationFrame(frame);
    };

    anim = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(anim);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  // Trial 1: probe()
  async function runProbe(silent = false) {
    const t0 = performance.now();
    try {
      const res = await probe();
      const ms = Math.round(performance.now() - t0);
      setProbeData(res);
      setStageOutput(JSON.stringify(res, null, 2));
      addLog({
        op: "probe()",
        kind: res.available ? "ok" : "sim",
        code: res.available ? "AVAILABLE" : res.reason || "OFFLINE",
        ms,
        summary: res.available
          ? t(
              `零弹窗探测成功：${res.localAccess ?? "sandbox"} · ${res.capabilities?.length ?? 0} 项能力`,
              `Side-effect-free probe succeeded: ${res.localAccess ?? "sandbox"} · ${res.capabilities?.length ?? 0} capabilities`,
            )
          : t(
              "未检测到本地扩展/宿主，当前运行在纯浏览器降级模式",
              "Extension/host not detected — running cleanly in Pure Browser mode",
            ),
        detail: JSON.stringify(res),
      });
      if (!silent) {
        markStage(
          1,
          t("关卡 1：probe() 零副作用探测完成！", "Stage 1: probe() completed with zero popups!"),
        );
      }
    } catch (e) {
      addLog({
        op: "probe()",
        kind: "err",
        code: e instanceof WebSharpError ? e.code : "ERROR",
        summary: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // Trial 2A: Save/Load isolated root: "app"
  async function saveAppStorage() {
    const payload = JSON.stringify(
      {
        game: "Web# Permission Quest",
        score,
        orbsCollected,
        completed,
        savedAt: new Date().toISOString(),
      },
      null,
      2,
    );
    const t0 = performance.now();
    if (!rt) {
      localStorage.setItem(LOCAL_SAVE_KEY, payload);
      setStageOutput(
        t(
          "当前未连接 Web#，已自动降级保存到浏览器 localStorage。\n连接 Web# 后此按钮会静默写入 OS 隔离目录 { root: 'app', path: 'quest-save.json' }。\n\n",
          "Web# not connected — fell back to browser localStorage.\nWhen connected, this writes silently to isolated { root: 'app', path: 'quest-save.json' }.\n\n",
        ) + payload,
      );
      addLog({
        op: "fs.write(root:'app')",
        kind: "sim",
        code: "FALLBACK_LOCALSTORAGE",
        ms: Math.round(performance.now() - t0),
        summary: t("纯浏览器降级写入 localStorage", "Saved via browser localStorage fallback"),
      });
      markStage(
        2,
        t("关卡 2：降级存档演示完成（连接 Web# 可测真实隔离目录）", "Stage 2: Fallback save demonstrated (connect Web# for native app root)"),
      );
      return;
    }
    try {
      const w = await rt.fs.write(APP_SAVE_REF, { mode: "replace" });
      await new Blob([payload]).stream().pipeTo(w);
      const readBack = await new Response(await rt.fs.read(APP_SAVE_REF)).text();
      const ms = Math.round(performance.now() - t0);
      setStageOutput(readBack);
      addLog({
        op: "fs.write + fs.read",
        kind: "ok",
        code: "APP_ROOT_OK",
        ms,
        summary: t(
          "静默读写应用隔离目录 { root: 'app', path: 'quest-save.json' }（零弹窗）",
          "Silently wrote & verified isolated { root: 'app', path: 'quest-save.json' } (0 prompts)",
        ),
      });
      markStage(
        2,
        t("关卡 2：root:'app' 应用私有目录静默读写成功！", "Stage 2: Isolated root:'app' read/write succeeded!"),
      );
    } catch (e) {
      const code = e instanceof WebSharpError ? e.code : "ERROR";
      setStageOutput(`${code}: ${e instanceof Error ? e.message : String(e)}`);
      addLog({
        op: "fs.write(root:'app')",
        kind: "err",
        code,
        summary: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // Trial 2B: Explicit Picker selection:* + fs.child
  async function pickAndExportTrophy() {
    if (!rt) {
      notice(
        t(
          "请先连接 Web# 体验原生目录选框与最小范围授权",
          "Connect Web# first to test native OS folder picker & minimal-scope grants",
        ),
      );
      return;
    }
    const t0 = performance.now();
    try {
      const dir = await rt.fs.select({ kind: "directory", access: "create" });
      setPickedDir(dir.ref);
      const trophyRef = rt.fs.child(dir.ref, "websharp-quest-trophy.txt");
      const content = `Web# Permission Quest Trophy\nScore: ${score}\nOrbs: ${orbsCollected}\nPathRef root: ${dir.ref.root}\nTimestamp: ${new Date().toISOString()}\n`;
      const stream = await rt.fs.write(trophyRef, { mode: "create" });
      await new Blob([content]).stream().pipeTo(stream);
      const ms = Math.round(performance.now() - t0);
      setStageOutput(
        t(
          `已仅在选中目录内写入战绩证书：\n${trophyRef.path}\n（页面无法触及该目录之外的任何路径）`,
          `Wrote trophy strictly inside user-picked directory:\n${trophyRef.path}\n(Page has zero access outside this selection)`,
        ),
      );
      addLog({
        op: "fs.select + fs.child + fs.write",
        kind: "ok",
        code: "SELECTION_SCOPED",
        ms,
        summary: `selectionId=${dir.ref.root} -> websharp-quest-trophy.txt`,
      });
      markStage(
        2,
        t("关卡 2：最小选区授权与写入成功！", "Stage 2: Minimal-scope picker grant succeeded!"),
      );
    } catch (e) {
      const code = e instanceof WebSharpError ? e.code : "ERROR";
      setStageOutput(`${code}: ${e instanceof Error ? e.message : String(e)}`);
      addLog({
        op: "fs.select",
        kind: code === "CANCELLED" ? "blocked" : "err",
        code,
        summary: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // Trial 2C: Attempt directory traversal escape outside picked folder
  async function testSelectionEscape() {
    if (!rt) {
      addLog({
        op: "fs.read('../escape.txt')",
        kind: "blocked",
        code: "SIM_BLOCKED",
        summary: t(
          "离线演示：Web# PathRef 规范化器会在到达文件系统前拦截一切 '..' 越界路径。",
          "Offline demo: PathRef normalizer blocks all '..' traversal before touching disk.",
        ),
      });
      setStageOutput("BLOCKED (simulated): Path traversal '..' is rejected by Web# PathRef normalizer.");
      return;
    }
    const base: PathRef = pickedDir ?? { root: "app", path: "" };
    const t0 = performance.now();
    try {
      const malicious: PathRef = {
        root: base.root ?? "app",
        path: "../outside-secret.txt",
      };
      await rt.fs.read(malicious);
      setStageOutput("Unexpectedly succeeded");
    } catch (e) {
      const code = e instanceof WebSharpError ? e.code : "BLOCKED";
      const ms = Math.round(performance.now() - t0);
      setStageOutput(
        t(
          `越界路径访问已被安全拦截！\n错误码: ${code}\n详情: ${e instanceof Error ? e.message : String(e)}`,
          `Path traversal blocked safely!\nCode: ${code}\nDetail: ${e instanceof Error ? e.message : String(e)}`,
        ),
      );
      addLog({
        op: "fs.read('../outside-secret.txt')",
        kind: "blocked",
        code,
        ms,
        summary: t("目录穿越攻击被运行时拦截", "Directory traversal blocked by runtime"),
      });
      markStage(
        2,
        t("关卡 2：选区边界防御验证通过！", "Stage 2: Selection boundary defense verified!"),
      );
    }
  }

  // Trial 3: OS Kernel Sandbox defense test (root: "host")
  async function testKernelSandbox() {
    const isWin =
      platform === "windows" ||
      (!platform && /win/i.test(navigator.platform || navigator.userAgent));
    const hostTarget = isWin
      ? "C:\\Windows\\System32\\drivers\\etc\\hosts"
      : "/etc/hosts";
    const t0 = performance.now();

    if (!rt) {
      setStageOutput(
        t(
          `[离线演示] 模拟尝试读取宿主机绝对路径：${hostTarget}\n在 Web# 默认 OS 内核沙箱（AppContainer / Landlock / App Sandbox）模式下，此类请求会被直接拒绝并返回 SANDBOX_RESTRICTED。`,
          `[Offline Demo] Simulated host absolute path probe: ${hostTarget}\nUnder Web# default OS Kernel Sandbox (AppContainer / Landlock / App Sandbox), this is rejected immediately with SANDBOX_RESTRICTED.`,
        ),
      );
      addLog({
        op: `fs.read(root:'host', '${hostTarget}')`,
        kind: "blocked",
        code: "SANDBOX_RESTRICTED (SIM)",
        summary: t(
          "默认沙箱拦截宿主机绝对路径访问（离线演示）",
          "Default OS sandbox blocks host absolute paths (offline demo)",
        ),
      });
      markStage(
        3,
        t("关卡 3：已了解 OS 内核沙箱默认拦截机制！", "Stage 3: OS kernel sandbox protection reviewed!"),
      );
      return;
    }

    try {
      const stream = await rt.fs.read({ root: "host", path: hostTarget });
      const text = await new Response(stream).text();
      const ms = Math.round(performance.now() - t0);
      setStageOutput(
        t(
          `当前站点已处于「全局访问（global）」模式，因此读到了前 120 字节：\n${text.slice(0, 120)}`,
          `Because Global access is active for this site, read first 120 bytes:\n${text.slice(0, 120)}`,
        ),
      );
      addLog({
        op: `fs.read(root:'host')`,
        kind: "ok",
        code: "GLOBAL_ALLOWED",
        ms,
        summary: t("当前处于全局访问模式", "Global access active"),
      });
      markStage(
        3,
        t("关卡 3：已验证三档本地访问安全边界！", "Stage 3: 3-tier local access boundary verified!"),
      );
    } catch (e) {
      const code = e instanceof WebSharpError ? e.code : "DENIED";
      const ms = Math.round(performance.now() - t0);
      const isSandbox = code === "SANDBOX_RESTRICTED" || code === "DENIED";
      setStageOutput(
        t(
          `OS 内核沙箱护盾生效！\n目标路径: ${hostTarget}\n拦截码: ${code}\n说明: ${e instanceof Error ? e.message : String(e)}\n\n默认沙箱会硬拦截任意宿主机路径；只有用户批准「全局访问 ⚠️」敏感权限或在扩展中手动切换后才可访问。`,
          `OS Kernel Sandbox Shield held!\nTarget: ${hostTarget}\nCode: ${code}\nDetail: ${e instanceof Error ? e.message : String(e)}\n\nThe default sandbox hard-blocks host paths unless the user explicitly approves Global access ⚠️.`,
        ),
      );
      addLog({
        op: `fs.read(root:'host')`,
        kind: isSandbox ? "blocked" : "err",
        code,
        ms,
        summary: t(
          `宿主机绝对路径被成功拦截 (${code})`,
          `Host absolute path safely blocked (${code})`,
        ),
      });
      if (isSandbox) {
        markStage(
          3,
          t("关卡 3：OS 内核沙箱成功拦下越界探测！", "Stage 3: OS Kernel Sandbox blocked host escape!"),
          80,
        );
      }
    }
  }

  // Trial 4A: Spawn controlled local heartbeat process (proc.start)
  async function startHeartbeatWorker() {
    if (!rt) {
      setWorkerLines([
        "[SIM] tick 1/5 · Web# proc.start(io:'pipes', lifetime:'session')",
        "[SIM] Connect Web# to trigger real OS process consent & inspect in Extension -> Processes!",
      ]);
      addLog({
        op: "proc.start",
        kind: "sim",
        code: "OFFLINE_SIM",
        summary: t("离线模拟本地心跳进程", "Simulated local heartbeat worker offline"),
      });
      markStage(
        4,
        t("关卡 4：已查看进程/网络/制品授权演示！", "Stage 4: Process/network/artifact demo explored!"),
      );
      return;
    }
    if (workerRunning) return;
    const isWin =
      platform === "windows" ||
      (!platform && /win/i.test(navigator.platform || navigator.userAgent));
    const ctrl = new AbortController();
    workerAbortRef.current = ctrl;
    setWorkerLines([]);
    setWorkerRunning(true);
    const t0 = performance.now();
    try {
      const proc = await rt.proc.start({
        shell: isWin ? "powershell" : "sh",
        command: isWin
          ? "1..8 | ForEach-Object { Write-Output \"heartbeat $_/8\"; Start-Sleep -Seconds 1 }"
          : 'i=1; while [ $i -le 8 ]; do echo "heartbeat $i/8"; sleep 1; i=$((i+1)); done',
        io: "pipes",
        lifetime: "session",
        singletonKey: "websharp-quest-heartbeat-v1",
      });
      workerRef.current = proc;
      addLog({
        op: "proc.start",
        kind: "ok",
        code: "SPAWNED",
        ms: Math.round(performance.now() - t0),
        summary: `jobId=${proc.id} (singletonKey=websharp-quest-heartbeat-v1)`,
      });
      markStage(
        4,
        t(
          "关卡 4：本机进程已通过授权并启动！快去扩展「进程」页查看或强杀它！",
          "Stage 4: Local process authorized! Inspect or stop it in Extension -> Processes!",
        ),
        80,
      );
      const dec = new TextDecoder();
      let buf = "";
      for await (const ev of proc.output({ follow: true, signal: ctrl.signal })) {
        buf += dec.decode(ev.bytes, { stream: true });
        const parts = buf.split(/\r?\n/);
        buf = parts.pop() || "";
        for (const line of parts) {
          if (line.trim()) setWorkerLines((prev) => [...prev.slice(-10), line]);
        }
      }
      const info = await proc.wait();
      addLog({
        op: "proc.wait",
        kind: info.exitCode === 0 ? "ok" : "blocked",
        code: `EXIT_${info.exitCode ?? "?"}`,
        summary: `state=${info.state} reason=${info.reason || "completed"}`,
      });
    } catch (e) {
      const code = e instanceof WebSharpError ? e.code : "ERROR";
      addLog({
        op: "proc.start",
        kind: code === "DENIED" || code === "CANCELLED" ? "blocked" : "err",
        code,
        summary: e instanceof Error ? e.message : String(e),
      });
      setStageOutput(`${code}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setWorkerRunning(false);
      workerRef.current = null;
    }
  }

  async function stopHeartbeatWorker() {
    workerAbortRef.current?.abort();
    if (workerRef.current) {
      await workerRef.current.stop({ force: true }).catch(() => {});
    }
    setWorkerRunning(false);
  }

  // Trial 4B: Scoped network.fetch + forbidden Cookie header test
  async function testScopedNetwork(tryForbiddenCookie: boolean) {
    if (!rt) {
      setStageOutput(
        tryForbiddenCookie
          ? "Offline demo: Web# network.fetch always rejects forbidden headers (Cookie / Host / Origin / Sec-*)."
          : `Offline demo: Connect Web# to test domain + method scoped network.fetch("${netUrl}").`,
      );
      addLog({
        op: tryForbiddenCookie ? "network.fetch(Cookie)" : "network.fetch",
        kind: tryForbiddenCookie ? "blocked" : "sim",
        code: tryForbiddenCookie ? "HEADER_BLOCKED_SIM" : "OFFLINE_SIM",
        summary: tryForbiddenCookie
          ? t("离线演示：禁止传递 Cookie 头", "Offline demo: Cookie header rejected")
          : netUrl,
      });
      return;
    }
    const t0 = performance.now();
    try {
      const res = await rt.network.fetch(netUrl, {
        method: "GET",
        headers: tryForbiddenCookie
          ? { Cookie: "session=steal-me" }
          : { Accept: "text/plain, application/json, text/html" },
      });
      const text = await res.text();
      const ms = Math.round(performance.now() - t0);
      setStageOutput(`HTTP ${res.status}\n\n${text.slice(0, 320)}`);
      addLog({
        op: "network.fetch",
        kind: "ok",
        code: `HTTP_${res.status}`,
        ms,
        summary: `GET ${netUrl} (${text.length} bytes)`,
      });
      markStage(
        4,
        t("关卡 4：受控网络授权请求完成！", "Stage 4: Scoped network.fetch succeeded!"),
      );
    } catch (e) {
      const code = e instanceof WebSharpError ? e.code : "ERROR";
      const ms = Math.round(performance.now() - t0);
      setStageOutput(`${code}: ${e instanceof Error ? e.message : String(e)}`);
      addLog({
        op: tryForbiddenCookie ? "network.fetch(Cookie)" : "network.fetch",
        kind: "blocked",
        code,
        ms,
        summary: e instanceof Error ? e.message : String(e),
      });
      if (tryForbiddenCookie) {
        markStage(
          4,
          t("关卡 4：危险 Cookie 头已被 Web# 拦截！", "Stage 4: Forbidden Cookie header blocked!"),
        );
      }
    }
  }

  // Trial 4C: List cached content-addressed artifacts
  async function inspectArtifacts() {
    if (!rt) {
      setStageOutput(
        t(
          "离线说明：rt.artifact.ensure({ url, sha256 }) 会强制做 SHA-256 哈希防篡改校验，跨站只读去重并产出 PathRef('artifact:<sha256>')。",
          "Offline note: rt.artifact.ensure({ url, sha256 }) enforces SHA-256 integrity, deduplicates read-only packages across apps, and returns PathRef('artifact:<sha256>').",
        ),
      );
      addLog({
        op: "artifact.list",
        kind: "sim",
        code: "OFFLINE_SIM",
        summary: "CAS SHA-256 read-only store",
      });
      return;
    }
    const t0 = performance.now();
    try {
      const list = await rt.artifact.list();
      const ms = Math.round(performance.now() - t0);
      setStageOutput(
        list.length
          ? JSON.stringify(list, null, 2)
          : t("当前尚未缓存任何 artifact 制品包。", "No cached artifacts yet."),
      );
      addLog({
        op: "artifact.list",
        kind: "ok",
        code: `COUNT_${list.length}`,
        ms,
        summary: t(`共发现 ${list.length} 个只读制品包`, `Found ${list.length} read-only artifacts`),
      });
      markStage(
        4,
        t("关卡 4：内容寻址制品存储检查通过！", "Stage 4: Content-addressed artifact store verified!"),
      );
    } catch (e) {
      const code = e instanceof WebSharpError ? e.code : "ERROR";
      addLog({
        op: "artifact.list",
        kind: "err",
        code,
        summary: e instanceof Error ? e.message : String(e),
      });
    }
  }

  // Trial 5: Disconnect / Revocation graceful fallback test
  async function testGracefulDisconnect() {
    if (rt) {
      await rt.disconnect();
      addLog({
        op: "session.disconnect()",
        kind: "blocked",
        code: "DISCONNECTED",
        summary: t(
          "主动断开会话成功，游戏进度与纯浏览器模式丝滑保留！",
          "Disconnected cleanly — arcade progress preserved in Pure Browser mode!",
        ),
      });
    } else {
      addLog({
        op: "fallback.verify",
        kind: "sim",
        code: "GRACEFUL_FALLBACK",
        summary: t(
          "当前处于纯浏览器降级模式：无崩溃、进度保留、随时可重新连接 Web#。",
          "Running in Pure Browser fallback: zero crashes, score intact, reconnectable anytime.",
        ),
      });
    }
    setStageOutput(
      t(
        `降级验证通过！当前积分 ${score} 与收集球数 ${orbsCollected} 完整保留。\n提示：连接状态下若你在扩展右上角直接点「阻止此站」或撤销某项权限，页面会通过 session.on("revoked") 毫秒级感知。`,
        `Graceful degradation verified! Score (${score}) and orbs (${orbsCollected}) stayed intact.\nTip: When connected, revoking/blocking this site from the extension triggers session.on("revoked") in milliseconds.`,
      ),
    );
    markStage(
      5,
      t("关卡 5：断线与实时撤权优雅降级验证通过！", "Stage 5: Revocation & graceful fallback verified!"),
      100,
    );
  }

  const stages: {
    id: StageId;
    title: string;
    sub: string;
    tags: string[];
  }[] = [
    {
      id: 1,
      title: t("1. 零弹窗探测与纯 Web 降级", "1. Zero-Prompt Probe & Web Fallback"),
      sub: t(
        "无插件直接玩 60fps 小游戏，用 probe() 毫秒级感知扩展与沙箱状态",
        "Play 60fps arcade offline, detect runtime with side-effect-free probe()",
      ),
      tags: ["probe()", "autoConnect"],
    },
    {
      id: 2,
      title: t("2. 私有目录 vs 最小选区授权", "2. App Root vs Minimal Picker Scope"),
      sub: t(
        "对比 root:'app' 工作目录授权、fs.select 目录选择即授权与目录穿越拦截",
        "Compare root:'app' workspace storage, implicit fs.select, and '..' traversal blocking",
      ),
      tags: ["root:app", "fs.select", "fs.child"],
    },
    {
      id: 3,
      title: t("3. OS 内核沙箱攻防验证", "3. OS Kernel Sandbox Defense"),
      sub: t(
        "尝试探测宿主机绝对路径，亲眼见证 AppContainer / Landlock 拦截",
        "Probe a host absolute path and watch AppContainer / Landlock reject it",
      ),
      tags: ["localAccess", "root:host"],
    },
    {
      id: 4,
      title: t("4. 进程、受控网络与哈希制品", "4. Process, Scoped Net & Artifacts"),
      sub: t(
        "触发真实进程授权弹窗、尝试在扩展强杀任务、拦截危险 Cookie 头",
        "Trigger process consent, inspect/kill in extension, test Cookie blocking",
      ),
      tags: ["proc.start", "network.fetch", "artifact"],
    },
    {
      id: 5,
      title: t("5. 实时撤权与无损降级", "5. Live Revocation & Fallback"),
      sub: t(
        "监听 session.on('revoked')，在扩展撤权后零崩溃平滑退回纯浏览器模式",
        "Subscribe to session.on('revoked') and degrade smoothly with zero data loss",
      ),
      tags: ["session.on", "revoked"],
    },
  ];

  const activeStageMeta = stages.find((s) => s.id === stage)!;

  return (
    <div className="qShell">
      <Header title={t("Web# 权限试炼场", "Web# Permission Quest")}>
        <span
          className={
            "qTopChip" +
            (rt
              ? localAccess === "global"
                ? " warn"
                : localAccess === "none"
                  ? " warn"
                  : " live"
              : "")
          }
        >
          {rt
            ? localAccess === "global"
              ? t("全局访问 ⚠️", "Global Access ⚠️")
              : localAccess === "none"
                ? t("禁止访问", "No Access")
                : t("OS 沙箱保护中", "OS Sandbox Active")
            : t("纯浏览器模式", "Pure Browser Mode")}
        </span>
        <Icon
          label={
            theme === "dark"
              ? t("切换浅色主题", "Switch to Light Theme")
              : t("切换深色主题", "Switch to Dark Theme")
          }
          onClick={() => setTheme((v) => (v === "dark" ? "light" : "dark"))}
        >
          {theme === "dark" ? <Sun /> : <Moon />}
        </Icon>
      </Header>

      <div className="qBody">
        {/* Left: 5-Stage Progress Navigator */}
        <aside className="qStages" aria-label={t("试炼关卡", "Quest Stages")}>
          <div className="qProgressCard">
            <div className="qProgressRow">
              <strong>{t("权限试炼进度", "Trial Progress")}</strong>
              <span>
                {completedCount} / 5
              </span>
            </div>
            <div className="qProgressTrack">
              <div
                className="qProgressFill"
                style={{ width: `${(completedCount / 5) * 100}%` }}
              />
            </div>
            <div className="qScoreStrip">
              <div className="qStatMini">
                <span>{t("积分", "Score")}</span>
                <strong data-testid="quest-score">{score}</strong>
              </div>
              <div className="qStatMini">
                <span>{t("能量球", "Orbs")}</span>
                <strong>{orbsCollected}</strong>
              </div>
              <div className="qStatMini">
                <span>{t("护盾阶", "Shield")}</span>
                <strong>Lv.{completedCount}</strong>
              </div>
            </div>
          </div>

          <div className="qStageList">
            {stages.map((s) => (
              <button
                key={s.id}
                type="button"
                className={
                  "qStageBtn" +
                  (stage === s.id ? " active" : "") +
                  (completed[s.id] ? " done" : "")
                }
                onClick={() => {
                  setStage(s.id);
                  setStageOutput("");
                }}
              >
                <div className="qStageHead">
                  <span className="line" style={{ gap: 7 }}>
                    <span className="qStageNum">
                      {completed[s.id] ? <Check size={12} /> : s.id}
                    </span>
                    <span>{s.title}</span>
                  </span>
                </div>
                <div className="qStageSub">{s.sub}</div>
                <div className="qStageTags">
                  {s.tags.map((tg) => (
                    <span key={tg} className="qTag">
                      {tg}
                    </span>
                  ))}
                </div>
              </button>
            ))}
          </div>
        </aside>

        {/* Center: Live 60fps Canvas Arena + Stage Interactive Console */}
        <main className="qMain">
          <section className="qArenaCard">
            <div className="qArenaTop">
              <span className="line" style={{ gap: 8 }}>
                <Zap size={14} color="#10b981" />
                <span>
                  {t(
                    "方向键 / WASD 或点击画布移动 W# 护盾无人机，收集能量球并弹开红色越界探测！",
                    "Use WASD / Arrows or click canvas to pilot the W# Shield Drone — collect orbs & deflect rogue probes!",
                  )}
                </span>
              </span>
              <span>
                {t(`连击 ×${combo}`, `Combo ×${combo}`)}
              </span>
            </div>
            <div className="qCanvasWrap">
              <canvas
                ref={canvasRef}
                className="qCanvas"
                onPointerDown={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  pointerTargetRef.current = {
                    x: e.clientX - rect.left,
                    y: e.clientY - rect.top,
                  };
                }}
                onPointerMove={(e) => {
                  if (e.buttons === 1) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    pointerTargetRef.current = {
                      x: e.clientX - rect.left,
                      y: e.clientY - rect.top,
                    };
                  }
                }}
              />
              {arenaBanner && <div className="qArenaBanner">{arenaBanner}</div>}
            </div>
          </section>

          <section className="qTrialCard" data-testid={`quest-stage-${stage}`}>
            <div className="qTrialTitleRow">
              <div>
                <h2>{activeStageMeta.title}</h2>
                <p className="qTrialDesc">{activeStageMeta.sub}</p>
              </div>
              <span
                className={"qStatusPill" + (completed[stage] ? " done" : "")}
              >
                {completed[stage] ? (
                  <>
                    <Check size={13} /> {t("已通关", "Cleared")}
                  </>
                ) : (
                  t("待验证", "In Progress")
                )}
              </span>
            </div>

            {stage === 1 && (
              <>
                <div className="qInfoStrip">
                  <div className="qInfoTile">
                    <span>{t("扩展安装", "Extension")}</span>
                    <strong>
                      {probeData
                        ? probeData.extensionInstalled
                          ? "Yes"
                          : "No"
                        : "—"}
                    </strong>
                  </div>
                  <div className="qInfoTile">
                    <span>{t("本机宿主", "Local Host")}</span>
                    <strong>
                      {probeData
                        ? probeData.hostConnected
                          ? "Online"
                          : "Offline"
                        : "—"}
                    </strong>
                  </div>
                  <div className="qInfoTile">
                    <span>{t("授权模式", "Access Mode")}</span>
                    <strong>{mode || probeData?.mode || "browser"}</strong>
                  </div>
                  <div className="qInfoTile">
                    <span>{t("本地访问", "Local access")}</span>
                    <strong>
                      {localAccess || probeData?.localAccess || "sandbox"}
                    </strong>
                  </div>
                </div>
                <div className="qBtnRow">
                  <button
                    type="button"
                    className="qBtn primary"
                    onClick={() => void runProbe(false)}
                  >
                    <Radar /> {t("运行 probe() 探测", "Run probe() Now")}
                  </button>
                  <button type="button" className="qBtn" onClick={settings}>
                    <ShieldCheck /> {t("连接 / 查看 Web# 状态", "Connect / Status")}
                  </button>
                  <button
                    type="button"
                    className="qBtn"
                    onClick={() => setStage(2)}
                  >
                    {t("下一关 →", "Next Stage →")}
                  </button>
                </div>
              </>
            )}

            {stage === 2 && (
              <div className="qActionGrid">
                <div className="qActionBox">
                  <h3>
                    <Save size={14} /> {t("A. 应用私有目录 root:'app'", "A. Isolated root:'app'")}
                  </h3>
                  <p>
                    {t(
                      "读写当前应用专属目录，无需弹出系统文件选框，且与其他网站物理隔离。",
                      "Reads/writes this app's isolated data folder silently with zero file picker prompts.",
                    )}
                  </p>
                  <button
                    type="button"
                    className="qBtn primary"
                    onClick={() => void saveAppStorage()}
                  >
                    <Save /> {t("保存并校验存档", "Save & Verify Progress")}
                  </button>
                </div>

                <div className="qActionBox">
                  <h3>
                    <FolderOpen size={14} /> {t("B. 最小选区 fs.select", "B. Minimal-Scope Picker")}
                  </h3>
                  <p>
                    {t(
                      "在点击手势内弹出系统目录选择器，仅对选定目录授予写入权限，并用 fs.child() 拼接安全子路径。",
                      "Opens OS picker on click, grants scope strictly to that folder, and writes via fs.child().",
                    )}
                  </p>
                  <button
                    type="button"
                    className="qBtn"
                    onClick={() => void pickAndExportTrophy()}
                  >
                    <FolderOpen /> {t("选目录并导出战绩", "Pick Folder & Export Trophy")}
                  </button>
                </div>

                <div className="qActionBox">
                  <h3>
                    <ShieldAlert size={14} /> {t("C. 目录穿越越界测试", "C. Traversal Escape Test")}
                  </h3>
                  <p>
                    {t(
                      "故意使用 '../outside-secret.txt' 尝试跳出授权目录，观察运行时如何立刻拦下。",
                      "Intentionally tries '../outside-secret.txt' to verify path-traversal rejection.",
                    )}
                  </p>
                  <button
                    type="button"
                    className="qBtn warn"
                    onClick={() => void testSelectionEscape()}
                  >
                    <Lock /> {t("尝试越界读取", "Attempt Escape Read")}
                  </button>
                </div>
              </div>
            )}

            {stage === 3 && (
              <div className="qActionGrid">
                <div className="qActionBox">
                  <h3>
                    <ShieldAlert size={14} />{" "}
                    {t("探测宿主机绝对路径（root:'host'）", "Probe Host Absolute Path (root:'host')")}
                  </h3>
                  <p>
                    {t(
                      "在默认 OS 沙箱（AppContainer / Landlock）下，任何试图直接读取宿主机系统文件的请求都会被直接拒绝（SANDBOX_RESTRICTED），网页绝无权自行关闭沙箱。",
                      "Under default OS Kernel Sandbox (AppContainer / Landlock), host path reads fail immediately with SANDBOX_RESTRICTED. Pages can never disable the sandbox.",
                    )}
                  </p>
                  <div className="qBtnRow">
                    <button
                      type="button"
                      className="qBtn primary"
                      onClick={() => void testKernelSandbox()}
                    >
                      <Lock /> {t("触发宿主机路径攻防测试", "Run Sandbox Defense Test")}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {stage === 4 && (
              <div className="qActionGrid">
                <div className="qActionBox">
                  <h3>
                    <Terminal size={14} /> {t("A. 受管进程 proc.start", "A. Managed Process (proc.start)")}
                  </h3>
                  <p>
                    {t(
                      "启动 8 秒安全心跳任务，触发进程分类授权弹窗；运行期间可在右上角扩展「进程」页实时查看并强杀。",
                      "Starts a safe 8s heartbeat triggering process consent; watch or kill it live in Extension -> Processes.",
                    )}
                  </p>
                  <div className="qBtnRow">
                    <button
                      type="button"
                      className="qBtn primary"
                      disabled={workerRunning}
                      onClick={() => void startHeartbeatWorker()}
                    >
                      <Play /> {t("启动心跳进程", "Start Worker")}
                    </button>
                    {workerRunning && (
                      <button
                        type="button"
                        className="qBtn danger"
                        onClick={() => void stopHeartbeatWorker()}
                      >
                        <Square /> {t("停止", "Stop")}
                      </button>
                    )}
                  </div>
                  {workerLines.length > 0 && (
                    <div className="qOutputBox">{workerLines.join("\n")}</div>
                  )}
                </div>

                <div className="qActionBox">
                  <h3>
                    <Globe size={14} /> {t("B. 受控网络 network.fetch", "B. Scoped network.fetch")}
                  </h3>
                  <p>
                    {t(
                      "按目标 Origin 与 HTTP 方法授权，且严禁透传浏览器 Cookie 等敏感头。",
                      "Authorized per origin + HTTP method, strictly blocking forbidden Cookie/Host headers.",
                    )}
                  </p>
                  <input
                    className="qInput"
                    value={netUrl}
                    onChange={(e) => setNetUrl(e.target.value)}
                    aria-label={t("测试目标地址", "Target URL")}
                  />
                  <div className="qBtnRow">
                    <button
                      type="button"
                      className="qBtn"
                      onClick={() => void testScopedNetwork(false)}
                    >
                      <Globe /> GET
                    </button>
                    <button
                      type="button"
                      className="qBtn warn"
                      onClick={() => void testScopedNetwork(true)}
                    >
                      <ShieldAlert /> {t("测试 Cookie 拦截", "Test Cookie Block")}
                    </button>
                  </div>
                </div>

                <div className="qActionBox">
                  <h3>
                    <Package size={14} /> {t("C. 制品只读缓存 artifact", "C. Content-Addressed Artifacts")}
                  </h3>
                  <p>
                    {t(
                      "列出本机按 SHA-256 校验去重的只读制品包（artifact:<sha256>）。",
                      "Inspect SHA-256 verified read-only packages deduplicated on this machine.",
                    )}
                  </p>
                  <button
                    type="button"
                    className="qBtn"
                    onClick={() => void inspectArtifacts()}
                  >
                    <Package /> {t("查看已缓存制品", "List Artifacts")}
                  </button>
                </div>
              </div>
            )}

            {stage === 5 && (
              <div className="qActionGrid">
                <div className="qActionBox">
                  <h3>
                    <Unplug size={14} />{" "}
                    {t("实时撤权监听与无损降级", "Live Revocation Listener & Zero-Loss Fallback")}
                  </h3>
                  <p>
                    {t(
                      `当前已订阅 session.on("revoked") 与 session.on("close")（已捕获撤权 ${revokedCount} 次）。你可以直接点右上角扩展撤销/阻止此站，或点下方按钮测试主动断开后的纯浏览器降级体验。`,
                      `Subscribed to session.on("revoked") & session.on("close") (${revokedCount} revocations captured). Revoke/block this site in the extension popup or click below to verify smooth browser fallback.`,
                    )}
                  </p>
                  <div className="qBtnRow">
                    <button
                      type="button"
                      className="qBtn primary"
                      onClick={() => void testGracefulDisconnect()}
                    >
                      <Unplug />{" "}
                      {rt
                        ? t("断开并验证无损降级", "Disconnect & Verify Fallback")
                        : t("验证纯浏览器降级状态", "Verify Pure Browser Fallback")}
                    </button>
                    <button
                      type="button"
                      className="qBtn"
                      onClick={() => {
                        setCompleted({
                          1: false,
                          2: false,
                          3: false,
                          4: false,
                          5: false,
                        });
                        setScore(0);
                        setOrbsCollected(0);
                        setStage(1);
                        setStageOutput("");
                      }}
                    >
                      <RotateCcw /> {t("重置全部关卡", "Reset All Trials")}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {stageOutput && (
              <div className="qOutputBox" data-testid="quest-output">
                {stageOutput}
              </div>
            )}
          </section>
        </main>

        {/* Right: Live Protocol & Permission Telemetry */}
        <aside
          className="qTelemetry"
          aria-label={t("协议与权限遥测", "Protocol & Permission Telemetry")}
        >
          <div className="qTelHead">
            <span className="line" style={{ gap: 6 }}>
              <Activity size={14} color="#10b981" />
              <span>{t("实时权限遥测", "Live Permission Telemetry")}</span>
            </span>
            <button
              type="button"
              className="qBtn"
              style={{ height: 24, padding: "0 7px", fontSize: 11 }}
              onClick={() => setLogs([])}
              title={t("清空日志", "Clear log")}
            >
              <Trash2 size={12} />
            </button>
          </div>
          <div className="qTelTabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={telTab === "log"}
              className={"qTelTab" + (telTab === "log" ? " active" : "")}
              onClick={() => setTelTab("log")}
            >
              {t("调用轨迹", "Event Log")} ({logs.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={telTab === "caps"}
              className={"qTelTab" + (telTab === "caps" ? " active" : "")}
              onClick={() => setTelTab("caps")}
            >
              {t("能力清单", "Capabilities")} ({capabilities.length})
            </button>
          </div>

          <div className="qTelBody">
            {telTab === "log" ? (
              logs.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--q-muted)", padding: 12 }}>
                  {t(
                    "点击左侧任一关卡的测试按钮，这里会实时记录每次 SDK 原语调用、耗时与权限拦截结果。",
                    "Click any trial action to watch real-time SDK primitive calls, latency, and security blocks here.",
                  )}
                </div>
              ) : (
                logs.map((item) => (
                  <div key={item.id} className="qLogCard">
                    <div className="qLogTop">
                      <span className="qLogOp">{item.op}</span>
                      <span className={`qLogBadge ${item.kind}`}>
                        {item.code}
                      </span>
                    </div>
                    <div className="qLogDetail">{item.summary}</div>
                    <div
                      style={{
                        fontSize: 10.5,
                        color: "var(--q-muted)",
                        display: "flex",
                        justifyContent: "space-between",
                      }}
                    >
                      <span>{item.time}</span>
                      {item.ms !== undefined && <span>{item.ms} ms</span>}
                    </div>
                  </div>
                ))
              )
            ) : capabilities.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--q-muted)", padding: 12 }}>
                {t(
                  "连接 Web# 本机运行时后，这里会展示运行时动态声明的全部 Protocol v3 能力位（session.has）。",
                  "Connect Web# runtime to inspect all dynamically advertised Protocol v3 capability flags (session.has).",
                )}
              </div>
            ) : (
              <div className="qCapGrid">
                {capabilities.map((cap) => (
                  <span key={cap} className="qCapPill">
                    {cap}
                  </span>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

mount("quest", PermissionQuest);
