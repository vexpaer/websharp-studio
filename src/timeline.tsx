import { useRef, useEffect, useState } from "react";
import { Type, Film as Reel, Music } from "lucide-react";
import { type Film, type Player, lengthOf, timeline, time } from "./film";
function Wave({ file }: { file: Blob }) {
  const [peaks, set] = useState<number[]>([]);
  useEffect(() => {
    let live = true;
    if (file.size < 128 * 1024 * 1024)
      file
        .arrayBuffer()
        .then((buffer) =>
          new OfflineAudioContext(1, 1, 12000).decodeAudioData(buffer),
        )
        .then((audio) => {
          if (!live) return;
          const values = audio.getChannelData(0),
            step = Math.ceil(values.length / 140);
          const raw = Array.from({ length: 140 }, (_, i) => {
            let peak = 0;
            for (
              let j = i * step;
              j < Math.min(values.length, (i + 1) * step);
              j++
            )
              peak = Math.max(peak, Math.abs(values[j]));
            return peak;
          });
          const high = Math.max(0.001, ...raw);
          set(raw.map((v) => v / high));
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [file]);
  return (
    <div className="wave">
      {peaks.map((v, i) => (
        <i key={i} style={{ height: v * 100 + "%" }} />
      ))}
    </div>
  );
}
export function Thumb({
  player,
  id,
  at,
}: {
  player: Player | null;
  id: string;
  at?: number;
}) {
  const m = player?.media.get(id);
  if (!m) return null;
  if (m.el instanceof HTMLAudioElement) return <Music />;
  if (m.el instanceof HTMLVideoElement)
    return (
      <video
        muted
        src={m.url}
        preload="metadata"
        ref={(v) => {
          if (v && at !== undefined && Math.abs(v.currentTime - at) > 0.01)
            v.currentTime = at;
        }}
      />
    );
  return <img src={m.url} draggable={false} />;
}
type Props = {
  shiftLayer: (id: string, delta: number) => void;
  f: Film;
  player: Player | null;
  t: number;
  zoom: number;
  id: string;
  seek: (n: number) => void;
  select: (id: string) => void;
  trim: (id: string, start: number, end: number) => void;
  move: (a: number, b: number) => void;
};
export function Timeline({
  shiftLayer,
  f,
  t,
  zoom,
  id,
  player,
  seek,
  select,
  move,
  trim,
}: Props) {
  const spans = timeline(f),
    duration = spans.at(-1)?.end || 0,
    track = f.assets.find((a) => a.id === f.music);
  const pct = (n: number) => (100 * n) / (duration || 1) + "%";
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroll.current!;
    const x = (t / (duration || 1)) * el.scrollWidth;
    if (x > el.scrollLeft + el.clientWidth || x < el.scrollLeft)
      el.scrollLeft = x;
  }, [t]);
  function pointer(e: React.PointerEvent) {
    const r = e.currentTarget.getBoundingClientRect();
    seek((duration * (e.clientX - r.left)) / r.width);
  }
  const tracks = f.captions.some((x) => x.track === "B") ? ["A", "B"] : ["A"];
  const layers = [...(f.layers ?? [])].reverse();
  const extra = tracks.length - 1 + layers.length;
  const style = extra
    ? {
        gridTemplateRows:
          "27px repeat(" +
          (tracks.length + layers.length) +
          ",minmax(23px,1fr)) minmax(48px,2.2fr) minmax(29px,1.42fr)",
        minHeight: 180 + extra * 29 + "px",
      }
    : undefined;
  return (
    <div
      className="tracks"
      style={extra ? { overflowY: "auto", alignItems: "stretch" } : undefined}
    >
      <div className="trackLabels" style={style}>
        {tracks.map((name) =>
          tracks.length === 1 ? (
            <Type key={name} />
          ) : (
            <span key={name}>T{name}</span>
          ),
        )}
        {layers.map((l, i) => (
          <span key={l.id} title={l.name}>
            V{layers.length + 1 - i}
          </span>
        ))}
        <Reel />
        <Music />
      </div>
      <div
        className="scroll fill"
        ref={scroll}
        style={{ minHeight: style?.minHeight }}
      >
        <div className="rail" style={{ ...style, width: zoom * 100 + "%" }}>
          <div
            className="ruler"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              pointer(e);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) pointer(e);
            }}
          >
            {Array.from({ length: Math.ceil(10 * zoom) }, (_, i) => (
              <span key={i}>
                {time((i * duration) / Math.ceil(10 * zoom)).slice(0, 5)}
              </span>
            ))}
          </div>
          {tracks.map((name) => (
            <div className="subtitleRow" key={name}>
              {f.captions
                .filter((s) => (s.track ?? "A") === name)
                .map((s) => (
                  <button
                    key={s.id}
                    className={id === s.id ? "on" : ""}
                    style={{ left: pct(s.start), width: pct(s.end - s.start) }}
                    onClick={() => {
                      select(s.id);
                      seek(s.start + 0.03);
                    }}
                  >
                    {s.text}
                  </button>
                ))}
            </div>
          ))}
          {layers.map((l) => (
            <div key={l.id} className="subtitleRow layerRow">
              <button
                title={l.name}
                style={{
                  left: pct(l.start),
                  width: pct(l.end - l.start),
                  cursor: l.locked ? "default" : "grab",
                  background: "#364873",
                }}
                onClick={() => seek(l.start)}
                onPointerDown={(e) => {
                  if (l.locked) return;
                  const button = e.currentTarget,
                    x = e.clientX,
                    w = button.parentElement!.clientWidth;
                  button.setPointerCapture(e.pointerId);
                  const clean = () => {
                    button.style.transform = "";
                    button.onpointermove = null;
                    button.onpointerup = null;
                    button.onpointercancel = null;
                  };
                  button.onpointermove = (ev) => {
                    button.style.transform =
                      "translateX(" + (ev.clientX - x) + "px)";
                  };
                  button.onpointercancel = clean;
                  button.onpointerup = (ev) => {
                    clean();
                    const delta = Math.max(
                      -l.start,
                      Math.min(
                        duration - l.end,
                        (duration * (ev.clientX - x)) / w,
                      ),
                    );
                    if (Math.abs(delta) > 0.01) shiftLayer(l.id, delta);
                  };
                }}
              >
                {l.locked ? "🔒 " : ""}
                {l.muted ? "M · " : ""}
                {l.name}
                {l.keys.map((k) => (
                  <span
                    key={k.time}
                    title={time(k.time)}
                    style={{
                      position: "absolute",
                      left:
                        ((k.time - l.start) / (l.end - l.start)) * 100 + "%",
                      color: "#fed576",
                    }}
                  >
                    ◆
                  </span>
                ))}
              </button>
            </div>
          ))}
          <div className="clipRow">
            {spans.map(({ start, c }, i) => (
              <button
                key={c.id}
                draggable
                style={{ width: pct(lengthOf(c)) }}
                className={id === c.id ? "on" : ""}
                onDragStart={(e) =>
                  e.dataTransfer.setData("application/websharp-clip", String(i))
                }
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const n = e.dataTransfer.getData("application/websharp-clip");
                  if (n) move(+n, i);
                }}
                onClick={(e) => {
                  select(c.id);
                  const rect = e.currentTarget.getBoundingClientRect();
                  seek(
                    start +
                      (lengthOf(c) * (e.clientX - rect.left)) / rect.width,
                  );
                }}
              >
                {Array.from({ length: 7 }, (_, k) => (
                  <div key={k}>
                    <Thumb
                      player={player}
                      id={c.asset}
                      at={c.start + ((c.end - c.start) * (k + 0.5)) / 7}
                    />
                  </div>
                ))}
                {(["start", "end"] as const).map((edge) => (
                  <b
                    key={edge}
                    style={{
                      position: "absolute",
                      top: 0,
                      bottom: 0,
                      [edge === "start" ? "left" : "right"]: 0,
                      width: 8,
                      zIndex: 4,
                      cursor: "ew-resize",
                      background: "#ffffff4a",
                      touchAction: "none",
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const node = e.currentTarget,
                        rect = node.parentElement!.getBoundingClientRect(),
                        x = e.clientX;
                      node.setPointerCapture(e.pointerId);
                      node.onpointermove = (ev) =>
                        (node.style.transform =
                          "translateX(" + (ev.clientX - x) + "px)");
                      node.onpointerup = (ev) => {
                        node.style.transform = "";
                        const delta =
                          ((ev.clientX - x) * (c.end - c.start)) / rect.width;
                        const max =
                          f.assets.find((a) => a.id === c.asset)?.duration ||
                          c.end;
                        trim(
                          c.id,
                          edge === "start"
                            ? Math.min(
                                c.end - 0.1,
                                Math.max(0, c.start + delta),
                              )
                            : c.start,
                          edge === "end"
                            ? Math.max(
                                c.start + 0.1,
                                Math.min(max, c.end + delta),
                              )
                            : c.end,
                        );
                      };
                      node.onpointercancel = () => (node.style.transform = "");
                    }}
                  />
                ))}
                <span>
                  {f.assets.find((a) => a.id === c.asset)?.name}　
                  {lengthOf(c).toFixed(1)}s
                </span>
              </button>
            ))}
          </div>
          <div className="audioRow">
            {track && (
              <button
                style={{ left: pct(f.musicStart), width: pct(track.duration) }}
                className={id === "music" ? "on" : ""}
                onClick={() => select("music")}
              >
                {track.name}
                {track.file && <Wave file={track.file} />}
              </button>
            )}
          </div>
          <span className="head" style={{ left: pct(t) }} />
        </div>
      </div>
    </div>
  );
}
export function Range({
  label,
  value,
  min,
  max,
  step = 1,
  change,
  unit = "",
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  change: (n: number) => void;
  unit?: string;
}) {
  return (
    <label>
      <span className="line">
        {label}
        <span className="fill" />
        <output>
          {Number(value.toFixed(2))}
          {unit}
        </output>
      </span>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => change(+e.target.value)}
      />
    </label>
  );
}
