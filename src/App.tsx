import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  currentMonitor,
  getCurrentWindow,
  PhysicalPosition,
  PhysicalSize,
} from "@tauri-apps/api/window";
import type {
  AppSettings,
  InstalledPackage,
  LiveUpdate,
  OcrResult,
  OverlaySession,
  Rect,
  TranslationConfig,
  TranslationResult,
  WorkerState,
  WorkerStatus,
} from "./types";

const LANGUAGES = [
  ["en", "English"],
  ["ja", "Japanese"],
  ["zh", "Chinese (Simplified)"],
  ["zh-cht", "Chinese (Traditional)"],
  ["ko", "Korean"],
  ["ar", "Arabic"],
  ["fr", "French"],
  ["de", "German"],
  ["es", "Spanish"],
  ["ru", "Russian"],
  ["it", "Italian"],
  ["pt", "Portuguese"],
  ["hi", "Hindi"],
  ["tr", "Turkish"],
] as const;

const DEFAULT_TRANSLATION_CONFIG: TranslationConfig = {
  provider: "local",
  endpoint: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4o-mini",
};

type Point = { x: number; y: number };
type Chip = {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  text: string;
};

const IS_OVERLAY = new URLSearchParams(window.location.search).get("window") === "overlay";

type Dock = "none" | "left" | "bottom" | "right" | "top";
type Shape = { width: number; height: number };

const DEFAULT_DOCK: Dock = "right";
const FULL: Shape = { width: 340, height: 128 };
const FULL_OPTIONS: Shape = { width: 340, height: 430 };
const PILL: Shape = { width: 300, height: 48 };
const PEEK_VERTICAL: Shape = { width: 40, height: 44 };
const PEEK_HORIZONTAL: Shape = { width: 160, height: 36 };
const MOTION_MS = 200;
const PEEK_LEAVE_MS = 160;
const EDGE_SNAP = 12;

function shapeFor(collapsed: boolean, dock: Dock, peekOpen: boolean, optionsOpen: boolean): Shape {
  if (dock !== "none" && !peekOpen) {
    return dock === "left" || dock === "right" ? PEEK_VERTICAL : PEEK_HORIZONTAL;
  }
  return collapsed ? PILL : optionsOpen ? FULL_OPTIONS : FULL;
}

