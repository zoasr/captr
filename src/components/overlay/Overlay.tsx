import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, emitTo, listen } from "@tauri-apps/api/event";
import { PhysicalPosition, PhysicalSize, Window } from "@tauri-apps/api/window";
import { useWorkerStatus } from "../../hooks/useWorkerStatus";
import { useBusyElapsed } from "../../hooks/useBusyElapsed";
import { useThemeSync } from "../../hooks/useThemeSync";
import {
  DEFAULT_OVERLAY_BACKDROP,
  DEFAULT_OVERLAY_FONT_SCALE,
  DEFAULT_OVERLAY_OPACITY,
  DEFAULT_THEME,
} from "../../constants";
import { formatDuration } from "../../lib/activity";
import { chipsFrom, percentStyle, type Chip, type Point } from "../../lib/overlay";
import type {
  AppSettings,
  LiveUpdate,
  OcrResult,
  OverlaySession,
  Rect,
  ThemePref,
  TranslationResult,
} from "../../types";
import { OverlayToast } from "./OverlayToast";

import { SelectionStage } from "./SelectionStage";
import { TranslationRegion } from "./TranslationRegion";

function sameRect(a: Rect, b: Rect) {
  return (
    Math.abs(a.x - b.x) <= 1e-6 &&
    Math.abs(a.y - b.y) <= 1e-6 &&
    Math.abs(a.width - b.width) <= 1e-6 &&
    Math.abs(a.height - b.height) <= 1e-6
  );
}

