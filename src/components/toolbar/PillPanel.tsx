import { motion, useReducedMotion } from "motion/react";
import { MousePointerClick, Radio } from "lucide-react";
import { spring } from "@/lib/motion";
import { Button } from "@/components/ui/button";
import { ArrowIcon, ClearIcon, CropIcon, DownloadIcon, ExpandIcon, GripIcon } from "@/components/ui/Icons";
import { BlockSurface } from "@/components/ui/BlockSurface";
import { LanguageSelect, type LanguageOptionState } from "@/components/ui/LanguageSelect";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SpringButton } from "@/components/ui/SpringButton";

const MODES = [
  { value: "live", label: "Live", short: "Live", hint: "Re-translate region continuously", color: "var(--state-info)", Icon: Radio },
  { value: "once", label: "One-shot", short: "Once", hint: "Translate selected area once", color: "var(--color-island-faint)", Icon: MousePointerClick },
] as const;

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
  onDropdownOpenChange?: (open: boolean) => void;
  getSourceState?: (code: string) => LanguageOptionState;
  getTargetState?: (code: string) => LanguageOptionState;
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
  onDropdownOpenChange,
  getSourceState,
  getTargetState,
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
      className="island-surface block-backed absolute inset-x-0 top-0 flex h-12 cursor-grab touch-none items-center gap-1 px-2 active:cursor-grabbing"
    >
      <BlockSurface />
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
          compact
          stateFor={getSourceState}
          onOpenChange={onDropdownOpenChange}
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
          compact
          stateFor={getTargetState}
          onOpenChange={onDropdownOpenChange}
        />
        <Select
          items={MODES}
          value={liveMode ? "live" : "once"}
          onValueChange={(value) => onLiveModeChange(value === "live")}
          onOpenChange={onDropdownOpenChange}
        >
          <SelectTrigger
            aria-label="Mode"
            size="sm"
            className="h-7 w-[60px] shrink-0 rounded-[8px] border-white/10 bg-black/25 px-1.5 text-[10px] text-island-ink focus-visible:border-brand/60 focus-visible:ring-2 focus-visible:ring-brand/25 dark:bg-black/25 [&>svg]:hidden"
          >
            <SelectValue>
              {(value: string | null) => {
                const mode = MODES.find((m) => m.value === value) ?? MODES[0];
                const Icon = mode.Icon;
                return (
                  <>
                    <Icon className="size-3 shrink-0" style={{ color: mode.color }} aria-hidden="true" />
                    <span>{mode.short}</span>
                  </>
                );
              }}
            </SelectValue>
          </SelectTrigger>
          <SelectContent
            align="end"
            alignItemWithTrigger={false}
            className="w-max min-w-44 max-w-[calc(100vw-16px)] border border-white/10 bg-[var(--select-popup-fill)] text-island-ink shadow-lg backdrop-blur-xl [&_[data-slot=select-item]]:text-[11px]"
          >
            {MODES.map(({ value, label, hint, color, Icon }) => (
              <SelectItem key={value} value={value} className="py-1.5">
                <Icon className="size-3.5 shrink-0" style={{ color }} aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span className="truncate">{label}</span>
                  <span className="truncate text-[9px] font-normal text-island-faint">{hint}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
