import { useDisk } from "./disk";
export type { Target } from "./disk";
import { L } from "./i18n";
import { exportDeck, type Deck } from "./deck";
export function pptName(title: string) {
  const base = title
    .trim()
    .replace(/\.pptx$/i, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[. ]+$/, "");
  return (base || L("未命名演示", "Untitled Deck")) + ".pptx";
}

export function useDeckSave(deck: Deck) {
  return useDisk(deck, pptName(deck.title), [".pptx"], exportDeck, false);
}
