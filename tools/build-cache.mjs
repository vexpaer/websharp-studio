// The application knows its complete distribution. The browser launcher does not.
import { createHash } from "node:crypto";
import { existsSync, globSync, readFileSync, writeFileSync } from "node:fs";

function digest(files) {
  const hash = createHash("sha256");
  for (const file of files) {
    const data = readFileSync(file);
    hash.update(JSON.stringify([file, data.length])).update(data);
  }
  return hash.digest("hex");
}

export function distributionCache(pages, signingKey) {
  // Never fingerprint, copy or cache signing material. A signed build always
  // goes through the configured CLI, including after a key change in place.
  if (signingKey) return null;
  const outputs = ["dist/pages/privacy.html", "dist/pages/.nojekyll"];
  for (const dir of ["dist/pages", "release/WebSharp-Studio"]) {
    for (const page of pages) outputs.push(dir + "/" + page + ".html");
  }
  outputs.push("dist/pages/WebSharp-Studio.zip", "release/WebSharp-Studio.zip");
  const stamp = "dist/dev-build.sha256";
  const inputs = digest(
    globSync([
      "build.mjs",
      "LICENSE",
      "package.json",
      "pnpm-lock.yaml",
      "tsconfig.json",
      "tools/*.mjs",
      "src/**/*.*",
      "docs/studio.md",
      "vendor/*.tgz",
      "node_modules/@websharp/sdk/dist/*.*",
    ]).sort(),
  );
  const snapshot = () => inputs + " " + digest(outputs);
  return {
    current:
      existsSync(stamp) &&
      outputs.every((f) => existsSync(f)) &&
      readFileSync(stamp, "utf8") === snapshot(),
    record: () => writeFileSync(stamp, snapshot()),
  };
}
