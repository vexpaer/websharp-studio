import { bundle, html } from "./tools/bundle.mjs";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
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
mkdirSync("release/Positron-Studio", { recursive: true });
mkdirSync("release/WebSharp-Studio", { recursive: true });

for (const name of apps) {
  await bundle("src/" + name + ".tsx", "dist/examples", name, "WebSharpStudio");
  const page = html(name, name, "zh-CN");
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
  studio.file(name + ".html", single);
}

studio.file("README.md", readFileSync("docs/studio.md"));
const studioZip = await studio.generateAsync({
  type: "nodebuffer",
  compression: "DEFLATE",
});
writeFileSync("release/Positron-Studio.zip", studioZip);
writeFileSync("release/WebSharp-Studio.zip", studioZip);
console.log(
  `Built ${apps.length} standalone Web# Studio HTML apps -> release/WebSharp-Studio/`,
);
