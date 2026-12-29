import { distributionCache } from "./tools/build-cache.mjs";
import { bundle, html } from "./tools/bundle.mjs";
import {
  rmSync,
  writeFileSync,
  mkdirSync,
  readFileSync,
  copyFileSync,
} from "node:fs";
import JSZip from "jszip";
import { execFileSync } from "node:child_process";

const signingKey = process.env.WEBSHARP_SIGNING_KEY;
const cli = process.env.WEBSHARP_CLI || "websharp";

const apps = [
  "agent",
  "code",
  "illustrator",
  "prompts",
  "video",
  "word",
  "ppt",
];

for (const dir of ["dist/pages", "dist/examples", "release/WebSharp-Studio"])
  for (const ext of ["html", "js", "css"])
    rmSync(dir + "/quest." + ext, { force: true });
const cache = distributionCache(["index", "privacy", ...apps],signingKey);
if(process.argv.includes("--dev") && cache?.current) {
  console.log("Studio build verified. All outputs are up to date.");
  process.exit(0);
}
execFileSync(process.execPath,["node_modules/typescript/bin/tsc"],{stdio:"inherit",windowsHide:true});

const studio = new JSZip();
mkdirSync("dist/examples", { recursive: true });
mkdirSync("dist/pages", { recursive: true });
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
  const output = "release/WebSharp-Studio/" + name + ".html";
  writeFileSync(output, single);
  if (signingKey) {
    const app = "dev.websharp.studio." + name;
    const result = JSON.parse(execFileSync(cli, [
      "sign", output, "--key", signingKey, "--app", app,
    ], { encoding: "utf8", windowsHide: true }));
    if (!result.ok || result.identity?.appId !== app ||
        result.identity.mode !== "signed" || result.identity.hasExternalScripts)
      throw Error("Could not verify self-contained app " + name);
  }
  const bytes = readFileSync(output);
  writeFileSync("dist/pages/" + name + ".html", bytes);
  studio.file(name + ".html", bytes);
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
      "Seven standalone single-file HTML applications powered by Web# local runtime — Agent, Code, Illustrator, Prompt Notebook, Video, Word, and Slides.",
  }),
);

await bundle("src/privacy.ts", "dist/examples", "privacy", "StudioPrivacy");

buildSingleHtml(
  "privacy",
  readFileSync("src/privacy.html", "utf8")
    .replace("</head>", '<link rel="stylesheet" href="privacy.css"></head>')
    .replace("</body>", '<script src="privacy.js"></script></body>'),
);
studio.file("README.md", readFileSync("docs/studio.md"));
studio.file("LICENSE", readFileSync("LICENSE"));
studio.file("tools/studio-mcp.mjs", readFileSync("tools/studio-mcp.mjs"));
studio.file("src/studioTools.ts", readFileSync("src/studioTools.ts"));
const manifest = JSON.parse(readFileSync("package.json","utf8"));
studio.file("package.json",JSON.stringify({
  private: true, type:"module", name:"websharp-studio-offline",
  scripts: {"studio:mcp":manifest.scripts["studio:mcp"]},
  dependencies: {playwright:manifest.devDependencies.playwright}
},null,2));
const studioZip = await studio.generateAsync({
  type: "nodebuffer",
  compression: "DEFLATE",
});
writeFileSync("release/WebSharp-Studio.zip", studioZip);
copyFileSync("release/WebSharp-Studio.zip", "dist/pages/WebSharp-Studio.zip");

writeFileSync("dist/pages/.nojekyll", "");
cache?.record();

console.log(
  `Built portal (index.html) + privacy.html + ${apps.length} standalone Web# Studio HTML apps -> release/WebSharp-Studio/ & dist/pages/`,
);
