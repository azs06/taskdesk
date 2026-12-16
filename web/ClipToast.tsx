// clipboard_set in the window (server/clipboard.ts, web/clipboard.ts): tells the server when this window is used, writes
// an agent's text into the clipboard in the desktop app (Electron's clipboard, Mac, Windows and Linux alike) and offers a
// one-tap Copy in a browser (⌥⇧C), which writes the clipboard only inside a click or a key. A clip that waited while
// nobody used Taskdesk is offered (never written) by the next window that opens.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Clip } from "./api.ts";
import { CLIP_EVENT, type ClipMsg, clipAction, clipLine, hereDue, windowClient } from "./clipboard.ts";
import { useT } from "./i18n.ts";
import { ariaKeys } from "./keys.ts";
import { Kbd } from "./ui.tsx";
import { I } from "./icons.tsx";

type DesktopClipboard = { clipboardWrite?: (text: string) => Promise<boolean> };
const desktop = () => (window as Window & { taskdeskApp?: DesktopClipboard }).taskdeskApp?.clipboardWrite;
const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function ClipToast({ flash }: { flash: (text: string) => void }) {
  const tr = useT();
  const [offer, setOffer] = useState<Clip | null>(null);
  const me = useRef("");
  if (!me.current) me.current = windowClient(typeof sessionStorage !== "undefined" ? sessionStorage : null, newId);
  const device: "desktop" | "web" = desktop() ? "desktop" : "web";
  const shown = useRef(new Set<string>());

  // This window is in use: a click or a key (at most every 15 s), and when it comes to the front.
  useEffect(() => {
    let last = 0;
    const here = () => {
      const now = Date.now();
      if (!hereDue(last, now)) return;
      last = now;
      void api.clipboardHere(me.current, device).catch(() => {});
    };
    window.addEventListener("pointerdown", here, true);
    window.addEventListener("keydown", here, true);
    window.addEventListener("focus", here);
    return () => {
      window.removeEventListener("pointerdown", here, true);
      window.removeEventListener("keydown", here, true);
      window.removeEventListener("focus", here);
    };
  }, [device]);

  const show = useCallback((c: Clip) => {
    if (shown.current.has(c.id)) return;
    shown.current.add(c.id);
    setOffer(c);
  }, []);

  // A clip that waited (nobody used Taskdesk): offered when this window opens or comes back.
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "hidden") return;
      api
        .clipboardPending()
        .then((r) => r.clip && show(r.clip))
        .catch(() => {});
    };
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [show]);

  // A live clip (App.tsx passes the server's `clipboard` message on).
  useEffect(() => {
    const on = (e: Event) => {
      const m = (e as CustomEvent<ClipMsg>).detail;
      const write = desktop();
      const act = clipAction(m, me.current, !!write);
      if (act === "ignore") return;
      const clip: Clip = { id: m.id, text: m.text, note: m.note ?? "", taskId: m.taskId ?? "" };
      if (act === "offer" || !write) return show(clip);
      shown.current.add(m.id);
      write(m.text)
        .then((ok) => {
          if (!ok) return show(clip);
          void api.clipboardCopied(m.id, "desktop").catch(() => {});
          flash(tr("Copied to your clipboard: {what}", { what: clipLine(clip) }));
        })
        .catch(() => show(clip));
    };
    window.addEventListener(CLIP_EVENT, on);
    return () => window.removeEventListener(CLIP_EVENT, on);
  }, [flash, show, tr]);

  const copy = useCallback(async () => {
    const c = offer;
    if (!c) return;
    setOffer(null);
    try {
      const write = desktop();
      if (write && (await write(c.text))) void api.clipboardCopied(c.id, "desktop").catch(() => {});
      else {
        await navigator.clipboard.writeText(c.text);
        void api.clipboardCopied(c.id, "web").catch(() => {});
      }
      flash(tr("Copied to your clipboard: {what}", { what: clipLine(c) }));
    } catch {
      flash(tr("Copying failed: this browser did not allow the clipboard."));
    }
  }, [offer, flash, tr]);

  // ⌥⇧C copies the offered text (a key counts as a click for the browser's clipboard).
  useEffect(() => {
    if (!offer) return;
    const key = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === "KeyC") {
        e.preventDefault();
        void copy();
      }
    };
    window.addEventListener("keydown", key);
    const done = setTimeout(() => setOffer((o) => (o === offer ? null : o)), 60_000);
    return () => {
      window.removeEventListener("keydown", key);
      clearTimeout(done);
    };
  }, [offer, copy]);

  if (!offer) return null;
  return (
    <div className="toast clip-toast" role="status">
      {tr("Text from an agent to copy: {what}", { what: clipLine(offer) })}
      {/* design-lint: allow the toast's own buttons (.toast-btn, the same as Toast.tsx) */}
      <button type="button" className="toast-btn go" onClick={() => void copy()} data-tip={tr("Copy to your clipboard · ⌥⇧C")} aria-keyshortcuts={ariaKeys("⌥⇧C")}>
        {tr("Copy")} <Kbd hint>⌥⇧C</Kbd>
      </button>
      {/* design-lint: allow the toast's own buttons (.toast-btn, the same as Toast.tsx) */}
      <button type="button" className="toast-btn" onClick={() => setOffer(null)} data-tip={tr("Not now")} aria-label={tr("Not now")}>
        <I.close />
      </button>
    </div>
  );
}
