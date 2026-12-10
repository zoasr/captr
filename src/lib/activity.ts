import type { InstallProgress, WorkerStatus } from "../types";

export type PanelTone = "ready" | "busy" | "install" | "live" | "error" | "warming";

export type ActivityKind =
  | "error"
  | "installing"
  | "selecting"
  | "ocr-busy"
  | "translating-busy"
  | "both-busy"
  | "worker-error"
  | "starting"
  | "warming"
  | "cold"
  | "checking-service"
  | "service-unavailable"
  | "no-target"
  | "needs-install"
  | "loading-models"
  | "live-idle"
  | "ready";

export type ActivityInput = {
  status: WorkerStatus | null;
  live: boolean;
  hasTarget: boolean;
  ready: boolean;
  serviceState: "checking" | "ready" | "unavailable" | "idle";
  needsLocalInstall: boolean;
  installing: boolean;
  /** Pre-formatted install label (StatusToasts.installProgressLabel). */
  installDetail?: string;
  installProgress?: InstallProgress | null;
  /** Region picker opening (Toolbar `busy`). */
  selecting: boolean;
  /** Sticky local error (Toolbar `error`), "" when none. */
  error: string;
  liveLatencyMs?: number | null;
  liveBlocks?: number | null;
  sourceLanguage?: string;
  targetLanguage?: string;
  providerLabel?: string;
};

export type Activity = {
  kind: ActivityKind;
  /** Maps onto the `[data-status]` accent tokens in island.css. */
  tone: PanelTone;
  label: string;
  /** Row-2 detail lines (StatusPanel fuses them to at most two rows). */
  detailLines: string[];
  /** Which worker(s) are spinning; `generic` for non-worker waits. */
  spinner: "ocr" | "translation" | "both" | "generic" | null;
  busy: boolean;
  /** Stable key for the elapsed clock; changes reset the phase timer. */
  busyKey: string | null;
  showDetail: boolean;
  ariaLabel: string;
};

export function formatDuration(ms: number): string {
  if (ms < 0) return "0.0s";
  if (ms < 60_000) {
    const s = ms / 1000;
    return `${s < 10 ? s.toFixed(1) : Math.round(s)}s`;
  }
  const totalSec = Math.round(ms / 1000);
  return `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, "0")}`;
}

const pair = (src?: string, dst?: string) => (src && dst ? `${src} → ${dst}` : undefined);

