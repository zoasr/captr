import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { DEFAULT_SHORTCUT, DEFAULT_TRANSLATION_CONFIG } from "../../constants";
import { useWorkerStatus } from "../../hooks/useWorkerStatus";
import type { LanguageOptionState } from "@/components/ui/LanguageSelect";
import { PILL, type Dock } from "../../lib/geometry";
import type { AppSettings, InstalledPackage, OverlaySession, Rect, TranslationConfig } from "../../types";
import { FullPanel } from "./FullPanel";
import { OptionsPanel } from "./OptionsPanel";
import { PeekPanel } from "./PeekPanel";
import { PillPanel } from "./PillPanel";
import { PrimaryPanel } from "./PrimaryPanel";
import { StatusPanel } from "./StatusPanel";
import { StatusToasts } from "./StatusToasts";
import { useToolbarPanel } from "./useToolbarPanel";

export function Toolbar() {
  const status = useWorkerStatus();
  const [source, setSource] = useState("en");
  const [target, setTarget] = useState("");
  const [ready, setReady] = useState(false);
  /** Online provider reachability from the latest `prepare` probe. */
  const [serviceState, setServiceState] = useState<"checking" | "ready" | "unavailable" | "idle">("idle");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [liveMode, setLiveMode] = useState(true);
  const [live, setLive] = useState(false);
  const [hasRegion, setHasRegion] = useState(false);
  const [translationConfig, setTranslationConfig] = useState(DEFAULT_TRANSLATION_CONFIG);
  const [installed, setInstalled] = useState<InstalledPackage[]>([]);
  const [packagesLoaded, setPackagesLoaded] = useState(false);
  const [installBusy, setInstallBusy] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [savedDock, setSavedDock] = useState<Dock>("none");
  const [shortcut, setShortcut] = useState(DEFAULT_SHORTCUT);
  // Latest capture handler for the once-registered global-shortcut listener;
  // reassigned every render below so it never reads stale React state.
  const captureRef = useRef(() => {});

  const {
    collapsed,
    dock,
    dockPreview,
    peekOpen,
    optionsOpen,
    expanded,
    setDropdownOpen,
    setToastCount,
    setHover,
    holdPointer,
    setPeek,
    collapsePanel,
    expandFromPill,
    toggleOptions,
    expandFromPeek,
    dockForSelection,
  } = useToolbarPanel(savedDock);

  function updateConfig(patch: Partial<TranslationConfig>) {
    setTranslationConfig((current) => ({ ...current, ...patch }));
  }

  useEffect(() => {
    let cancelled = false;
    invoke<AppSettings>("load_settings")
      .then((saved) => {
        if (cancelled) return;
        setSource(saved.sourceLanguage || "en");
        setTarget(saved.targetLanguage);
        setLiveMode(saved.liveMode);
        setShortcut(saved.shortcut ?? DEFAULT_SHORTCUT);
        setSavedDock(saved.dock);
        setTranslationConfig({ ...DEFAULT_TRANSLATION_CONFIG, ...saved.translationConfig });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSettingsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!settingsLoaded) return;
    const timer = window.setTimeout(() => {
      const settings: AppSettings = {
        sourceLanguage: source,
        targetLanguage: target,
        liveMode,
        dock,
        translationConfig,
        shortcut,
      };
      void invoke("save_settings", { settings }).catch((e) => setError(String(e)));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [source, target, liveMode, dock, translationConfig, shortcut, settingsLoaded]);

  useEffect(() => {
    invoke<InstalledPackage[]>("list_translation_packages")
      .then(setInstalled)
      .catch(() => {})
      .finally(() => setPackagesLoaded(true));
  }, []);

  async function installPackage() {
    if (!target || installBusy) return;
    setInstallBusy(true);
    setError("");
    setNotice("");
    try {
      const message = await invoke<string>("install_translation_package", {
        sourceLanguage: source,
        targetLanguage: target,
      });
      setInstalled(await invoke<InstalledPackage[]>("list_translation_packages"));
      await invoke("prepare", {
        sourceLanguage: source,
        targetLanguage: target,
        translationConfig,
      });
      // `prepare` here does not re-run the language/config effect, so reflect
      // the successful warm-up ourselves or the button stays disabled.
      setReady(true);
      setNotice(message || `Local model installed: ${source} → ${target}.`);
    } catch (e) {
      setError(String(e));
    }
    setInstallBusy(false);
  }

  useEffect(() => {
    let unlisteners: (() => void)[] = [];
    // Resize/Clear only apply to a committed region; live-stopped fires on
    // one-shot commit (region kept) and on Esc/Clear (region dropped), so
    // re-read the session instead of guessing from the event alone.
    const refreshRegion = () =>
      invoke<OverlaySession | null>("get_session")
        .then((current) => setHasRegion(Boolean(current?.rect)))
        .catch(() => {});
    Promise.all([
      listen("live-started", () => {
        setLive(true);
        void refreshRegion();
      }),
      listen("live-stopped", () => {
        setLive(false);
        void refreshRegion();
      }),
      listen<string>("live-error", ({ payload }) => setError(payload)),
      // Global shortcut press (Rust emits this): route through the ref so the
      // handler always sees current language/ready/busy state.
      listen("capture-shortcut", () => captureRef.current()),
    ]).then((fns) => {
      unlisteners = fns;
    });
    invoke<OverlaySession | null>("get_session")
      .then((current) => {
        setLive(Boolean(current?.live));
        setHasRegion(Boolean(current?.rect));
      })
      .catch(() => {});
    return () => unlisteners.forEach((fn) => fn());
  }, []);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setError("");
    const online = translationConfig.provider !== "local";
    setServiceState(online && target ? "checking" : "idle");
    if (!target) return;
    // Online prepare probes the endpoint, so debounce it while the user is
    // still typing an endpoint/key; local warm-up starts immediately.
    const timer = window.setTimeout(
      () => {
        invoke("prepare", { sourceLanguage: source, targetLanguage: target, translationConfig })
          .then(() => {
            if (cancelled) return;
            setReady(true);
            setServiceState(online ? "ready" : "idle");
          })
          .catch((e) => {
            if (cancelled) return;
            setError(String(e));
            setServiceState(online ? "unavailable" : "idle");
          });
      },
      online ? 800 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [source, target, translationConfig]);

  // Reserve window space below the panel for the separate toast stack.
  useEffect(() => {
    setToastCount((error ? 1 : 0) + (notice ? 1 : 0));
  }, [error, notice, setToastCount]);

  async function selectArea(initialRect?: Rect | null) {
    setBusy(true);
    setError("");
    await dockForSelection();
    try {
      // Re-entering selection starts from the last committed region when one exists.
      const current =
        initialRect === undefined
          ? (await invoke<OverlaySession | null>("get_session").catch(() => null))?.rect ?? null
          : initialRect;
      await invoke("start_selection", {
        sourceLanguage: source,
        targetLanguage: target,
        translationConfig,
        live: liveMode,
        initialRect: current,
      });
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  }

  async function resizeRegion() {
    const session = await invoke<OverlaySession | null>("get_session").catch(() => null);
    if (!session?.rect) {
      setError("Translate a region first, then resize it.");
      return;
    }
    await selectArea(session.rect);
  }

  /** Register the new accelerator in Rust first; only persist (via the save
   *  effect) once registration succeeded, so state never claims a dead combo. */
  async function updateShortcut(next: string) {
    const normalized = await invoke<string>("set_capture_shortcut", { shortcut: next });
    setShortcut(normalized);
  }

  async function clear() {
    setError("");
    try {
      await invoke("end_overlay", { hide: true });
      setHasRegion(false);
    } catch (e) {
      setError(String(e));
    }
  }

  // Mid-drag dock indication: bars on the approached edge(s) + release label.
  const dockPreviewLabel = dockPreview.length
    ? `Release to dock ${[
        dockPreview.includes("top") ? "top" : dockPreview.includes("bottom") ? "bottom" : "",
        dockPreview.includes("left") ? "left" : dockPreview.includes("right") ? "right" : "",
      ]
        .filter(Boolean)
        .join("-")}`
    : "";
  const dockPreviewBars: Record<string, string> = {
    right: "inset-y-2 right-0 w-[3px]",
    left: "inset-y-2 left-0 w-[3px]",
    top: "inset-x-2 top-0 h-[3px]",
    bottom: "inset-x-2 bottom-0 h-[3px]",
  };

  // Docked: hovering reveals the full card; the rail is only the resting state.
  const showFull = optionsOpen || expanded || (dock === "none" ? !collapsed : peekOpen);
  const showPill = dock === "none" && collapsed;
  const showPeek = dock !== "none" && !expanded && !optionsOpen && !peekOpen;
  const needsLocalInstall =
    packagesLoaded &&
    translationConfig.provider === "local" &&
    Boolean(target) &&
    !installed.some((pkg) => pkg.sourceLanguage === source && pkg.targetLanguage === target);
  const captureLabel = busy
    ? "Capturing…"
    : installBusy
      ? "Installing…"
      : needsLocalInstall
        ? `Install ${source} → ${target}`
        : !target
          ? "Select language"
          : ready
            ? live
              ? "New region"
              : "Select area"
            : serviceState === "checking"
              ? "Checking service…"
              : serviceState === "unavailable"
                ? "Service unavailable"
                : "Loading models…";
  const primaryDisabled = busy || installBusy || (!ready && !needsLocalInstall);
  const primaryAction = () => void (needsLocalInstall ? installPackage() : selectArea());
  const clearLabel = live ? "Stop live" : "Clear";
  const regionActive = live || hasRegion;
  const panelStatus = error
    ? "error"
    : installBusy || busy
      ? "busy"
      : needsLocalInstall
        ? "install"
        : live
          ? "live"
          : ready && status?.ocr.status === "ready" && status?.translation.status === "ready"
            ? "ready"
            : "warming";

  // Global shortcut mirrors the primary button's gating (models ready, no
  // install pending); capture itself reuses `selectArea` unchanged.
  captureRef.current = () => {
    if (busy || installBusy || !ready || needsLocalInstall) return;
    void selectArea();
  };

  // Language availability in the current context: with a local provider a
  // language is only usable when an Argos package covering it is installed;
  // the target side additionally requires the exact source→target pair.
  const languageOptionState = (code: string, side: "source" | "target"): LanguageOptionState => {
    if (code === (side === "source" ? target : source)) return "same";
    if (translationConfig.provider !== "local" || !packagesLoaded) return "neutral";
    const usable =
      side === "source"
        ? installed.some((pkg) => pkg.sourceLanguage === code)
        : installed.some((pkg) => pkg.sourceLanguage === source && pkg.targetLanguage === code);
    return usable ? "ready" : "install";
  };
  const getSourceState = (code: string) => languageOptionState(code, "source");
  const getTargetState = (code: string) => languageOptionState(code, "target");

  const shared = {
    source,
    target,
    getSourceState,
    getTargetState,
    onSourceChange: setSource,
    onTargetChange: setTarget,
    liveMode,
    onLiveModeChange: setLiveMode,
    live,
    hasRegion: regionActive,
    needsLocalInstall,
    installBusy,
    captureLabel,
    clearLabel,
    primaryDisabled,
    onPrimary: primaryAction,
    onResize: () => void resizeRegion(),
    onClear: () => void clear(),
    onDropdownOpenChange: setDropdownOpen,
  };

  return (
    <div
      className="relative h-full w-full select-none"
      data-status={panelStatus}
      onPointerDownCapture={(event) => {
        // Select triggers/inputs open a popup that can swallow pointerup;
        // treating that as a held drag blocks peek for the whole 5s failsafe.
        if ((event.target as HTMLElement).closest("[data-slot='select-trigger'], input, textarea")) return;
        holdPointer();
      }}
      onPointerEnter={() => {
        setHover(true);
        setPeek(true);
      }}
      onPointerLeave={() => {
        setHover(false);
        setPeek(false);
      }}
    >
      <AnimatePresence initial={false}>
        {showFull && (
          <FullPanel key="full">
            <PrimaryPanel
              {...shared}
              optionsOpen={optionsOpen}
              onCollapse={() => void collapsePanel()}
              onToggleOptions={() => void toggleOptions()}
            />
            <AnimatePresence initial={false}>
              {optionsOpen && (
                <OptionsPanel
                  key="options"
                  config={translationConfig}
                  onConfigChange={updateConfig}
                  source={source}
                  target={target}
                  installed={installed}
                  installBusy={installBusy}
                  onInstall={() => void installPackage()}
                  onShortcutChange={(next) => updateShortcut(next)}
                  shortcut={shortcut}
                  onDropdownOpenChange={setDropdownOpen}
                  serviceState={serviceState}
                />
              )}
            </AnimatePresence>
            <StatusPanel live={live} status={status} />
            {/* Anchored to the panel's real bottom (below the hanging status
                slip), not the window bottom, so shape/grow slack can't push
                toasts away from the panel. */}
            <StatusToasts
              className="absolute inset-x-2 top-full mt-11"
              error={error}
              notice={notice}
              onDismissError={() => setError("")}
              onDismissNotice={() => setNotice("")}
            />
          </FullPanel>
        )}

        {showPill && <PillPanel key="pill" {...shared} onExpand={() => void expandFromPill()} />}

        {showPeek && (
          <PeekPanel
            key="peek"
            source={source}
            target={target}
            live={live}
            dock={dock}
            onExpand={() => void expandFromPeek()}
          />
        )}
      </AnimatePresence>

      {showPill && (
        <StatusToasts
          className="absolute inset-x-2"
          style={{ top: PILL.height + 6 }}
          error={error}
          notice={notice}
          onDismissError={() => setError("")}
          onDismissNotice={() => setNotice("")}
        />
      )}

      {dockPreview.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-30" aria-hidden="true">
          {dockPreview.map((edge) => (
            <span
              key={edge}
              className={`status-tick dock-preview-bar absolute rounded-full shadow-[0_0_14px_var(--panel-accent)] ${dockPreviewBars[edge]}`}
            />
          ))}
          <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-black/80 px-2.5 py-1 text-[10px] font-medium whitespace-nowrap text-white shadow-lg">
            {dockPreviewLabel}
          </span>
        </div>
      )}
    </div>
  );
}
