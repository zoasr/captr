import { motion, useReducedMotion } from "motion/react";
import { spring } from "@/lib/motion";
import { Button } from "@/components/ui/button";
import { GooSurface } from "@/components/ui/GooSurface";
import {
  ArrowIcon,
  ClearIcon,
  CollapseIcon,
  CropIcon,
  DownloadIcon,
  GearIcon,
  GripIcon,
} from "@/components/ui/Icons";
import { LanguageSelect } from "@/components/ui/LanguageSelect";
import { SpringButton } from "@/components/ui/SpringButton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type Props = {
  source: string;
  target: string;
  onSourceChange: (value: string) => void;
  onTargetChange: (value: string) => void;
  liveMode: boolean;
  onLiveModeChange: (value: boolean) => void;
  live: boolean;
  optionsOpen: boolean;
  needsLocalInstall: boolean;
  installBusy: boolean;
  captureLabel: string;
  clearLabel: string;
  primaryDisabled: boolean;
  onPrimary: () => void;
  onClear: () => void;
  onCollapse: () => void;
  onToggleOptions: () => void;
};

export function PrimaryPanel({
  source,
  target,
  onSourceChange,
  onTargetChange,
  liveMode,
  onLiveModeChange,
  live,
  optionsOpen,
  needsLocalInstall,
  installBusy,
  captureLabel,
  clearLabel,
  primaryDisabled,
  onPrimary,
  onClear,
  onCollapse,
  onToggleOptions,
}: Props) {
  const reduce = useReducedMotion();
  return (
    <div className="island-surface goo-backed relative z-10 flex h-[98px] shrink-0 flex-col justify-center gap-2 px-3 py-2">
      <GooSurface headerHeight={40} />
      <div className="relative flex h-7 items-center gap-1.5">
        <span className="flex shrink-0 cursor-grab items-center text-island-faint" title="Drag to move">
          <GripIcon />
        </span>
        <span className="status-tick h-4 w-0.5 shrink-0" aria-hidden="true" />
        <LanguageSelect label="Source language" value={source} onChange={onSourceChange} />
        <span className="shrink-0 text-island-faint">
          <ArrowIcon />
        </span>
        <LanguageSelect label="Target language" value={target} onChange={onTargetChange} placeholder="Select…" />
        <Button
          variant="icon"
          size="icon"
          className="size-7"
          title="Collapse panel"
          aria-label="Collapse panel"
          onClick={onCollapse}
        >
          <CollapseIcon />
        </Button>
      </div>

      <div className="relative flex h-9 items-center gap-1.5">
        <ToggleGroup
          value={[liveMode ? "live" : "once"]}
          onValueChange={(values) => {
            if (values[0]) onLiveModeChange(values[0] === "live");
          }}
          aria-label="Capture mode"
          className="h-8 gap-0.5 rounded-[10px] border border-white/10 bg-black/25 p-[3px]"
        >
          <ToggleGroupItem
            value="live"
            className="relative isolate h-[26px] min-w-[46px] rounded-[8px] px-2 text-[11px] aria-pressed:bg-transparent hover:bg-transparent data-[state=on]:text-[var(--panel-accent)]"
          >
            {liveMode && (
              <motion.span
                layoutId="mode-pill"
                transition={reduce ? { duration: 0 } : spring}
                className="segment-indicator absolute inset-0 -z-10"
              />
            )}
            <span className="relative z-10">Live</span>
          </ToggleGroupItem>
          <ToggleGroupItem
            value="once"
            className="relative isolate h-[26px] min-w-[46px] rounded-[8px] px-2 text-[11px] aria-pressed:bg-transparent hover:bg-transparent data-[state=on]:text-[var(--panel-accent)]"
          >
            {!liveMode && (
              <motion.span
                layoutId="mode-pill"
                transition={reduce ? { duration: 0 } : spring}
                className="segment-indicator absolute inset-0 -z-10"
              />
            )}
            <span className="relative z-10">Once</span>
          </ToggleGroupItem>
        </ToggleGroup>

        <SpringButton
          variant="icon"
          size="icon"
          className={`size-8 ${optionsOpen ? "border-brand/60 bg-brand/15 text-brand" : ""}`}
          title="Translation options"
          aria-label="Translation options"
          aria-pressed={optionsOpen}
          onClick={onToggleOptions}
        >
          <GearIcon />
        </SpringButton>

        <SpringButton
          variant={needsLocalInstall ? "install" : "island"}
          size="default"
          className="h-9 min-w-0 flex-1 px-2 text-[11px]"
          onClick={onPrimary}
          disabled={primaryDisabled}
          title={captureLabel}
        >
          {needsLocalInstall || installBusy ? <DownloadIcon /> : <CropIcon />}
          <span className="truncate">{captureLabel}</span>
        </SpringButton>

        <SpringButton
          variant="icon"
          size="icon"
          className="size-8"
          title={clearLabel}
          aria-label={clearLabel}
          onClick={onClear}
        >
          <ClearIcon live={live} />
        </SpringButton>
      </div>
    </div>
  );
}
