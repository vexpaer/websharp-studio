import { mix } from "./encode";
import { tool, pick, deliver } from "./actions";
import { L } from "./i18n";
import {
  fingerprint,
  type Film,
  type Caption,
  type Asset,
  type Layer,
} from "./film";
import { useRef } from "react";
const clamp = (n: number, min = 0, max = 1) => Math.max(min, Math.min(n, max));
function timestamp(n: number, vtt: boolean) {
  const ms = Math.round(n * 1000);
  return (
    [
      Math.floor(ms / 36e5),
      Math.floor(ms / 6e4) % 60,
      Math.floor(ms / 1000) % 60,
    ]
      .map((v) => String(v).padStart(2, "0"))
      .join(":") +
    (vtt ? "." : ",") +
    String(ms % 1000).padStart(3, "0")
  );
}
export function parseCues(input: string, track: string) {
  const out: Caption[] = [];
  const sec = (x: string) =>
    x
      .replace(",", ".")
      .split(":")
      .reduce((s, v) => s * 60 + Number(v), 0);
  for (const part of input
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n[ \t]*\n/)) {
    if (/^WEBVTT|^NOTE\b|^STYLE\b|^REGION\b/.test(part)) continue;
    const rows = part.split("\n"),
      i = rows.findIndex((v) => v.includes("-->"));
    const hit = rows[i]?.match(/^([\d:.,]+)\s+-->\s+([\d:.,]+)(.*)$/);
    if (!hit || !(sec(hit[2]) > sec(hit[1])))
      throw Error("Invalid cue: " + part.slice(0, 80));
    out.push({
      id: crypto.randomUUID(),
      track,
      number: rows.slice(0, i).join("\n"),
      settings: hit[3],
      text: rows.slice(i + 1).join("\n"),
      start: sec(hit[1]),
      end: sec(hit[2]),
      size: 38,
      color: "#ffffff",
      y: track === "A" ? 80 : 90,
    });
  }
  if (!out.length) throw Error("Empty subtitles");
  return out;
}
export function cues(rows: Caption[], vtt: boolean) {
  return (
    (vtt ? "WEBVTT\n\n" : "") +
    rows
      .map((s, i) =>
        [
          s.number || (!vtt ? String(i + 1) : ""),
          timestamp(s.start, vtt) +
            " --> " +
            timestamp(s.end, vtt) +
            (s.settings ?? ""),
          s.text,
        ]
          .filter(Boolean)
          .join("\n"),
      )
      .join("\n\n") +
    "\n"
  );
}
async function proxy(file: Blob, signal: AbortSignal) {
  const v = document.createElement("video"),
    src = URL.createObjectURL(file);
  try {
    v.muted = true;
    v.src = src;
    await new Promise<void>((ok, no) => {
      v.onloadeddata = () => ok();
      v.onerror = () => no(Error("Video decode failed"));
    });
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = Math.round((240 * v.videoHeight) / v.videoWidth) * 2;
    const ctx = c.getContext("2d")!,
      stream = c.captureStream(24),
      chunks: Blob[] = [];
    const media = (
      v as HTMLVideoElement & { captureStream?: () => MediaStream }
    ).captureStream?.();
    for (const track of media?.getAudioTracks() ?? []) stream.addTrack(track);
    const recorder = new MediaRecorder(stream, { videoBitsPerSecond: 680000 });
    const output = new Promise<Blob>((ok, no) => {
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = () => ok(new Blob(chunks, { type: recorder.mimeType }));
      recorder.onerror = () => no(Error("Recording failed"));
    });
    recorder.start();
    const timer = setInterval(
      () => ctx.drawImage(v, 0, 0, c.width, c.height),
      40,
    );
    try {
      await v.play();
      await new Promise<void>((ok, no) => {
        signal.throwIfAborted();
        signal.addEventListener("abort", () => no(Error("Cancelled")), {
          once: true,
        });
        v.onended = () => ok();
        v.onerror = () => no(Error("Playback failed"));
      });
    } finally {
      clearInterval(timer);
      recorder.stop();
      stream.getTracks().forEach((t) => t.stop());
    }
    return await output;
  } finally {
    v.pause();
    URL.revokeObjectURL(src);
  }
}
export function useVideoTools(
  f: Film,
  change: (x: Film) => void,
  duration: number,
  t: number,
  instance: string,
) {
  const handles = useRef(
    new Map<string, { h: FileSystemFileHandle; mtime: number }>(),
  );
  const layers = f.layers ?? [],
    names = f.assets.map((a) => a.name),
    layerNames = layers.map((x) => x.name);
  const track: ["Track", string, string[]] = ["Track", "A", ["A", "B"]];
  const index = (name: string) => {
    const i = layers.findIndex((x) => x.name === name);
    if (i < 0) throw Error("Select layer");
    return i;
  };
  const source = (name: string) => {
    const a = f.assets.find((x) => x.name === name);
    if (!a) throw Error("Missing media");
    return a;
  };
  return {
    videoLayer: tool(
      L("叠加轨道", "Add track"),
      L(
        "为素材创建可独立定位的画中画轨道。XY 为中心点比例。",
        "Add a picture-in-picture track with normalized center coordinates.",
      ),
      {
        asset: ["素材", names[0] || "", names],
        name: ["轨道名", "V" + (layers.length + 2)],
        start: ["开始", 0],
        end: ["结束", duration],
        x: ["X", 0.75],
        y: ["Y", 0.25],
        scale: ["缩放", 0.35],
        volume: ["音量", 0],
      },
      (a) => {
        const asset = source(a.asset);
        if (
          asset.type === "audio" ||
          a.end <= a.start ||
          a.end > duration ||
          a.start < 0 ||
          a.volume < 0 ||
          a.volume > 2 ||
          a.scale <= 0 ||
          layerNames.includes(a.name)
        )
          throw Error("Invalid track");
        const layer: Layer = {
          ...a,
          id: crypto.randomUUID(),
          asset: asset.id,
          opacity: 1,
          keys: [],
          locked: false,
          muted: false,
        };
        change({ ...f, layers: [...layers, layer] });
        return layer;
      },
    ),
    trackControl: tool(
      L("轨道控制", "Track controls"),
      L(
        "按名称控制层级、锁定、静音或删除。",
        "Lock, mute, raise or remove a track.",
      ),
      {
        name: ["轨道", layerNames[0] || "", layerNames],
        op: [
          "操作",
          "lock",
          ["lock", "unlock", "mute", "unmute", "raise", "delete"],
        ],
      },
      (a) => {
        const i = index(a.name),
          list = layers.slice(),
          l = { ...list[i] };
        list[i] = l;
        if (l.locked && a.op !== "unlock") throw Error("Locked");
        if (a.op === "delete") list.splice(i, 1);
        else if (a.op === "raise") list.push(...list.splice(i, 1));
        else if (a.op.includes("mute")) l.muted = a.op === "mute";
        else l.locked = a.op === "lock";
        change({ ...f, layers: list });
      },
    ),
    keyframe: tool(
      L("关键帧", "Keyframe"),
      L(
        "按工程秒数添加或替换位置、缩放及透明度。",
        "Set position, scale, opacity and easing at project time.",
      ),
      {
        name: ["轨道", layerNames[0] || "", layerNames],
        time: ["秒", t],
        x: ["X", 0.5],
        y: ["Y", 0.5],
        scale: ["缩放", 1],
        opacity: ["透明度", 1],
        volume: ["音量 / Volume · -1 = track", -1],
        smooth: ["缓动", true],
        remove: ["删除", false],
      },
      (a) => {
        const l = layers[index(a.name)];
        if (l.locked || a.time < l.start || a.time > l.end || a.scale <= 0)
          throw Error("Invalid or locked");
        const keys = l.keys.filter((k) => k.time !== a.time);
        if (!a.remove)
          keys.push({
            ...a,
            volume: a.volume < 0 ? l.volume : clamp(a.volume, 0, 2),
            opacity: clamp(a.opacity),
          });
        keys.sort((x, y) => x.time - y.time);
        change({
          ...f,
          layers: layers.map((v) => (v === l ? { ...v, keys } : v)),
        });
        return keys;
      },
    ),
    importSubtitles: tool(
      L("打开字幕", "Open subtitles"),
      L(
        "选择 SRT 或 VTT。仅替换所选字幕轨。",
        "Open SRT or WebVTT and replace the selected track.",
      ),
      { track },
      async (a) => {
        const win = window as Window & {
          showOpenFilePicker?: () => Promise<FileSystemFileHandle[]>;
        };
        const h = win.showOpenFilePicker
          ? (await win.showOpenFilePicker())[0]
          : null;
        const file = h ? await h.getFile() : (await pick(".srt,.vtt"))[0];
        const rows = parseCues(await file.text(), a.track);
        if (h)
          handles.current.set(instance + a.track, {
            h,
            mtime: file.lastModified,
          });
        else handles.current.delete(instance + a.track);
        change({
          ...f,
          captions: [
            ...f.captions.filter((s) => (s.track ?? "A") !== a.track),
            ...rows,
          ],
        });
        return rows.length;
      },
      "disk",
    ),
    shiftSubtitles: tool(
      L("字幕校时", "Subtitle offset"),
      L(
        "按毫秒平移字幕并检查重叠。",
        "Offset in milliseconds, returning overlaps.",
      ),
      { track, ms: ["ms", 0] },
      (a) => {
        const captions = f.captions.map((s) =>
          (s.track ?? "A") !== a.track
            ? s
            : { ...s, start: s.start + a.ms / 1000, end: s.end + a.ms / 1000 },
        );
        if (captions.some((s) => s.start < 0)) throw Error("Negative time");
        const rows = captions
          .filter((s) => (s.track ?? "A") === a.track)
          .sort((x, y) => x.start - y.start);
        if (a.ms) change({ ...f, captions });
        return {
          total: rows.length,
          overlaps: rows.filter((s, i) => i && s.start < rows[i - 1].end),
        };
      },
    ),
    saveSubtitles: tool(
      L("单独保存字幕", "Save subtitles"),
      L(
        "有已打开的原件时可写回，导出副本不会更改工程。",
        "Write back to the opened subtitle file or export separately.",
      ),
      { track, format: ["格式", "original", ["original", "srt", "vtt"]] },
      async (a, s) => {
        const rows = f.captions.filter((v) => (v.track ?? "A") === a.track),
          key = instance + a.track;
        if (!rows.length) throw Error("Empty track");
        if (a.format !== "original")
          return deliver(
            new Blob([cues(rows, a.format === "vtt")]),
            f.title + "." + a.format,
          );
        const entry = handles.current.get(key);
        if (!entry) throw Error("未绑定原文件，请导出副本");
        const { h, mtime } = entry;
        if (!confirm("写回 / Save " + h.name + "?")) throw Error("Cancelled");
        if ((await h.getFile()).lastModified !== mtime)
          throw Error("File changed");
        const w = await h.createWritable();
        try {
          await w.write(cues(rows, /\.vtt$/i.test(h.name)));
          s.throwIfAborted();
          await w.close();
        } catch (e) {
          await w.abort().catch(() => {});
          throw e;
        }
        entry.mtime = (await h.getFile()).lastModified;
        return { status: "saved" };
      },
      "disk",
    ),
    levels: tool(
      L("混音电平", "Mix levels"),
      L(
        "测量前 120 秒混音的均方根和采样峰值。达到 0 dBFS 时提示削波风险。",
        "Measure RMS and sample peak in the first 120 seconds. Warn at 0 dBFS.",
      ),
      {},
      async (_, s) => {
        const seconds = Math.min(duration, 120);
        if (seconds <= 0) throw Error("Empty timeline");
        const sound = await mix(f, seconds, s);
        let peak = 0,
          sum = 0;
        for (let i = 0; i < sound.numberOfChannels; i++)
          for (const n of sound.getChannelData(i)) {
            peak = Math.max(peak, Math.abs(n));
            sum += n * n;
          }
        const db = (x: number) =>
          x ? (20 * Math.log10(x)).toFixed(1) + " dBFS" : "silence";
        return {
          seconds,
          rms: db(Math.sqrt(sum / (sound.length * sound.numberOfChannels))),
          peak: db(peak),
          clipping: peak >= 1,
        };
      },
      "view",
    ),
    ducking: tool(
      L("旁白自动压低配乐", "Ducking"),
      L(
        "旁白期间自动衰减。原生 FFmpeg 导出使用 atempo 保调。",
        "Reduce music during narration. Use native FFmpeg for pitch preservation.",
      ),
      { level: ["旁白期间配乐比例", f.duck ?? 0.25] },
      (a) => change({ ...f, duck: clamp(a.level) }),
    ),
    proxy: tool(
      L("生成代理", "Generate proxy"),
      L(
        "实时生成 480 像素宽的预览副本，逐帧导出读取原件。",
        "Create a 480 px preview in real time. Frame exports use originals.",
      ),
      { asset: ["素材", names[0] ?? "", names], remove: ["移除代理", false] },
      async (a, s) => {
        const item = source(a.asset);
        if (!item.file || item.type !== "video")
          throw Error("Select a video file");
        const small = a.remove ? undefined : await proxy(item.file, s);
        s.throwIfAborted();
        change({
          ...f,
          assets: f.assets.map((x) =>
            x === item ? { ...x, proxy: small } : x,
          ),
        });
      },
      "disk",
    ),
    relink: tool(
      L("重连素材", "Relink media"),
      L(
        "选择原文件核对指纹，恢复离线片段。",
        "Verify original file and restore missing media.",
      ),
      { asset: ["素材", names[0] ?? "", names] },
      async (a) => {
        const item = source(a.asset),
          file = (await pick("video/*,image/*,audio/*"))[0];
        if (
          item.linkedSize !== file.size ||
          (item.fingerprint
            ? (await fingerprint(file)) !== item.fingerprint
            : item.name !== file.name)
        )
          throw Error("Media mismatch");
        change({
          ...f,
          assets: f.assets.map((x) =>
            x === item ? { ...x, file, missing: false } : x,
          ),
        });
      },
      "disk",
    ),
  };
}
