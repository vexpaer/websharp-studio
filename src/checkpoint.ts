import html2canvas from "html2canvas";

// Draft objects use immutable updates. Inspect only keys and locations, never
// copy document text, binary content, or paths to the shared activity log.
export function changes(before: any, after: any) {
  const paths: string[] = [];
  function visit(a: any, b: any, path: string, depth: number) {
    if (a === b || paths.length >= 48) return;
    if (
      depth > 6 ||
      !a ||
      !b ||
      typeof a !== "object" ||
      typeof b !== "object" ||
      a instanceof Blob ||
      a instanceof ArrayBuffer
    ) {
      if (
        typeof a === "string" &&
        typeof b === "string" &&
        (path === "html" || !path)
      ) {
        let index = 0;
        while (index < Math.min(a.length, b.length) && a[index] === b[index])
          index++;
        paths.push(
          path === "html"
            ? "block " +
                (a.slice(0, index).match(/<(?:p|h\d|li)\b/g)?.length || 1)
            : "line " + a.slice(0, index).split("\n").length,
        );
      } else paths.push(path || "document");
      return;
    }
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (paths.length >= 48) break;
      const child = Array.isArray(a)
        ? path + "[" + (Number(k) + 1) + "]"
        : path
          ? path + "." + k
          : k;
      visit(a[k], b[k], child, depth + 1);
    }
  }
  visit(before, after, "", 0);
  return paths;
}
export async function preview(area: Element | null, signal: AbortSignal) {
  if (!area) throw Error("No visible preview");
  signal.throwIfAborted();
  const node = area as HTMLElement;
  const rect = node.getBoundingClientRect();
  if (!rect.width || !rect.height)
    throw Error("Open the document preview first");
  const scale = Math.min(1, 850 / rect.width, 960 / rect.height);
  const canvas =
    node instanceof HTMLCanvasElement
      ? node
      : await html2canvas(node, {
          scale,
          logging: false,
          backgroundColor: "#ffffff",
          imageTimeout: 1500,
          ignoreElements: (el) =>
            el.hasAttribute("data-studio") || el instanceof HTMLDialogElement,
        });
  signal.throwIfAborted();
  const c = document.createElement("canvas"),
    factor = Math.min(1, 850 / canvas.width, 960 / canvas.height);
  c.width = Math.round(canvas.width * factor);
  c.height = Math.round(canvas.height * factor);
  c.getContext("2d")!.drawImage(canvas, 0, 0, c.width, c.height);
  return {
    previewDataUrl: c.toDataURL("image/jpeg", 0.78),
    width: c.width,
    height: c.height,
  };
}
