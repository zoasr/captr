import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import { Check, Copy, LoaderCircle, Pause, Play, ScanText, Square } from "lucide-react";
import { BlockSurface } from "@/components/ui/BlockSurface";
import { Button } from "@/components/ui/button";
import { copyText } from "../../lib/clipboard";

/** Tiny always-clickable pill riding with the translation region. It lives in
 *  its own window because the overlay itself is click-through (by design, so
 *  the app underneath stays usable) and therefore cannot host buttons.
 *  Shown/positioned by Overlay.tsx; text + select-mode arrive via broadcast
 *  events. Only this 264×40 patch ever blocks clicks to the desktop. */
type LiveStatus = { text: string; meta: string; state: string; busy: boolean; paused: boolean };

export function OverlayControls() {
  const [text, setText] = useState("");
  const [selectMode, setSelectMode] = useState(false);
  const [copied, setCopied] = useState(false);
  /** Non-null while live: this pill is the top-center status bar (text arrives via broadcast). */
  const [live, setLive] = useState<LiveStatus | null>(null);

  useEffect(() => {
    const unlisteners: (() => void)[] = [];
    let disposed = false;
    Promise.all([
      listen<string>("translation-text", ({ payload }) => setText(payload)),
      listen<boolean>("select-mode-changed", ({ payload }) => setSelectMode(payload)),
      listen<LiveStatus>("live-status", ({ payload }) => setLive(payload)),
      listen("live-stopped", () => setLive(null)),
      // Same fallback-capture mask as the overlay window (live.rs broadcasts).
      listen("capture-mask", () => {
        document.body.style.visibility = "hidden";
      }),
      listen("capture-unmask", () => {
        document.body.style.visibility = "";
      }),
    ]).then((fns) => {
      if (disposed) fns.forEach((fn) => fn());
      else unlisteners.push(...fns);
    });
    return () => {
      disposed = true;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  const setSelect = (enabled: boolean) => {
    void emitTo("overlay", "set-select-mode", enabled).catch(() => {});
  };

  const togglePause = () => {
    if (!live) return;
    const next = !live.paused;
    void invoke("set_live_paused", { paused: next }).catch(() => {});
    void emitTo("overlay", "set-live-paused", next).catch(() => {});
  };

  return (
    <div data-status={live?.state} className="relative flex h-full w-full items-center justify-center gap-1.5 p-1">
      <BlockSurface />
      {live && (
        <>
          <span className={`toast-dot shrink-0 ${live.busy ? "toast-dot-busy" : live.paused ? "" : "toast-dot-live"}`} aria-hidden="true">
            {live.busy && <LoaderCircle className="size-3 animate-spin motion-reduce:animate-none" />}
          </span>
          <span
            className={`min-w-0 flex-1 truncate text-[11px] font-medium ${live.state === "error" ? "text-[var(--state-error)]" : ""}`}
            title={live.text}
          >
            {live.text}
          </span>
          {live.meta && (
            <span className="shrink-0 text-[10px] font-semibold text-[var(--panel-accent)] tabular-nums">{live.meta}</span>
          )}
        </>
      )}
      {selectMode ? (
        <>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={`relative z-10 h-7 text-[11px] ${live ? "shrink-0" : "flex-1"}`}
            disabled={!text}
            onClick={() => {
              void copyText(text).then((ok) => {
                if (!ok) return;
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            {copied ? "Copied" : "Copy all"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={`relative z-10 h-7 text-[11px] ${live ? "shrink-0" : "flex-1"}`}
            title="Done (Esc)"
            onClick={() => setSelect(false)}
          >
            <Check size={13} aria-hidden="true" />
            Done
          </Button>
        </>
      ) : (
        <>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={`relative z-10 h-7 text-[11px] ${live ? "shrink-0" : "flex-1"}`}
            disabled={!text}
            onClick={() => setSelect(true)}
          >
            <ScanText size={13} aria-hidden="true" />
            Select text
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={`relative z-10 h-7 text-[11px] ${live ? "shrink-0" : "flex-1"}`}
            disabled={!text}
            onClick={() => {
              void copyText(text).then((ok) => {
                if (!ok) return;
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            {copied ? "Copied" : "Copy all"}
          </Button>
        </>
      )}
      {live && (
        <>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="relative z-10 h-7 shrink-0 text-[11px]"
            title={live.paused ? "Resume live" : "Pause live"}
            aria-label={live.paused ? "Resume live" : "Pause live"}
            aria-pressed={live.paused}
            onClick={togglePause}
          >
            {live.paused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
            {live.paused ? "Resume" : "Pause"}
          </Button>
          <Button
          type="button"
          variant="ghost"
          size="sm"
          className="relative z-10 h-7 shrink-0 text-[11px]"
          title="Stop live (Esc)"
          aria-label="Stop live"
          onClick={() => void invoke("end_overlay", { hide: true }).catch(() => {})}
        >
          <Square size={13} aria-hidden="true" />
          Stop
          </Button>
        </>
      )}
    </div>
  );
}