function dockPosition(
  dock: Dock,
  shape: Shape,
  monitor: { position: { x: number; y: number }; size: { width: number; height: number }; scaleFactor: number },
): { x: number; y: number } {
  const width = Math.round(shape.width * monitor.scaleFactor);
  const height = Math.round(shape.height * monitor.scaleFactor);
  const { x, y } = monitor.position;
  const centerX = x + Math.round((monitor.size.width - width) / 2);
  const centerY = y + Math.round((monitor.size.height - height) / 2);
  if (dock === "left") return { x, y: centerY };
  if (dock === "right") return { x: x + monitor.size.width - width, y: centerY };
  if (dock === "top") return { x: centerX, y };
  if (dock === "bottom") return { x: centerX, y: y + monitor.size.height - height };
  return { x: centerX, y: centerY };
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

type Geometry = {
  position: { x: number; y: number };
  size: { width: number; height: number };
  scaleFactor: number;
};

function touchedEdge(pos: { x: number; y: number }, size: { width: number; height: number }, monitor: Geometry): Dock {
  const threshold = EDGE_SNAP * monitor.scaleFactor;
  const gaps: Record<Exclude<Dock, "none">, number> = {
    left: Math.max(0, pos.x - monitor.position.x),
    right: Math.max(0, monitor.position.x + monitor.size.width - (pos.x + size.width)),
    top: Math.max(0, pos.y - monitor.position.y),
    bottom: Math.max(0, monitor.position.y + monitor.size.height - (pos.y + size.height)),
  };
  const sides = (Object.keys(gaps) as Exclude<Dock, "none">[])
    .filter((side) => gaps[side] <= threshold)
    .sort((a, b) => gaps[a] - gaps[b]);
  return sides[0] ?? "none";
}

function useWorkerStatus() {
  const [status, setStatus] = useState<WorkerStatus | null>(null);
  useEffect(() => {
    let dispose = () => {};
    listen<WorkerStatus>("worker-status", ({ payload }) => setStatus(payload)).then((fn) => {
      dispose = fn;
    });
    invoke<WorkerStatus>("get_status").then(setStatus).catch(() => {});
    return () => dispose();
  }, []);
  return status;
}

function StatusChip({ label, state }: { label: string; state: WorkerState }) {
  const tone = ["ready"].includes(state.status)
    ? "ready"
    : ["error"].includes(state.status)
      ? "error"
      : ["cold", "starting"].includes(state.status)
        ? "cold"
        : "active";
  return (
    <span className={`state-chip ${tone}`} title={`${label}: ${state.detail}`}>
      <span className="state-dot" />
      {label}
      <span className="state-label">{state.status}</span>
    </span>
  );
}

function chipsFrom(recognized: OcrResult, translated: TranslationResult): Chip[] {
  const byId = new Map(
    translated.translations.map((item) => [item.blockId, item.translated]),
  );
  return recognized.blocks.flatMap((block) => {
    const text = byId.get(block.id);
    if (!text || !text.trim()) return [];
    const xs = block.polygon.map((point) => point[0]);
    const ys = block.polygon.map((point) => point[1]);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    return [
      {
        id: block.id,
        left: (minX / recognized.imageWidth) * 100,
        top: (minY / recognized.imageHeight) * 100,
        width: ((Math.max(...xs) - minX) / recognized.imageWidth) * 100,
        height: ((Math.max(...ys) - minY) / recognized.imageHeight) * 100,
        text,
      },
    ];
  });
}

function pixelsFromDataUrl(src: string): Promise<ImageData | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      resolve(context ? context.getImageData(0, 0, canvas.width, canvas.height) : null);
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

export default function App() {
  return IS_OVERLAY ? <Overlay /> : <Toolbar />;
}

function SvgIcon({ children, size = 14 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function GripIcon() {
  return (
    <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true">
      {[3, 8, 13].map((y) => (
        <g key={y}>
          <circle cx="3" cy={y} r="1.15" />
          <circle cx="9" cy={y} r="1.15" />
        </g>
      ))}
    </svg>
  );
}

const CROP_ICON = (
  <>
    <path d="M4 8V5a1 1 0 0 1 1-1h3" />
    <path d="M16 4h3a1 1 0 0 1 1 1v3" />
    <path d="M20 16v3a1 1 0 0 1-1 1h-3" />
    <path d="M8 20H5a1 1 0 0 1-1-1v-3" />
    <circle cx="12" cy="12" r="3" />
  </>
);

const COLLAPSE_ICON = (
  <>
    <path d="M10 4v6H4" />
    <path d="m4 10 6-6" />
    <path d="M14 20v-6h6" />
    <path d="m20 14-6 6" />
  </>
);

const EXPAND_ICON = (
  <>
    <path d="M14 4h6v6" />
    <path d="m20 4-7 7" />
    <path d="M10 20H4v-6" />
    <path d="m4 20 7-7" />
  </>
);

const GEAR_ICON = (
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.12 2.12-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.02 1.56V21h-3v-.1a1.7 1.7 0 0 0-1.02-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06-2.12-2.12.06-.06A1.7 1.7 0 0 0 7.1 15a1.7 1.7 0 0 0-1.56-1.02H5.4v-3h.1A1.7 1.7 0 0 0 7.1 9.8a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.12-2.12.06.06a1.7 1.7 0 0 0 1.88.34A1.7 1.7 0 0 0 11.9 4.6V4.5h3v.1a1.7 1.7 0 0 0 1.02 1.56 1.7 1.7 0 0 0 1.88-.34l.06-.06 2.12 2.12-.06.06A1.7 1.7 0 0 0 19.4 9.8a1.7 1.7 0 0 0 1.56 1.02h.1v3h-.1a1.7 1.7 0 0 0-1.56 1.18Z" />
  </>
);

function LanguageSelect({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {placeholder && <option value="">{placeholder}</option>}
      {LANGUAGES.map(([code, name]) => (
        <option key={code} value={code}>
          {name}
        </option>
      ))}
    </select>
  );
}

function Toolbar() {
  const status = useWorkerStatus();
  const [source, setSource] = useState("en");
  const [target, setTarget] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [liveMode, setLiveMode] = useState(true);
  const [live, setLive] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [dock, setDock] = useState<Dock>("none");
  const [peekOpen, setPeekOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [translationConfig, setTranslationConfig] = useState(DEFAULT_TRANSLATION_CONFIG);
  const [installed, setInstalled] = useState<InstalledPackage[]>([]);
  const [installBusy, setInstallBusy] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const optionsRef = useRef(false);
  const collapsedRef = useRef(false);
  const dockRef = useRef<Dock>("none");
  const peekRef = useRef(false);
  const motionRef = useRef(0);
  const snapTimerRef = useRef<number | undefined>(undefined);
  const peekTimerRef = useRef<number | undefined>(undefined);

  async function applyPanel() {
    const generation = ++motionRef.current;
    const win = getCurrentWindow();
    const monitor = await currentMonitor();
    const scale = monitor?.scaleFactor ?? 1;
    const shape = shapeFor(collapsedRef.current, dockRef.current, peekRef.current, optionsRef.current);
    const fromSize = await win.innerSize();
    const fromPos = dockRef.current === "none" ? null : await win.outerPosition();
    const toWidth = Math.round(shape.width * scale);
    const toHeight = Math.round(shape.height * scale);
    const toPos = monitor && fromPos && dockRef.current !== "none"
      ? dockPosition(dockRef.current, shape, monitor)
      : null;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      void win.setSize(new PhysicalSize(toWidth, toHeight));
      if (toPos) void win.setPosition(new PhysicalPosition(toPos.x, toPos.y));
      return;
    }
    const started = performance.now();
    await new Promise<void>((resolve) => {
      const frame = async (now: number) => {
        if (generation !== motionRef.current) {
          resolve();
          return;
        }
        const progress = Math.min(1, (now - started) / MOTION_MS);
        const eased = easeOut(progress);
        const ops = [
          win.setSize(
            new PhysicalSize(
              Math.round(fromSize.width + (toWidth - fromSize.width) * eased),
              Math.round(fromSize.height + (toHeight - fromSize.height) * eased),
            ),
          ),
        ];
        if (toPos && fromPos) {
          ops.push(
            win.setPosition(
              new PhysicalPosition(
                Math.round(fromPos.x + (toPos.x - fromPos.x) * eased),
                Math.round(fromPos.y + (toPos.y - fromPos.y) * eased),
              ),
            ),
          );
        }
        await Promise.all(ops);
        if (generation !== motionRef.current) {
          resolve();
          return;
        }
        if (progress < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    getCurrentWindow()
      .onMoved(({ payload }) => {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = window.setTimeout(async () => {
          if (disposed) return;
          const win = getCurrentWindow();
          const [monitor, size] = await Promise.all([currentMonitor(), win.outerSize()]);
          if (!monitor) return;
          const edge = touchedEdge(payload, size, monitor);
          if (edge === dockRef.current) return;
          window.clearTimeout(peekTimerRef.current);
          dockRef.current = edge;
          setDock(edge);
          peekRef.current = false;
          setPeekOpen(false);
          await applyPanel();
        }, 180);
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });
    return () => {
      disposed = true;
      window.clearTimeout(snapTimerRef.current);
      window.clearTimeout(peekTimerRef.current);
      unlisten?.();
    };
  }, []);

  function setPeek(next: boolean) {
    if (dockRef.current === "none" || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    window.clearTimeout(peekTimerRef.current);
    if (next) {
      if (peekRef.current) return;
      peekRef.current = true;
      setPeekOpen(true);
      void applyPanel();
      return;
    }
    if (!peekRef.current) return;
    peekTimerRef.current = window.setTimeout(() => {
      peekRef.current = false;
      setPeekOpen(false);
      void applyPanel();
    }, PEEK_LEAVE_MS);
  }

  async function toggleCollapse() {
    window.clearTimeout(peekTimerRef.current);
    collapsedRef.current = !collapsedRef.current;
    setCollapsed(collapsedRef.current);
    peekRef.current = false;
    setPeekOpen(false);
    optionsRef.current = false;
    setOptionsOpen(false);
    await applyPanel();
  }

  async function toggleOptions() {
    optionsRef.current = !optionsRef.current;
    setOptionsOpen(optionsRef.current);
    await applyPanel();
  }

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
      .catch(() => {});
  }, []);

  async function installPackage() {
    if (!target || installBusy) return;
    setInstallBusy(true);
    setError("");
    try {
      const message = await invoke<string>("install_translation_package", {
        sourceLanguage: source,
        targetLanguage: target,
      });
      setInstalled(await invoke<InstalledPackage[]>("list_translation_packages"));
      setError(message || "Local model installed.");
      await invoke("prepare", {
        sourceLanguage: source,
        targetLanguage: target,
        translationConfig,
      });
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
    if (dockRef.current === "none") {
      window.clearTimeout(peekTimerRef.current);
      dockRef.current = DEFAULT_DOCK;
      setDock(DEFAULT_DOCK);
      peekRef.current = false;
      setPeekOpen(false);
      await applyPanel();
    }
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

  const showFull = !collapsed && (dock === "none" || peekOpen);
  const showPill = collapsed && (dock === "none" || peekOpen);
  const showPeek = dock !== "none" && !peekOpen;
  const verticalPeek = dock === "left" || dock === "right";
  const captureLabel = busy
    ? "Capturing…"
    : !target
      ? "Select language"
      : ready
        ? live
          ? "New region"
          : "Select area"
        : "Loading models…";
  const clearLabel = live ? "Stop live" : "Clear";

  return (
    <div
      className="toolbar"
      data-tauri-drag-region="deep"
      onPointerEnter={() => setPeek(true)}
      onPointerLeave={() => setPeek(false)}
    >
      <div className={`panel-full${showFull ? "" : " is-hidden"}`} aria-hidden={!showFull}>
        <div className="panel-primary">
          <div className="lang-row">
            <span className="grip" title="Drag to move">
              <GripIcon />
            </span>
            <LanguageSelect label="Source language" value={source} onChange={setSource} />
            <span className="arrow">
              <SvgIcon size={13}>
                <path d="M4 12h15" />
                <path d="m13 6 6 6-6 6" />
              </SvgIcon>
            </span>
            <LanguageSelect label="Target language" value={target} onChange={setTarget} placeholder="Select…" />
            <button
              className="icon collapse"
              title="Collapse panel"
              aria-label="Collapse panel"
              onClick={() => void toggleCollapse()}
            >
              <SvgIcon>{COLLAPSE_ICON}</SvgIcon>
            </button>
          </div>
          <div className="action-row">
            <div className="mode-toggle" role="group" aria-label="Capture mode">
              <button
                type="button"
                className={liveMode ? "selected" : ""}
                aria-pressed={liveMode}
                onClick={() => setLiveMode(true)}
              >
                Live
              </button>
              <button
                type="button"
                className={!liveMode ? "selected" : ""}
                aria-pressed={!liveMode}
                onClick={() => setLiveMode(false)}
              >
                Once
              </button>
            </div>
            <button
              type="button"
              className={`icon options${optionsOpen ? " selected" : ""}`}
              title="Translation options"
              aria-label="Translation options"
              aria-pressed={optionsOpen}
              onClick={() => void toggleOptions()}
            >
              <SvgIcon>{GEAR_ICON}</SvgIcon>
            </button>
            <button className="primary" onClick={selectArea} disabled={busy || !ready}>
              <SvgIcon>{CROP_ICON}</SvgIcon>
              {captureLabel}
            </button>
            <button className="icon clear" title={clearLabel} aria-label={clearLabel} onClick={clear}>
              <SvgIcon>
                {live ? (
                  <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />
                ) : (
                  <>
                    <path d="M18 6 6 18" />
                    <path d="m6 6 12 12" />
                  </>
                )}
              </SvgIcon>
            </button>
          </div>
        </div>
        <div className={`panel-options${optionsOpen ? "" : " is-hidden"}`} aria-hidden={!optionsOpen}>
          <label className="options-field">
            <span>Translation provider</span>
            <select
              value={translationConfig.provider}
              onChange={(e) => {
                const provider = e.target.value as TranslationConfig["provider"];
                updateConfig({
                  provider,
                  endpoint: provider === "libretranslate"
                    ? "https://translate.argosopentech.com"
                    : provider === "openai"
                      ? DEFAULT_TRANSLATION_CONFIG.endpoint
                      : translationConfig.endpoint,
                });
              }}
            >
              <option value="local">Local models</option>
              <option value="openai">OpenAI-compatible</option>
              <option value="libretranslate">LibreTranslate</option>
            </select>
          </label>
          {translationConfig.provider !== "local" && (
            <>
              <label className="options-field">
                <span>Endpoint</span>
                <input
                  type="text"
                  value={translationConfig.endpoint}
                  placeholder={translationConfig.provider === "openai" ? "https://api.openai.com/v1" : "https://translate.argosopentech.com"}
                  onChange={(e) => updateConfig({ endpoint: e.target.value })}
                />
              </label>
              {translationConfig.provider === "openai" && (
                <label className="options-field">
                  <span>Model</span>
                  <input
                    type="text"
                    value={translationConfig.model}
                    placeholder="gpt-4o-mini"
                    onChange={(e) => updateConfig({ model: e.target.value })}
                  />
                </label>
              )}
              <label className="options-field">
                <span>API key</span>
                <input
                  type="password"
                  value={translationConfig.apiKey}
                  placeholder="Optional for public servers"
                  autoComplete="off"
                  onChange={(e) => updateConfig({ apiKey: e.target.value })}
                />
              </label>
              <span className="options-note">Saved on this device; API key is stored in the system keychain.</span>
            </>
          )}
          {translationConfig.provider === "local" && (
            <>
              <button className="options-install" onClick={() => void installPackage()} disabled={!target || installBusy}>
                {installBusy ? "Installing…" : `Install ${source} → ${target || "target"}`}
              </button>
              <div className="installed-list">
                <span className="installed-title">Installed</span>
                {installed.length === 0 ? (
                  <span className="installed-empty">No local language packages</span>
                ) : (
                  installed.map((pkg) => (
                    <span className="installed-chip" key={`${pkg.sourceLanguage}-${pkg.targetLanguage}`}>
                      {pkg.sourceLanguage} → {pkg.targetLanguage}
                    </span>
                  ))
                )}
              </div>
            </>
          )}
        </div>
        <div className="panel-secondary">
          <span className={`live-indicator${live ? " on" : ""}`}>
            <span className="live-dot" />
            {live ? "Live" : "Standby"}
          </span>
          {status ? (
            <span className="state-group">
              <StatusChip label="OCR" state={status.ocr} />
              <StatusChip label="TR" state={status.translation} />
            </span>
          ) : (
            <span className="state-group muted">Warming up…</span>
          )}
        </div>
        {error && <div className="toolbar-error">{error}</div>}
      </div>

      <div className={`panel-pill${showPill ? " is-visible" : ""}`} aria-hidden={!showPill}>
        <LanguageSelect label="Source language" value={source} onChange={setSource} />
        <span className="arrow">
          <SvgIcon size={12}>
            <path d="M4 12h15" />
            <path d="m13 6 6 6-6 6" />
          </SvgIcon>
        </span>
        <LanguageSelect label="Target language" value={target} onChange={setTarget} placeholder="Select…" />
        <select
          aria-label="Mode"
          className="mode-select"
          value={liveMode ? "live" : "once"}
          onChange={(e) => setLiveMode(e.target.value === "live")}
        >
          <option value="live">Live</option>
          <option value="once">One-shot</option>
        </select>
        <button
          className="primary"
          title={captureLabel}
          aria-label={captureLabel}
          onClick={selectArea}
          disabled={busy || !ready}
        >
          <SvgIcon>{CROP_ICON}</SvgIcon>
        </button>
        <button className="ghost" title={clearLabel} aria-label={clearLabel} onClick={clear}>
          <SvgIcon>
            {live ? (
              <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />
            ) : (
              <>
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </>
            )}
          </SvgIcon>
        </button>
        <button
          className="icon"
          title="Expand panel"
          aria-label="Expand panel"
          onClick={() => void toggleCollapse()}
        >
          <SvgIcon>{EXPAND_ICON}</SvgIcon>
        </button>
        <span className={`collapsed-dot${live ? " live" : ""}`} />
      </div>

      <div
        className={`panel-peek${showPeek ? " is-visible" : ""}${verticalPeek ? " vertical" : ""}`}
        aria-hidden={!showPeek}
      >
        <span className="peek-grip">
          <GripIcon />
        </span>
        <span className={`collapsed-dot${live ? " live" : ""}`} />
      </div>
    </div>
  );
}

function linear(channel: number) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function contrastRatio(a: number[], b: number[]) {
  const y = (rgb: number[]) => 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const [high, low] = [y(a), y(b)].sort((left, right) => right - left);
  return (high + 0.05) / (low + 0.05);
}

function Overlay() {
  const status = useWorkerStatus();
  const [session, setSession] = useState<OverlaySession | null>(null);
  const [selection, setSelection] = useState<Rect | null>(null);
  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [chips, setChips] = useState<Chip[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [liveActive, setLiveActive] = useState(false);
  const [latency, setLatency] = useState<number | null>(null);
  const liveRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef<(HTMLDivElement | null)[]>([]);
  const plateRefs = useRef<(HTMLDivElement | null)[]>([]);

  const imageUrl = useMemo(
    () => (session ? `data:image/png;base64,${session.capture.imageBase64}` : ""),
    [session],
  );

  // Captured pixels are the only ground truth for the ink under each gloss.
  const [capturePixels, setCapturePixels] = useState<ImageData | null>(null);
  const [livePixels, setLivePixels] = useState<ImageData | null>(null);
  useEffect(() => {
    if (!session) {
      setCapturePixels(null);
      setLivePixels(null);
      return;
    }
    let cancelled = false;
    void pixelsFromDataUrl(imageUrl).then((pixels) => {
      if (!cancelled) setCapturePixels(pixels);
    });
    return () => {
      cancelled = true;
    };
  }, [session, imageUrl]);

  // Each plate is the average colour of the pixels it covers, nudged away from its ink
  // until the pair clears 7:1. On paper it is the paper; on media it is a subtitle bar.
  const plateTones = useMemo(() => {
    const pixels = liveActive ? livePixels : capturePixels;
    if (!chips || !selection || !pixels) return [];
    const { width, height, data } = pixels;
    return chips.map((chip) => {
      // One-shot samples the full capture; live samples the fresh per-frame crop.
      const inCrop = liveActive;
      const x = Math.round(
        ((inCrop ? 0 : selection.x) + (chip.left / 100) * (inCrop ? 1 : selection.width)) * width,
      );
      const y = Math.round(
        ((inCrop ? 0 : selection.y) +
          ((chip.top + chip.height * 0.12) / 100) * (inCrop ? 1 : selection.height)) *
          height,
      );
      if (x >= width || y >= height) return { plate: "#101216", ink: "#f7f4ec" };
      const sampleWidth = Math.min(
        Math.max(1, Math.round((chip.width / 100) * (inCrop ? 1 : selection.width) * width)),
        width - x,
      );
      const sampleHeight = Math.min(
        Math.max(1, Math.round(((chip.height * 0.76) / 100) * (inCrop ? 1 : selection.height) * height)),
        height - y,
      );
      // The median of the pixels, not the mean: the source glyphs must not tint the plate.
      const histogram = [
        new Uint32Array(256),
        new Uint32Array(256),
        new Uint32Array(256),
      ];
      let count = 0;
      for (let row = 0; row < sampleHeight; row += 2) {
        for (let column = 0; column < sampleWidth; column += 2) {
          const index = ((y + row) * width + x + column) * 4;
          histogram[0][data[index]] += 1;
          histogram[1][data[index + 1]] += 1;
          histogram[2][data[index + 2]] += 1;
          count += 1;
        }
      }
      const median = (bins: Uint32Array) => {
        let seen = 0;
        for (let value = 0; value < 256; value += 1) {
          seen += bins[value];
          if (seen * 2 >= count) return value;
        }
        return 0;
      };
      const surface = [median(histogram[0]), median(histogram[1]), median(histogram[2])];
      const luminance = 0.2126 * surface[0] + 0.7152 * surface[1] + 0.0722 * surface[2];
      const light = luminance > 150;
      // Light surfaces stay exactly as sampled (invisible); dark and mid tones are pushed
      // toward black for light ink. Either way the pair is pushed until it clears 7:1.
      const target = light ? 255 : 0;
      const ink = light ? [16, 18, 22] : [247, 244, 236];
      let amount = light ? 0 : 0.5;
      let plate = surface.map((channel) => Math.round(channel + (target - channel) * amount));
      while (amount < 0.9 && contrastRatio(plate, ink) < 7) {
        amount = Math.min(0.9, amount + 0.08);
        plate = surface.map((channel) => Math.round(channel + (target - channel) * amount));
      }
      return {
        plate: `rgb(${plate[0]}, ${plate[1]}, ${plate[2]})`,
        ink: light ? "#101216" : "#f7f4ec",
      };
    });
  }, [capturePixels, chips, liveActive, livePixels, selection]);

  // Status text floats over the top of the screen, so it borrows its tone from there.
  const lightToast = useMemo(() => {
    if (!capturePixels) return false;
    const { width, height, data } = capturePixels;
    const dpr = window.devicePixelRatio || 1;
    const x = Math.round(width / 2 - 260 * dpr);
    const y = Math.round(6 * dpr);
    const sampleWidth = Math.min(Math.round(520 * dpr), width);
    const sampleHeight = Math.min(Math.round(40 * dpr), height);
    let luminance = 0;
    let count = 0;
    for (let row = 0; row < sampleHeight; row += 2) {
      for (let column = 0; column < sampleWidth; column += 2) {
        const px = x + column;
        const py = y + row;
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        const index = (py * width + px) * 4;
        luminance += 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
        count += 1;
      }
    }
    return count > 0 && luminance / count > 150;
  }, [capturePixels]);

  useEffect(() => {
    function apply(payload: OverlaySession) {
      setSession(payload);
      setDragStart(null);
      setChips(null);
      setBusy(false);
      setError("");
      setLatency(null);
      liveRef.current = Boolean(payload.live && payload.rect);
      setLiveActive(liveRef.current);
      setSelection(
        payload.rect && payload.live
          ? {
              x: payload.rect.x / payload.capture.width,
              y: payload.rect.y / payload.capture.height,
              width: payload.rect.width / payload.capture.width,
              height: payload.rect.height / payload.capture.height,
            }
          : null,
      );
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

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") void invoke("end_overlay", { hide: true });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    let unlisteners: (() => void)[] = [];
    Promise.all([
      listen<LiveUpdate>("live-update", ({ payload }) => {
        if (!liveRef.current) return;
        setError("");
        setLatency(payload.latencyMs);
        setChips(chipsFrom(payload.recognized, payload.translated));
        void pixelsFromDataUrl(`data:image/png;base64,${payload.imageBase64}`).then((pixels) => {
          if (liveRef.current) setLivePixels(pixels);
        });
      }),
      listen<string>("live-error", ({ payload }) => {
        if (liveRef.current) setError(payload);
      }),
    ]).then((fns) => {
      unlisteners = fns;
    });
    return () => unlisteners.forEach((fn) => fn());
  }, []);

  // Fit each translation into its source box. 11px is the legibility floor; anything
  // still taller stays anchored to its own line and is clipped by the region instead
  // of cascading down over the next paragraph.
  useLayoutEffect(() => {
    const region = regionRef.current;
    if (!chips || !region) return;
    const regionHeight = region.clientHeight;
    if (!regionHeight) return;
    chips.forEach((chip, index) => {
      const element = chipRefs.current[index];
      if (!element) return;
      element.style.fontSize = "";
      const boxHeight = (chip.height / 100) * regionHeight;
      let size = parseFloat(getComputedStyle(element).fontSize);
      while (size > 11 && element.getBoundingClientRect().height > boxHeight + 1) {
        size = Math.max(11, size - 1);
        element.style.fontSize = `${size}px`;
      }
    });
    // Plate height follows the settled text line, so the ink never leaves its layer.
    chips.forEach((_, index) => {
      const element = chipRefs.current[index];
      const plate = plateRefs.current[index];
      if (element && plate) plate.style.height = `${element.offsetHeight}px`;
    });
  }, [chips, plateTones]);

  function pointerPosition(event: React.PointerEvent): Point {
    const bounds = stageRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    };
  }

  function startSelection(event: React.PointerEvent) {
    if (!session || busy) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const point = pointerPosition(event);
    setDragStart(point);
    setSelection({ x: point.x, y: point.y, width: 0, height: 0 });
    setError("");
  }

  function moveSelection(event: React.PointerEvent) {
    if (!dragStart) return;
    const point = pointerPosition(event);
    setSelection({
      x: Math.min(dragStart.x, point.x),
      y: Math.min(dragStart.y, point.y),
      width: Math.abs(point.x - dragStart.x),
      height: Math.abs(point.y - dragStart.y),
    });
  }

  function endSelection(event: React.PointerEvent) {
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
    setError("");
    try {
      await invoke("start_live", { rect: cropFor(rect) });
      liveRef.current = true;
      setLiveActive(true);
      setChips(null);
      setLatency(null);
      setSession((current) => (current ? { ...current, live: true } : current));
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  }

  async function beginOneShot(rect: Rect) {
    if (rect.width < 0.005 || rect.height < 0.005) {
      setError("Drag over the text to translate first.");
      return;
    }
    setBusy(true);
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
        const translated = await invoke<TranslationResult>("run_translation", {
          blocks: recognized.blocks,
          sourceLanguage,
          targetLanguage,
          translationConfig,
        });
        setChips(chipsFrom(recognized, translated));
        await invoke("end_overlay", { hide: false });
      }
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  }

  const plateElements = (chips ?? []).map((chip, index) => (
    <div
      className="translation-plate"
      key={index}
      ref={(element) => {
        plateRefs.current[index] = element;
      }}
      style={
        {
          left: `${chip.left}%`,
          top: `${chip.top}%`,
          width: `${chip.width}%`,
          "--box-h": `${chip.height}cqh`,
          "--i": index,
          "--plate": plateTones[index]?.plate,
        } as CSSProperties
      }
    />
  ));
  const chipElements = (chips ?? []).map((chip, index) => (
    <div
      className="translation-chip"
      key={index}
      dir="auto"
      ref={(element) => {
        chipRefs.current[index] = element;
      }}
      style={
        {
          left: `${chip.left}%`,
          top: `${chip.top}%`,
          width: `${chip.width}%`,
          "--box-h": `${chip.height}cqh`,
          "--i": index,
          "--ink": plateTones[index]?.ink,
        } as CSSProperties
      }
    >
      {chip.text}
    </div>
  ));
  const plateLayer = <div className="plate-layer">{plateElements}</div>;
  const textLayer = <div className="text-layer">{chipElements}</div>;

  const phase = [status?.ocr.detail, status?.translation.detail].filter(Boolean).join(" · ");
  const toastText =
    error ||
    (busy
      ? phase || "Working…"
      : liveActive
        ? `Live${latency !== null ? ` · ${(latency / 1000).toFixed(2)}s` : ""} · toolbar to stop`
        : "Drag over the text · Esc to cancel");
  const regionStyle = selection
    ? {
        left: `${selection.x * 100}%`,
        top: `${selection.y * 100}%`,
        width: `${selection.width * 100}%`,
        height: `${selection.height * 100}%`,
      }
    : undefined;

  return (
    <div className="overlay" lang={session?.targetLanguage || undefined}>
      {session && !chips && !liveActive && (
        <div
          className="overlay-stage"
          ref={stageRef}
          onPointerDown={startSelection}
          onPointerMove={moveSelection}
          onPointerUp={endSelection}
          onPointerCancel={() => setDragStart(null)}
        >
          <img className="stage-capture" src={imageUrl} alt="" draggable={false} />
          {selection && (
            <div
              className="selection"
              style={{
                left: `${selection.x * 100}%`,
                top: `${selection.y * 100}%`,
                width: `${selection.width * 100}%`,
                height: `${selection.height * 100}%`,
              }}
            />
          )}
        </div>
      )}

      {session && selection && !dragStart && (chips || busy || liveActive) && (
        <div className="overlay-region region-frame" style={regionStyle} />
      )}

      {session && !session.live && chips && selection && (
        <div className="overlay-region" ref={regionRef} style={regionStyle}>
          <div className="region-clip">
            <img
              className="region-capture"
              src={imageUrl}
              alt=""
              draggable={false}
              style={{
                width: `${100 / selection.width}%`,
                height: `${100 / selection.height}%`,
                left: `${(-selection.x / selection.width) * 100}%`,
                top: `${(-selection.y / selection.height) * 100}%`,
              }}
            />
          </div>
          {plateLayer}
          {textLayer}
        </div>
      )}

      {session && liveActive && chips && selection && (
        <div className="overlay-region live-region" ref={regionRef} style={regionStyle}>
          {plateLayer}
          {textLayer}
        </div>
      )}

      {(busy || error || !chips || liveActive) && (
        <div
          className={`overlay-toast${error ? " error-toast" : ""}${lightToast ? " on-light" : ""}`}
        >
          {toastText}
        </div>
      )}
    </div>
  );
}
