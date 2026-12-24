import { test } from "node:test";
import assert from "node:assert/strict";
import { pickPath, pickedRef, workspaceRef } from "../src/workspace.ts";

test("the most specific live picker result authorizes a document only in its session", async () => {
  const makeSession = () => ({
    initial: { sandboxMode: "sandbox" },
    fs: {
      child: (ref, path) => ({ ...ref, path }),
      select: async () => ({
        displayPath: "C:\\work",
        ref: { root: "selection:folder", path: "" },
      }),
    },
  });
  const session = makeSession();
  await pickPath(session, { kind: "directory", access: "readwrite" });
  const first = pickedRef(session, "C:\\work");
  assert.ok(first);
  assert.equal(pickedRef(makeSession(), "C:\\work"), undefined);
  await pickPath(session, { kind: "directory", access: "readwrite" });
  assert.notEqual(pickedRef(session, "C:\\work"), first);
  const file = "C:\\work\\src\\file.txt";
  assert.deepEqual(workspaceRef(session, file), {
    root: "selection:folder",
    path: "src/file.txt",
  });
  assert.deepEqual(workspaceRef(session, "c:/work/src/file.txt"), {
    root: "selection:folder",
    path: "src/file.txt",
  });
  assert.throws(() => workspaceRef(session, "C:\\work\\..\\other"));
  assert.throws(() => workspaceRef(session, "C:\\work-other\\file.txt"));
  assert.throws(() => workspaceRef(makeSession(), file));
  session.fs.select = async () => ({
    displayPath: file,
    ref: { root: "selection:file", path: "" },
  });
  await pickPath(session, { kind: "file", access: "read" });
  assert.deepEqual(workspaceRef(session, file), {
    root: "selection:file",
    path: "",
  });
});
