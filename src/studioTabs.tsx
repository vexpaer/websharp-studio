import { createRef, useState } from "react";
import { flushSync } from "react-dom";
import { X } from "lucide-react";
import { appLabel } from "./common";
import { useLang } from "./i18n";
import type { StudioApp } from "./studioBridge";

type Tab = {
  app: StudioApp;
  src: string;
  ref: React.RefObject<HTMLIFrameElement | null>;
};

// Full Access can still run into a browser popup policy. Keep real editors
// mounted when switching views so their document, undo stack and port survive.
export function useStudioTabs() {
  const { lang, t } = useLang();
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, show] = useState("");
  function open(app: StudioApp, src: string) {
    const ref = createRef<HTMLIFrameElement>();
    flushSync(() => {
      setTabs((old) => [...old, { app, src, ref }]);
      show(src);
    });
    return ref.current!.contentWindow!;
  }
  function close(tab: Tab) {
    if (
      !confirm(
        t(
          "关闭此标签页？未保存的更改可能丢失。",
          "Close this tab? Unsaved changes may be lost.",
        ),
      )
    )
      return;
    setTabs((old) => old.filter((item) => item !== tab));
    if (tab.src === active) show("");
  }
  const title = (app: StudioApp) =>
    app === "index"
      ? t("首页", "Home")
      : app === "privacy"
        ? t("隐私", "Privacy")
        : appLabel(app, lang);
  const view = tabs.length ? (
    <>
      <nav
        className="studioTabs"
        aria-label={t("工作标签页", "Workspace tabs")}
      >
        <button aria-pressed={!active} onClick={() => show("")}>
          Web# Agent
        </button>
        {tabs.map((tab) => (
          <div key={tab.src}>
            <button
              aria-pressed={tab.src === active}
              onClick={() => show(tab.src)}
            >
              {title(tab.app)}
            </button>
            <button
              aria-label={t("关闭 ", "Close ") + title(tab.app)}
              onClick={() => close(tab)}
            >
              <X />
            </button>
          </div>
        ))}
      </nav>
      {tabs.map((tab) => (
        <iframe
          key={tab.src}
          className="studioFrame"
          ref={tab.ref}
          hidden={tab.src !== active}
          title={title(tab.app)}
          src={tab.src}
        />
      ))}
    </>
  ) : null;
  return { view, open, active: !!active };
}