export function deriveActivity(input: ActivityInput): Activity {
  const { status } = input;
  const ocr = status?.ocr;
  const tr = status?.translation;
  const ocrBusy = ocr?.status === "busy";
  const trBusy = tr?.status === "busy";
  const workerBusy = ocrBusy || trBusy;
  const ocrErr = ocr?.status === "error" ? ocr.detail : "";
  const trErr = tr?.status === "error" ? tr.detail : "";
  const langPair = pair(input.sourceLanguage, input.targetLanguage);
  const liveFrame =
    input.live && input.liveLatencyMs != null
      ? `last frame ${formatDuration(input.liveLatencyMs)}${input.liveBlocks != null ? ` · ${input.liveBlocks} block${input.liveBlocks === 1 ? "" : "s"}` : ""}`
      : undefined;
  const workerLines = [ocr?.detail, tr?.detail].filter(Boolean) as string[];
  const make = (a: Omit<Activity, "ariaLabel">): Activity => ({
    ...a,
    ariaLabel: [a.label, ...a.detailLines].filter(Boolean).join(". "),
  });

  if (input.error) {
    return make({
      kind: "error", tone: "error", label: "Error",
      detailLines: [input.error, ...[ocrErr, trErr].filter(Boolean)],
      spinner: workerBusy ? (ocrBusy && trBusy ? "both" : ocrBusy ? "ocr" : "translation") : null,
      busy: workerBusy, busyKey: workerBusy ? `err-${ocrBusy ? "o" : ""}${trBusy ? "t" : ""}` : null,
      showDetail: true,
    });
  }

  if (input.installing) {
    return make({
      kind: "installing", tone: "install", label: "Installing local model",
      detailLines: [input.installDetail ?? "Preparing…", langPair ?? ""].filter(Boolean),
      spinner: "generic", busy: true, busyKey: "installing", showDetail: true,
    });
  }

  if (input.selecting) {
    return make({
      kind: "selecting", tone: "busy", label: "Opening selection…",
      detailLines: ["Capturing the screen and opening the region picker…", ...workerLines].filter(Boolean),
      spinner: "generic", busy: true, busyKey: "selecting", showDetail: true,
    });
  }

  if (workerBusy) {
    const both = ocrBusy && trBusy;
    const kind: ActivityKind = both ? "both-busy" : ocrBusy ? "ocr-busy" : "translating-busy";
    const label = input.live
      ? both ? "Live · working…" : ocrBusy ? "Live · recognizing…" : "Live · translating…"
      : both ? "Working…" : ocrBusy ? "Recognizing…" : "Translating…";
    return make({
      kind, tone: input.live ? "live" : "busy", label,
      detailLines: [ocrBusy ? ocr?.detail : "", trBusy ? tr?.detail : "", liveFrame, langPair].filter(Boolean) as string[],
      spinner: both ? "both" : ocrBusy ? "ocr" : "translation",
      busy: true, busyKey: `${input.live ? "live-" : ""}${both ? "both" : ocrBusy ? "ocr" : "tr"}`,
      showDetail: true,
    });
  }

  if (ocrErr || trErr) {
    return make({
      kind: "worker-error", tone: "error",
      label: ocrErr && trErr ? "OCR + translation error" : ocrErr ? "OCR error" : "Translation error",
      detailLines: [ocrErr, trErr].filter(Boolean),
      spinner: null, busy: false, busyKey: null, showDetail: true,
    });
  }

  const warmingKind: ActivityKind | null =
    ocr?.status === "cold" || tr?.status === "cold" ? "cold"
    : ocr?.status === "starting" || tr?.status === "starting" ? "starting"
    : ocr?.status === "warming" || tr?.status === "warming" ? "warming"
    : !status ? "warming" : null;
  if (warmingKind) {
    const label = warmingKind === "cold" ? "Worker restarting…" : warmingKind === "starting" ? "Starting workers…" : "Warming up…";
    return make({
      kind: warmingKind, tone: "warming", label,
      detailLines: [
        ocr ? `OCR: ${ocr.detail}` : "OCR: connecting…",
        tr ? `Translation: ${tr.detail}` : "Translation: connecting…",
      ],
      spinner: "generic", busy: true, busyKey: warmingKind, showDetail: true,
    });
  }

  if (input.serviceState === "checking") {
    return make({
      kind: "checking-service", tone: "warming", label: "Checking service…",
      detailLines: [input.providerLabel ? `Probing ${input.providerLabel}…` : "Probing provider endpoint…"],
      spinner: "generic", busy: true, busyKey: "checking", showDetail: true,
    });
  }

  if (input.serviceState === "unavailable") {
    return make({
      kind: "service-unavailable", tone: "error", label: "Service unavailable",
      detailLines: [input.providerLabel ? `${input.providerLabel} unreachable — check endpoint, key and network.` : "Provider unreachable — check endpoint, key and network."],
      spinner: null, busy: false, busyKey: null, showDetail: true,
    });
  }

  if (!input.hasTarget) {
    return make({
      kind: "no-target", tone: "warming", label: "Select target language",
      detailLines: [], spinner: null, busy: false, busyKey: null, showDetail: false,
    });
  }

  if (input.needsLocalInstall) {
    return make({
      kind: "needs-install", tone: "install", label: langPair ? `Install ${langPair}` : "Install local model",
      detailLines: ["No local translation package for this pair yet."],
      spinner: null, busy: false, busyKey: null, showDetail: true,
    });
  }

  if (!input.ready) {
    return make({
      kind: "loading-models", tone: "warming", label: "Loading models…",
      detailLines: [langPair ? `Preparing ${langPair}…` : "Preparing workers…", ...workerLines].filter(Boolean),
      spinner: "generic", busy: true, busyKey: "loading", showDetail: true,
    });
  }

  if (input.live) {
    return make({
      kind: "live-idle", tone: "live", label: "Live",
      detailLines: [liveFrame ?? "Watching region…", "Use Clear / Stop live in the toolbar to end."].filter(Boolean),
      spinner: null, busy: false, busyKey: null, showDetail: true,
    });
  }

  return make({
    kind: "ready", tone: "ready", label: "Ready",
    detailLines: [langPair, input.providerLabel && ocr?.status === "ready" && tr?.status === "ready" ? `${input.providerLabel} · workers ready` : ""].filter(Boolean) as string[],
    spinner: null, busy: false, busyKey: null, showDetail: false,
  });
}
