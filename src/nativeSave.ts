import type { Session, PathRef } from "@websharp/sdk";

export type NativeTarget = {
  path: string;
  modified?: string;
  session: Session;
  ref: PathRef;
};

export async function writeOriginal(
  destination: NativeTarget,
  blob: Blob,
  current: () => Session | undefined,
  conflict: string,
  signal?: AbortSignal,
) {
  const { session, ref } = destination;
  function check() {
    signal?.throwIfAborted();
    if (!session || current() !== session)
      throw Error("Web# session changed. Reopen the original or save a copy.");
  }
  check();
  if ((await session.fs.stat(ref)).modifiedAt !== destination.modified)
    throw Error(conflict);
  check();
  await blob
    .stream()
    .pipeTo(await session.fs.write(ref, { mode: "replace", signal }), {
      signal,
    });
  check();
  return { ...destination, modified: (await session.fs.stat(ref)).modifiedAt };
}
