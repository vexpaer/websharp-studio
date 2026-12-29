import { mountPrivacy } from "./privacyTools";
import {
  install,
  action,
  str,
  getConnection,
  onConnectionChange,
} from "./studioBridge";
import { get, keys, del } from "idb-keyval";
import { pack, type Film } from "./film";
const headings = document.querySelectorAll("article h2");
const sections = Array.from(headings, (heading) => {
  const lang = heading.closest("article")!.id;
  const topic = heading.textContent!.split(".")[0];
  const id = lang + "-" + topic;
  heading.id = id;
  heading.setAttribute("style", "scroll-margin-top:90px");
  const other = (lang === "zh" ? "en" : "zh") + "-" + topic;
  const link = document.createElement("a");
  link.href = "#" + other;
  link.textContent = lang === "zh" ? " · English" : " · 中文";
  link.style.fontSize = "14px";
  heading.append(link);
  return { id, title: heading.firstChild?.textContent };
});
for (const article of document.querySelectorAll("article")) {
  const nav = document.createElement("nav");
  for (const s of sections.filter((s) => s.id.startsWith(article.id + "-"))) {
    const link = document.createElement("a");
    link.href = "#" + s.id;
    link.textContent = s.title + "  ";
    link.style.marginRight = "12px";
    nav.append(link);
  }
  article.querySelector(".callout")!.after(nav);
}
async function refresh() {
  const rows = await keys();
  for (const panel of document.querySelectorAll(".drafts")) {
    const zh = panel.closest("article")!.id === "zh";
    panel.replaceChildren();
    for (const key of rows) {
      if (
        typeof key !== "string" ||
        !/^studio\.(ppt|word|agent|illustrator|prompts|video)\.1(?:\.[a-f\d-]{36})?$/.test(
          key,
        )
      )
        continue;
      const name = key.split(".")[1],
        p = document.createElement("p"),
        link = document.createElement("a");
      link.href =
        name +
        ".html" +
        (key.split(".")[3] ? "#draft=" + key.split(".")[3] : "");
      link.textContent =
        name +
        (key.split(".")[3] ? " · " + key.split(".")[3].slice(0, 8) : "") +
        " · " +
        (zh ? "打开草稿" : "Open draft");
      p.append(link);
      function button(title: string, fn: () => Promise<void>) {
        const b = document.createElement("button");
        b.style.cssText = "margin-left:12px;padding:5px 12px;cursor:pointer";
        b.textContent = title;
        b.onclick = () => void fn().catch((e) => alert(String(e)));
        p.append(b);
      }
      button(zh ? "导出备份" : "Export backup", async () => {
        const data = await get(key);
        if (!data) throw Error("Draft missing");
        const file =
          name === "video"
            ? await pack({ ...(data as Film), referenceMedia: false })
            : new Blob(
                [
                  JSON.stringify(
                    { format: "StudioDraft", version: 1, app: name, data },
                    (_, v) =>
                      v instanceof ArrayBuffer
                        ? { bytes: Array.from(new Uint8Array(v)) }
                        : v,
                  ),
                ],
                { type: "application/json" },
              );
        const a = document.createElement("a");
        a.download = name + (name === "video" ? ".pfilm" : ".backup.json");
        a.href = URL.createObjectURL(file);
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      });
      button(zh ? "清除" : "Delete", async () => {
        if (
          confirm(
            name +
              (zh
                ? " · 只清除浏览器草稿。请先关闭对应编辑器，继续？"
                : " · Close the editor first. Delete only its local browser draft?"),
          )
        ) {
          await del(key);
          await refresh();
        }
      });
      panel.append(p);
    }
    if (!panel.childElementCount)
      panel.textContent = zh
        ? "当前来源没有可见的 Studio 草稿。"
        : "No Studio drafts visible to this origin.";
  }
}
void refresh().catch(() => {});
install("privacy", {
  key: "privacy",
  version: 1,
  read: () => ({ sections }),
  commands: {
    topic: action(
      "id: section such as zh-2 or en-5",
      (a) => {
        const id = str(a.id);
        if (!sections.some((x) => x.id === id)) throw Error("Unknown topic");
        location.hash = id;
      },
      "view",
    ),
  },
});
const pair = document.querySelector<HTMLButtonElement>("#pair")!;
const resume = document.createElement("button");
resume.textContent = "恢复 Agent · Resume";
resume.hidden = true;
const host = document.createElement("span");
pair.before(host, resume);
mountPrivacy(host, refresh);
onConnectionChange(() => {
  const connection = getConnection();
  pair.textContent = connection
    ? "断开 Agent · Disconnect"
    : "连接 Agent · Pair";
  resume.hidden = !connection?.resume;
  resume.onclick = connection?.resume ?? null;
});
pair.onclick = () => {
  const connection = getConnection();
  if (connection) connection.disconnect();
  else window.dispatchEvent(new Event("studio-pair"));
};
if (location.hash)
  document.getElementById(location.hash.slice(1))?.scrollIntoView();
