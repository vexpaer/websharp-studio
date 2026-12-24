import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  unlinkSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { distributionCache } from "../tools/build-cache.mjs";

test("reuse only the full unsigned distribution with current inputs", () => {
  const original = process.cwd(),
    root = mkdtempSync(join(tmpdir(), "studio-build-"));
  try {
    process.chdir(root);
    const check = () => distributionCache(["index", "second"]);
    for (const dir of ["dist/pages", "release/WebSharp-Studio"]) {
      mkdirSync(dir, { recursive: true });
      for (const file of ["index.html", "second.html"])
        writeFileSync(dir + "/" + file, "test");
    }
    for (const file of [
      "build.mjs",
      "dist/pages/.nojekyll",
      "dist/pages/privacy.html",
      "dist/pages/WebSharp-Studio.zip",
      "release/WebSharp-Studio.zip",
    ])
      writeFileSync(file, "");
    check().record();
    assert.ok(check().current);
    assert.equal(distributionCache(["index", "second"], "key"), null);
    unlinkSync("dist/pages/second.html");
    assert.ok(!check().current);
    writeFileSync("dist/pages/second.html", "changed");
    assert.ok(!check().current);
    check().record();
    writeFileSync("release/WebSharp-Studio.zip", "changed");
    assert.ok(!check().current);
    check().record();
    writeFileSync("build.mjs", "changed");
    assert.ok(!check().current);
  } finally {
    process.chdir(original);
    rmSync(root, { recursive: true, force: true });
  }
});
