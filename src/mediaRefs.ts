import type JSZip from "jszip";
const read = async (zip: JSZip, p: string) =>
  new DOMParser().parseFromString(
    await zip.file(p)!.async("string"),
    "application/xml",
  );
const write = (zip: JSZip, k: string, d: Document) =>
  zip.file(k, new XMLSerializer().serializeToString(d));
export async function imageReferences(z: JSZip) {
  const refs = [];
  for (const name of Object.keys(z.files).filter((k) =>
    /^(ppt\/slides|word)\/_rels\/[^/]+\.xml\.rels$/.test(k),
  )) {
    const xml = await read(z, name),
      owner = name.replace("/_rels/", "/").replace(/\.rels$/, "");
    for (const n of [...xml.getElementsByTagNameNS("*", "Relationship")]) {
      if (
        !n.getAttribute("Type")?.endsWith("/image") ||
        n.getAttribute("TargetMode") === "External"
      )
        continue;
      const target = n.getAttribute("Target") || "";
      const part = decodeURIComponent(
        new URL(target, "https://local.invalid/" + owner).pathname.slice(1),
      );
      if (!z.file(part)) continue;
      refs.push({
        owner,
        part,
        address: owner + "#" + n.getAttribute("Id"),
        xml,
        n,
        name,
      });
    }
  }
  return refs;
}
export async function isolateImage(z: JSZip, part: string, address: string) {
  const hit = (await imageReferences(z)).find(
    (v) => v.part === part && v.address === address,
  );
  if (!hit) throw Error("Unknown or changed relationship");
  const next = part.replace(
    /[^/]+(\.[^.]+)$/,
    "linked-" + crypto.randomUUID() + "$1",
  );
  hit.n.setAttribute("Target", "/" + next);
  write(z, hit.name, hit.xml);
  const path = "[Content_Types].xml",
    ct = await read(z, path);
  const origin = [...ct.getElementsByTagNameNS("*", "Override")].find(
    (x) => x.getAttribute("PartName") === "/" + part,
  );
  if (origin) {
    const clone = origin.cloneNode(true) as Element;
    clone.setAttribute("PartName", "/" + next);
    ct.documentElement.append(clone);
    write(z, path, ct);
  }
  return next;
}
