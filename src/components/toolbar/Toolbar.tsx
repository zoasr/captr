import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { DEFAULT_TRANSLATION_CONFIG } from "../../constants";
import { useWorkerStatus } from "../../hooks/useWorkerStatus";
import type { AppSettings, InstalledPackage, OverlaySession, TranslationConfig } from "../../types";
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
  const [translationConfig, setTranslationConfig] = useState(DEFAULT_TRANSLATION_CONFIG);
  const [installed, setInstalled] = useState<InstalledPackage[]>([]);
  const [packagesLoaded, setPackagesLoaded] = useState(false);
  const [installBusy, setInstallBusy] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const {
    collapsed,
    dock,
    peekOpen,
    optionsOpen,
    setHover,
    setPeek,
    toggleCollapse,
    toggleOptions,
    expandFromPeek,
    dockForSelection,
  } = useToolbarPanel();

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
      const settings: AppSettings = { sourceLanguage: source, targetLanguage: target, liveMode, translationConfig };
      void invoke("save_settings", { settings }).catch((e) => setError(String(e)));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [source, target, liveMode, translationConfig, settingsLoaded]);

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
    Promise.all([
      listen("live-started", () => setLive(true)),
      listen("live-stopped", () => setLive(false)),
      listen<string>("live-error", ({ payload }) => setError(payload)),
    ]).then((fns) => {
      unlisteners = fns;
    });
    invoke<OverlaySession | null>("get_session")
      .then((current) => setLive(Boolean(current?.live)))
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

  async function selectArea() {
    setBusy(true);
    setError("");
    await dockForSelection();
    try {
      await invoke("start_selection", {
        sourceLanguage: source,
        targetLanguage: target,
        translationConfig,
        live: liveMode,
      });
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  }

  async function clear() {
    setError("");
    try {
      await invoke("end_overlay", { hide: true });
    } catch (e) {
      setError(String(e));
    }
  }

  const showFull = !collapsed && (dock === "none" || peekOpen || optionsOpen);
  const showPill = collapsed && (dock === "none" || peekOpen || optionsOpen);
  const showPeek = dock !== "none" && !peekOpen && !optionsOpen;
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
    needsLocalInstall,
    installBusy,
    captureLabel,
    clearLabel,
    primaryDisabled,
    onPrimary: primaryAction,
    onClear: () => void clear(),
  };

  return (
    <div
      className="relative h-full w-full cursor-grab touch-none select-none active:cursor-grabbing"
      data-status={panelStatus}
      data-tauri-drag-region="deep"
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
              onCollapse={() => void toggleCollapse()}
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
                className="absolute bottom-[40px] left-2 z-20 w-max max-w-[calc(100%-16px)] rounded-[10px] border border-brand/30 bg-[#14243a]/95 px-2.5 py-1.5 text-[10px] text-[#d6e6ff] shadow-lg backdrop-blur-xl"
              >
                {notice}
              </motion.div>
            )}
            {error && (
              <motion.div
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                className="absolute bottom-[40px] left-2 z-20 w-max max-w-[calc(100%-16px)] rounded-[10px] border border-danger/40 bg-[#451a1a]/95 px-2.5 py-1.5 text-[10px] text-[#fecaca] shadow-lg backdrop-blur-xl"
              >
                {error}
              </motion.div>
            )}
          </FullPanel>
        )}

        {showPill && (
          <PillPanel key="pill" {...shared} onExpand={() => void toggleCollapse()} />
        )}

        {showPeek && (
          <PeekPanel
            key="peek"
            source={source}
            target={target}
            live={live}
            onExpand={() => void expandFromPeek()}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
