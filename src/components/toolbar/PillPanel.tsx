import { motion, useReducedMotion } from "motion/react";
import { spring } from "@/lib/motion";
import { Button } from "@/components/ui/button";
import { ArrowIcon, ClearIcon, CropIcon, DownloadIcon, ExpandIcon, GripIcon } from "@/components/ui/Icons";
import { GooSurface } from "@/components/ui/GooSurface";
import { LanguageSelect } from "@/components/ui/LanguageSelect";
import { SpringButton } from "@/components/ui/SpringButton";

type Props = {
  source: string;
  target: string;
  onSourceChange: (value: string) => void;
  onTargetChange: (value: string) => void;
  liveMode: boolean;
  onLiveModeChange: (value: boolean) => void;
  live: boolean;
  hasRegion: boolean;
  needsLocalInstall: boolean;
  installBusy: boolean;
  captureLabel: string;
  clearLabel: string;
  primaryDisabled: boolean;
  onPrimary: () => void;
  onClear: () => void;
  onExpand: () => void;
};

export function PillPanel({
  source,
  target,
  onSourceChange,
  onTargetChange,
  liveMode,
  onLiveModeChange,
  live,
  hasRegion,
  needsLocalInstall,
  installBusy,
  captureLabel,
  clearLabel,
  primaryDisabled,
  onPrimary,
  onClear,
  onExpand,
}: Props) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.88, filter: "blur(5px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.92, filter: "blur(4px)" }}
      transition={reduce ? { duration: 0.08 } : spring}
      data-tauri-drag-region="deep"
      title="Drag to move"
      className="island-surface goo-backed absolute inset-0 flex cursor-grab touch-none items-center gap-1 px-2 active:cursor-grabbing"
    >
      <GooSurface headerHeight={48} />
      <div className="relative flex min-w-0 flex-1 items-center gap-0.5">
        <span
          aria-label="Drag to move"
          className="flex h-7 w-4 shrink-0 cursor-grab touch-none items-center justify-center gap-0.5 rounded-[8px] bg-white/[0.05] text-island-faint transition-colors hover:bg-white/[0.12] hover:text-island-ink active:cursor-grabbing"
        >
          <span className="status-tick h-3.5 w-0.5" aria-hidden="true" />
          <GripIcon />
        </span>
        <LanguageSelect
          label="Source language"
          value={source}
          onChange={onSourceChange}
          className="max-w-[66px]"
        />
        <span className="shrink-0 text-island-faint">
          <ArrowIcon size={12} />
        </span>
        <LanguageSelect
          label="Target language"
          value={target}
          onChange={onTargetChange}
          placeholder="Select…"
          className="max-w-[66px]"
        />
        <select
          aria-label="Mode"
          value={liveMode ? "live" : "once"}
          onChange={(e) => onLiveModeChange(e.target.value === "live")}
          className="h-7 w-[52px] shrink-0 rounded-[8px] border border-white/10 bg-black/25 px-1 text-[10px] text-island-ink outline-none focus:border-brand/60"
        >
          <option value="live">Live</option>
          <option value="once">One-shot</option>
        </select>
      </div>

      <SpringButton
        variant={needsLocalInstall ? "install" : "island"}
        size="icon"
        className="size-7"
        title={captureLabel}
        aria-label={captureLabel}
        onClick={onPrimary}
        disabled={primaryDisabled}
      >
        {needsLocalInstall || installBusy ? <DownloadIcon /> : <CropIcon />}
      </SpringButton>
      {hasRegion && (
        <Button variant="ghost" size="icon" className="size-7" title={clearLabel} aria-label={clearLabel} onClick={onClear}>
          <ClearIcon live={live} />
        </Button>
      )}
      <Button variant="icon" size="icon" className="size-7" title="Expand panel" aria-label="Expand panel" onClick={onExpand}>
        <ExpandIcon />
      </Button>
      <span
        className={`size-2 shrink-0 rounded-full ${live ? "bg-brand" : "bg-ready"}`}
      />
    </motion.div>
  );
}
