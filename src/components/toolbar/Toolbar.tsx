import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { DEFAULT_TRANSLATION_CONFIG } from "../../constants";
import { useWorkerStatus } from "../../hooks/useWorkerStatus";
import type { Dock } from "../../lib/geometry";
import type { AppSettings, InstalledPackage, OverlaySession, Rect, TranslationConfig } from "../../types";
import { FullPanel } from "./FullPanel";
import { OptionsPanel } from "./OptionsPanel";
import { PeekPanel } from "./PeekPanel";
import { PillPanel } from "./PillPanel";
import { PrimaryPanel } from "./PrimaryPanel";
import { StatusPanel } from "./StatusPanel";
import { useToolbarPanel } from "./useToolbarPanel";

export function Toolbar() {
  const status = useWorkerStatus();
  const [source, setSource] = useState("en");
  const [target, setTarget] = useState("");
  const [ready, setReady] = useState(false);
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

  const {
    collapsed,
    dock,
    dockPreview,
    peekOpen,
    optionsOpen,
    expanded,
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
      };
      void invoke("save_settings", { settings }).catch((e) => setError(String(e)));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [source, target, liveMode, dock, translationConfig, settingsLoaded]);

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
    if (!target) return;
    invoke("prepare", { sourceLanguage: source, targetLanguage: target, translationConfig })
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [source, target, translationConfig]);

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

  const shared = {
    source,
    target,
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
  };

  return (
    <div
      className="relative h-full w-full select-none"
      data-status={panelStatus}
      onPointerDownCapture={(event) => {
        // Native selects open an OS popup that can swallow pointerup; treating
        // that as a held drag blocks peek for the whole 5s failsafe window.
        if ((event.target as HTMLElement).closest("select, input, textarea")) return;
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
                />
              )}
            </AnimatePresence>
            <StatusPanel live={live} status={status} />
            {!error && notice && (
              <motion.div
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                className="absolute bottom-10 left-2 z-20 w-max max-w-[calc(100%-16px)] rounded-[10px] border border-brand/30 bg-[#14243a]/95 px-2.5 py-1.5 text-[10px] text-[#d6e6ff] shadow-lg backdrop-blur-xl"
              >
                {notice}
              </motion.div>
            )}
            {error && (
              <motion.div
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                className="absolute bottom-10 left-2 z-20 w-max max-w-[calc(100%-16px)] rounded-[10px] border border-danger/40 bg-[#451a1a]/95 px-2.5 py-1.5 text-[10px] text-[#fecaca] shadow-lg backdrop-blur-xl"
              >
                {error}
              </motion.div>
            )}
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