export function Overlay() {
  const status = useWorkerStatus();
  const [session, setSession] = useState<OverlaySession | null>(null);
  const [selection, setSelection] = useState<Rect | null>(null);
  /** Region as seeded/last confirmed; a moved/resized selection stays pending until Confirm. */
  const [adjustBase, setAdjustBase] = useState<Rect | null>(null);
  const pendingRect =
    adjustBase && selection && !sameRect(selection, adjustBase) ? selection : null;
  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [chips, setChips] = useState<Chip[] | null>(null);
  const [busy, setBusy] = useState(false);
  /** Which pipeline phase `busy` currently is (one-shot OCR → translating). */
  const [stage, setStage] = useState<"ocr" | "translating" | "starting-live" | null>(null);
  const [error, setError] = useState("");
  const [liveActive, setLiveActive] = useState(false);
  /** User-paused live loop (Rust flag via set_live_paused); chips freeze. */
  const [paused, setPaused] = useState(false);
  const [latency, setLatency] = useState<number | null>(null);
  const [masked, setMasked] = useState(false);
  /** Select/copy mode: overlay leaves click-through so chips are selectable.
   *  Entered only via the overlay-controls pill (its own window — the
   *  click-through overlay can't host buttons itself); Esc/Done restores
   *  click-through immediately. */
  const [selectMode, setSelectModeState] = useState(false);
  const lastTextRef = useRef("");
  const [theme, setTheme] = useState<ThemePref>(DEFAULT_THEME);
  const [overlayBackdrop, setOverlayBackdrop] = useState(DEFAULT_OVERLAY_BACKDROP);
  useThemeSync(theme);

  useEffect(() => {
    const applySettings = (s: Partial<AppSettings>) => {
      if (s.theme === "light" || s.theme === "dark" || s.theme === "system") setTheme(s.theme);
      if (typeof s.overlayBackdrop === "boolean") setOverlayBackdrop(s.overlayBackdrop);
      const root = document.documentElement;
      root.style.setProperty(
        "--overlay-card-alpha",
        String(typeof s.overlayOpacity === "number" ? s.overlayOpacity : DEFAULT_OVERLAY_OPACITY),
      );
      root.style.setProperty(
        "--overlay-font-scale",
        String(typeof s.overlayFontScale === "number" ? s.overlayFontScale : DEFAULT_OVERLAY_FONT_SCALE),
      );
    };
    void invoke<AppSettings>("load_settings").then(applySettings).catch(() => {});
    let unlisten = () => {};
    void listen<AppSettings>("settings-changed", ({ payload }) => applySettings(payload)).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten();
  }, []);
  const liveRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const imageUrl = useMemo(
    () => (session ? `data:image/png;base64,${session.capture.imageBase64}` : ""),
    [session],
  );

  useEffect(() => {
    function apply(payload: OverlaySession) {
      setSession(payload);
      setDragStart(null);
      setChips(null);
      setBusy(false);
      setStage(null);
      setError("");
      setLatency(null);
      setSelectModeState(false);
      void emit("select-mode-changed", false).catch(() => {});
      // Every overlay-start is a fresh picking phase; live is engaged by beginLive.
      // Seeding the rect must not skip the selection stage in live mode.
      liveRef.current = false;
      setLiveActive(false);
      setPaused(false);
      // A committed rect is also seeded on one-shot: reselecting starts from the
      // previous region so it can be resized instead of redrawn from scratch.
      const seeded = payload.rect
        ? {
            x: payload.rect.x / payload.capture.width,
            y: payload.rect.y / payload.capture.height,
            width: payload.rect.width / payload.capture.width,
            height: payload.rect.height / payload.capture.height,
          }
        : null;
      setSelection(seeded);
      setAdjustBase(seeded);
    }
    let dispose = () => {};
    listen<OverlaySession>("overlay-start", ({ payload }) => apply(payload)).then((fn) => {
      dispose = fn;
    });
    // The window may still be loading when the event fires; state is the fallback.
    invoke<OverlaySession | null>("get_session").then((current) => {
      if (current) apply(current);
    });
    return () => dispose();
  }, []);

  /** Single source of truth for select mode: flips native click-through via
   *  Rust and reports back so the toolbar toggle stays in sync. */
  function setOverlaySelectMode(enabled: boolean) {
    setSelectModeState(enabled);
    void invoke("set_overlay_interactive", { interactive: enabled }).catch(() => {});
    void emit("select-mode-changed", enabled).catch(() => {});
  }

  // Controls-pill toggle (the overlay itself is click-through, so it can't
  // host the entry button) + publish joined chip text for its Copy-all.
  useEffect(() => {
    let dispose = () => {};
    listen<boolean>("set-select-mode", ({ payload }) => {
      if (payload && !chipsRef.current) return;
      setOverlaySelectMode(payload);
    }).then((fn) => {
      dispose = fn;
    });
    return () => dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handler reads refs/state via closure reset below
  }, []);

  const chipsRef = useRef(chips);
  chipsRef.current = chips;

  useEffect(() => {
    const text = chips ? chips.map((chip) => chip.text).join("\n") : "";
    if (text !== lastTextRef.current) {
      lastTextRef.current = text;
      void emit("translation-text", text).catch(() => {});
    }
    if (!chips && selectMode) {
      setSelectModeState(false);
      void emit("select-mode-changed", false).catch(() => {});
    }
  }, [chips, selectMode]);

  // Controls pill: top-center status+Stop bar while live (the overlay toast
  // window is click-through, so buttons must live in this separate window);
  // under the region with Select/Copy for one-shot. Reposition only when the
  // mode/region/session changes — live chips churn every frame, so key on
  // those, not on `chips` identity.
  const controlsWinRef = useRef<Window | null>(null);
  const controlsKeyRef = useRef("");
  const controlsModeRef = useRef("");
  const controlsMode = liveActive ? "live" : chips ? "chips" : null;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      controlsWinRef.current ??= await Window.getByLabel("overlay-controls").catch(() => null);
      const win = controlsWinRef.current;
      if (!win || cancelled) return;
      if (!session || !controlsMode || (controlsMode === "chips" && !selection)) {
        controlsKeyRef.current = "";
        await win.hide().catch(() => {});
        return;
      }
      const { capture } = session;
      const key =
        controlsMode === "live"
          ? `live:${capture.monitorX},${capture.monitorY},${capture.width}`
          : `chips:${capture.monitorX},${capture.monitorY},${capture.width},${capture.height},${selection!.x},${selection!.y},${selection!.width},${selection!.height}`;
      if (controlsKeyRef.current === key) return;
      controlsKeyRef.current = key;
      const scale = await win.scaleFactor().catch(() => 1);
      const w = Math.round((controlsMode === "live" ? 600 : 264) * scale);
      const h = Math.round(40 * scale);
      if (controlsModeRef.current !== controlsMode) {
        controlsModeRef.current = controlsMode;
        await win.setSize(new PhysicalSize(w, h)).catch(() => {});
      }
      let x: number;
      let y: number;
      if (controlsMode === "live") {
        x = capture.monitorX + Math.round((capture.width - w) / 2);
        y = capture.monitorY + Math.round(12 * scale);
      } else {
        const cx = capture.monitorX + (selection!.x + selection!.width / 2) * capture.width;
        const below = selection!.y + selection!.height > 0.88;
        const rawY = below
          ? capture.monitorY + selection!.y * capture.height - h - 10
          : capture.monitorY + (selection!.y + selection!.height) * capture.height + 10;
        x = Math.max(capture.monitorX + 8, Math.min(capture.monitorX + capture.width - w - 8, Math.round(cx - w / 2)));
        y = Math.max(capture.monitorY + 8, Math.min(capture.monitorY + capture.height - h - 8, Math.round(rawY)));
      }
      await win.setPosition(new PhysicalPosition(x, y)).catch(() => {});
      if (!cancelled) await win.show().catch(() => {});
    })();
    return () => {
      cancelled = true;
    };
  }, [session, chips, selection, liveActive, controlsMode]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (pendingRect) {
        if (event.key === "Enter") confirmAdjust();
        else if (event.key === "Escape") cancelAdjust();
        return;
      }
      // First Esc only exits select mode (back to click-through); the next
      // Esc ends the overlay as before.
      if (event.key === "Escape" && selectMode) {
        setOverlaySelectMode(false);
        return;
      }
      if (event.key === "Escape") void invoke("end_overlay", { hide: true });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- confirm/cancel read the same closure state listed here
  }, [pendingRect, selection, adjustBase, session, busy, selectMode]);

  useEffect(() => {
    let unlisteners: (() => void)[] = [];
    Promise.all([
      listen<LiveUpdate>("live-update", ({ payload }) => {
        if (!liveRef.current) return;
        setError("");
        setLatency(payload.latencyMs);
        setChips(chipsFrom(payload.recognized, payload.translated));
      }),
      listen<string>("live-error", ({ payload }) => {
        if (liveRef.current) setError(payload);
      }),
      // Controls pill toggles the Rust pause flag and reports it back here
      // so the status text/payload stay in sync.
      listen<boolean>("set-live-paused", ({ payload }) => setPaused(payload)),
      listen("live-stopped", () => setPaused(false)),
      // The fallback monitor capture includes our own windows. Hide the whole
      // document (Vite's error overlay lives outside #root), not just .overlay.
      listen("capture-mask", () => {
        setMasked(true);
        document.body.style.visibility = "hidden";
      }),
      listen("capture-unmask", () => {
        setMasked(false);
        document.body.style.visibility = "";
      }),
    ]).then((fns) => {
      unlisteners = fns;
    });
    return () => unlisteners.forEach((fn) => fn());
  }, []);

  function pointerPosition(event: ReactPointerEvent): Point {
    const bounds = stageRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    };
  }

  function startSelection(event: ReactPointerEvent) {
    if (!session || busy) return;
    // Inside the committed box, react-rnd owns the gesture (move / handle resize).
    if ((event.target as HTMLElement).closest(".selection-box")) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const point = pointerPosition(event);
    setAdjustBase(null);
    setDragStart(point);
    setSelection({ x: point.x, y: point.y, width: 0, height: 0 });
    setError("");
  }

  function moveSelection(event: ReactPointerEvent) {
    if (!dragStart) return;
    const point = pointerPosition(event);
    setSelection({
      x: Math.min(dragStart.x, point.x),
      y: Math.min(dragStart.y, point.y),
      width: Math.abs(point.x - dragStart.x),
      height: Math.abs(point.y - dragStart.y),
    });
  }

  function endSelection(event: ReactPointerEvent) {
    if (!dragStart || !session) return;
    const point = pointerPosition(event);
    const rect = {
      x: Math.min(dragStart.x, point.x),
      y: Math.min(dragStart.y, point.y),
      width: Math.abs(point.x - dragStart.x),
      height: Math.abs(point.y - dragStart.y),
    };
    setDragStart(null);
    setSelection(rect);
    void (session.live ? beginLive(rect) : beginOneShot(rect));
  }

  function confirmAdjust() {
    if (!selection || busy || !session) return;
    void (session.live ? beginLive(selection) : beginOneShot(selection));
  }

  function cancelAdjust() {
    if (!adjustBase) return;
    setSelection(adjustBase);
    setError("");
  }

  function cropFor(rect: Rect): Rect {
    const { capture } = session!;
    return {
      x: Math.round(rect.x * capture.width),
      y: Math.round(rect.y * capture.height),
      width: Math.max(1, Math.round(rect.width * capture.width)),
      height: Math.max(1, Math.round(rect.height * capture.height)),
    };
  }

  async function beginLive(rect: Rect) {
    if (rect.width < 0.005 || rect.height < 0.005) {
      setError("Drag over the text to translate first.");
      return;
    }
    setBusy(true);
    setStage("starting-live");
    setError("");
    try {
      await invoke("start_live", { rect: cropFor(rect) });
      liveRef.current = true;
      setLiveActive(true);
      setPaused(false);
      setChips(null);
      setLatency(null);
      setSession((current) => (current ? { ...current, live: true } : current));
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
    setStage(null);
  }

  async function beginOneShot(rect: Rect) {
    if (rect.width < 0.005 || rect.height < 0.005) {
      setError("Drag over the text to translate first.");
      return;
    }
    setBusy(true);
    setStage("ocr");
    setError("");
    try {
      const { sourceLanguage, targetLanguage, translationConfig } = session!;
      const recognized = await invoke<OcrResult>("run_ocr", {
        rect: cropFor(rect),
        sourceLanguage,
      });
      if (recognized.blocks.length === 0) {
        setError("No text detected. Drag over a larger region or change the source language.");
      } else {
        setStage("translating");
        const translated = await invoke<TranslationResult>("run_translation", {
          blocks: recognized.blocks,
          sourceLanguage,
          targetLanguage,
          translationConfig,
        });
        setChips(chipsFrom(recognized, translated));
        await invoke("end_overlay", { hide: false, rect: cropFor(rect) });
      }
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
    setStage(null);
  }

  const ocrBusy = status?.ocr.status === "busy";
  const trBusy = status?.translation.status === "busy";
  const workerBusy = ocrBusy || trBusy;
  const busyKey = stage
    ? stage
    : liveActive
      ? ocrBusy
        ? "live-ocr"
        : trBusy
          ? "live-translating"
          : null
      : null;
  const { elapsedMs } = useBusyElapsed(busyKey);
  const elapsed = elapsedMs != null ? ` · ${formatDuration(elapsedMs)}` : "";
  const stageLabel =
    stage === "ocr"
      ? `Recognizing text…${status?.ocr.detail ? ` · ${status.ocr.detail}` : ""}`
      : stage === "translating"
        ? `Translating…${status?.translation.detail ? ` · ${status.translation.detail}` : ""}`
        : stage === "starting-live"
          ? "Starting live capture…"
          : "";
  const livePhase = ocrBusy
    ? `recognizing · ${status?.ocr.detail ?? ""}`
    : trBusy
      ? `translating · ${status?.translation.detail ?? ""}`
      : "";
  const phase = [status?.ocr.detail, status?.translation.detail].filter(Boolean).join(" · ");
  const toastPrimary = error
    ? error
    : busy
      ? stageLabel || phase || "Working…"
      : liveActive
        ? paused
          ? "Paused"
          : livePhase
            ? `Live · ${livePhase}`
            : "Live translating"
        : pendingRect
          ? "Region adjusted"
          : selection && !dragStart
            ? "Region selected"
            : "Drag over text to translate";
  const toastMeta = !error && busy
    ? elapsed.replace(/^ · /, "")
    : !error && liveActive
      ? [
          latency !== null ? `${(latency / 1000).toFixed(2)}s` : "",
          chips ? `${chips.length} block${chips.length === 1 ? "" : "s"}` : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : "";
  const toastHint = error
    ? undefined
    : busy
      ? "Esc to stop"
      : liveActive
        ? "Toolbar to stop"
        : pendingRect
          ? "Enter to confirm · Esc to revert"
          : selection && !dragStart
            ? "Drag to move or resize"
            : "Esc to cancel";
  const overlayStatus = error
    ? "error"
    : busy
      ? "busy"
      : liveActive
        ? "live"
        : chips
          ? "ready"
          : "warming";
  const statusLabel = error
    ? "Error"
    : stage === "ocr"
      ? "Recognizing"
      : stage === "translating"
        ? "Translating"
        : stage === "starting-live"
          ? "Starting live"
          : busy
            ? "Working"
            : liveActive
              ? "Live"
              : "Translated";

  // Live status text rides to the clickable controls pill (top-center);
  // the click-through toast is suppressed while live to avoid a duplicate.
  useEffect(() => {
    if (!liveActive) return;
    void emitTo("overlay-controls", "live-status", {
      text: toastPrimary,
      meta: toastMeta,
      state: overlayStatus,
      busy: busy || workerBusy,
      paused,
    }).catch(() => {});
  }, [liveActive, toastPrimary, toastMeta, overlayStatus, busy, workerBusy, paused]);

  return (
    <div
      className={`overlay${selectMode ? " select-mode" : ""}`}
      lang={session?.targetLanguage || undefined}
      data-status={overlayStatus}
      style={{ visibility: masked ? "hidden" : "visible" }}
    >
      {session && !chips && !liveActive && (
        <SelectionStage
          stageRef={stageRef}
          imageUrl={imageUrl}
          selection={selection}
          adjusting={!dragStart}
          onStart={startSelection}
          onMove={moveSelection}
          onEnd={endSelection}
          onCancel={() => setDragStart(null)}
          onPreview={(rect) => {
            setSelection(rect);
            setError("");
          }}
          onAdjustEnd={setSelection}
          showActions={!!pendingRect}
          onConfirm={confirmAdjust}
          onCancelAdjust={cancelAdjust}
        />
      )}

      {session && selection && !dragStart && (chips || busy || liveActive) && (
        <div
          className={`overlay-region region-frame${liveActive ? " region-frame-live" : ""}`}
          style={percentStyle(selection)}
        />
      )}

      {session && !session.live && chips && selection && (
        <TranslationRegion
          selection={selection}
          imageUrl={imageUrl}
          live={false}
          chips={chips}
          backdrop={overlayBackdrop}
          sourceLanguage={session.sourceLanguage}
          targetLanguage={session.targetLanguage}
          latency={latency}
          statusLabel={statusLabel}
          selectable={selectMode}
        />
      )}

      {session && liveActive && chips && selection && (
        <TranslationRegion
          selection={selection}
          imageUrl={imageUrl}
          live
          chips={chips}
          backdrop={overlayBackdrop}
          sourceLanguage={session.sourceLanguage}
          targetLanguage={session.targetLanguage}
          latency={latency}
          statusLabel={statusLabel}
          selectable={selectMode}
        />
      )}

      {!liveActive && (busy || error || !chips) && (
        <OverlayToast
          text={toastPrimary}
          meta={toastMeta}
          hint={toastHint}
          state={overlayStatus}
          busy={busy || (liveActive && workerBusy)}
          live={liveActive}
        />
      )}
    </div>
  );
}
