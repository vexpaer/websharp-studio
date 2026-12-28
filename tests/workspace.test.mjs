import { test } from "node:test";
import assert from "node:assert/strict";
import { pickPath, pickedRef, workspaceRef } from "../src/workspace.ts";

test("the most specific live picker result authorizes a document only in its session", async () => {
  const makeSession = () => ({
    initial: { localAccess: "sandbox" },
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

import { writeOriginal } from "../src/nativeSave.ts";
test("three saves preserve a selected single file ref, conflicts and session revocation fail closed", async () => {
  const ref = { root: "selection:file", path: "" };
  const writes = [];
  let stamp = 1;
  const session = {
    fs: {
      stat: async (r) => {
        assert.equal(r, ref);
        return { modifiedAt: String(stamp) };
      },
      write: async (r, o) => {
        assert.equal(r, ref);
        assert.equal(o.mode, "replace");
        return new WritableStream({
          write(bytes) {
            writes.push(new TextDecoder().decode(bytes));
          },
          close() {
            stamp++;
          },
        });
      },
    },
  };
  const path = "D:\\presentations\\talk.pptx";
  let target = { path, ref, session, modified: "1" };
  for (const value of ["one", "two", "three"]) {
    target = await writeOriginal(
      target,
      new Blob([value]),
      () => session,
      "conflict",
    );
    assert.equal(target.path, path);
    assert.equal(target.ref, ref);
  }
  stamp++;
  await assert.rejects(
    writeOriginal(target, new Blob(), () => session, "conflict"),
    /conflict/,
  );
  await assert.rejects(
    writeOriginal(target, new Blob(), () => ({}), "conflict"),
    /session changed/,
  );
  assert.deepEqual(writes, ["one", "two", "three"]);
});
