import { bundle, html } from "./tools/bundle.mjs";
import { writeFileSync, mkdirSync, readFileSync, copyFileSync } from "node:fs";
import JSZip from "jszip";

const apps = [
  "agent",
  "code",
  "illustrator",
  "prompts",
  "quest",
  "video",
  "word",
  "ppt",
];

const studio = new JSZip();
mkdirSync("dist/examples", { recursive: true });
mkdirSync("dist/pages", { recursive: true });
mkdirSync("release/Positron-Studio", { recursive: true });
mkdirSync("release/WebSharp-Studio", { recursive: true });

function buildSingleHtml(name, page) {
  writeFileSync("dist/examples/" + name + ".html", page);
  const css = readFileSync("dist/examples/" + name + ".css", "utf8");
  const js = readFileSync("dist/examples/" + name + ".js", "utf8").replace(
    /<\/script/gi,
    "<\\/script",
  );
  const single = page
    .replace(
      /<link rel="stylesheet" [^>]*>/,
      () => "<style>" + css + "</style>",
    )
    .replace(/<script [^>]*><\/script>/, () => "<script>" + js + "</script>");
  writeFileSync("release/Positron-Studio/" + name + ".html", single);
  writeFileSync("release/WebSharp-Studio/" + name + ".html", single);
  writeFileSync("dist/pages/" + name + ".html", single);
  studio.file(name + ".html", single);
}

for (const name of apps) {
  await bundle("src/" + name + ".tsx", "dist/examples", name, "WebSharpStudio");
  buildSingleHtml(name, html(name, name, "zh-CN"));
}

// Build Notion-style navigation portal (index.html)
await bundle("src/index.tsx", "dist/examples", "index", "WebSharpPortal");
buildSingleHtml(
  "index",
  html("index", "index", "zh-CN", {
    title: "Web# Studio · Standalone Local Web Apps",
    description:
      "Eight standalone single-file HTML applications powered by Web# local runtime — Agent, Code, Illustrator, Prompt Notebook, Permission Quest, Video, Word, and Slides.",
  }),
);

studio.file("README.md", readFileSync("docs/studio.md"));
const studioZip = await studio.generateAsync({
  type: "nodebuffer",
  compression: "DEFLATE",
});
writeFileSync("release/Positron-Studio.zip", studioZip);
writeFileSync("release/WebSharp-Studio.zip", studioZip);
copyFileSync("release/WebSharp-Studio.zip", "dist/pages/WebSharp-Studio.zip");
copyFileSync("src/privacy.html", "dist/pages/privacy.html");
writeFileSync("dist/pages/.nojekyll", "");

console.log(
  `Built portal (index.html) + privacy.html + ${apps.length} standalone Web# Studio HTML apps -> release/WebSharp-Studio/ & dist/pages/`,
);
