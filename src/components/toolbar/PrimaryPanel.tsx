import { useLayoutEffect, useRef, useState } from "react";
import { LoaderCircle, Pin, PinOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BlockSurface } from "@/components/ui/BlockSurface";
import {
  ArrowIcon,
  ClearIcon,
  CollapseIcon,
  CropIcon,
  DownloadIcon,
  GearIcon,
  GripIcon,
  ResizeIcon,
} from "@/components/ui/Icons";
import { LanguageSelect, type LanguageOptionState } from "@/components/ui/LanguageSelect";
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
  hasRegion: boolean;
  optionsOpen: boolean;
  needsLocalInstall: boolean;
  installBusy: boolean;
  captureLabel: string;
  clearLabel: string;
  primaryDisabled: boolean;
  onPrimary: () => void;
  onResize: () => void;
  onClear: () => void;
  onCollapse: () => void;
  /** Docked: show Pin/Unpin and Hide to edge. */
  docked: boolean;
  pinned?: boolean;
  onTogglePin?: () => void;
  onToggleOptions: () => void;
  onDropdownOpenChange?: (open: boolean) => void;
  getSourceState?: (code: string) => LanguageOptionState;
  getTargetState?: (code: string) => LanguageOptionState;
};

export function PrimaryPanel({
  source,
  target,
  onSourceChange,
  onTargetChange,
  liveMode,
  onLiveModeChange,
  live,
  hasRegion,
  optionsOpen,
  needsLocalInstall,
  installBusy,
  captureLabel,
  clearLabel,
  primaryDisabled,
  onPrimary,
  onResize,
  onClear,
  onCollapse,
  docked,
  pinned,
  onTogglePin,
  onToggleOptions,
  onDropdownOpenChange,
  getSourceState,
  getTargetState,
}: Props) {
  const modeGroupRef = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const root = modeGroupRef.current;
    if (!root) return;
    const measure = () => {
      const items = root.querySelectorAll<HTMLElement>("[data-slot='toggle-group-item']");
      const target = items[liveMode ? 0 : 1];
      if (target) setPill({ x: target.offsetLeft, y: target.offsetTop, w: target.offsetWidth, h: target.offsetHeight });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    root.querySelectorAll("[data-slot='toggle-group-item']").forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [liveMode]);

  return (
    <div className="island-surface block-backed relative z-10 flex h-[52px] shrink-0 items-center gap-1.5 px-2.5 transition-[opacity] duration-200">
      <BlockSurface />
      <span
        data-drag-handle
        data-tauri-drag-region="deep"
        title="Drag to move"
        aria-label="Drag to move"
        className="relative z-10 flex h-7 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-[5px] bg-[var(--control-bg-soft)] text-island-faint transition-colors hover:bg-[var(--control-bg-hover)] hover:text-island-ink group-data-[dragging=true]:bg-[var(--control-bg-hover)] group-data-[dragging=true]:text-island-ink active:cursor-grabbing [&_svg]:size-3.5"
      >
        <GripIcon />
      </span>
      <span className="status-tick relative z-10 h-4 w-0.5 shrink-0 rounded-full" aria-hidden="true" />
      {/* min-w floor: with a region active the Resize/Clear buttons join the
          row; without a floor the selects crush to an empty chevron. */}
      <div className="relative z-10 flex min-w-0 flex-1 items-center gap-1">
        <div className="min-w-[80px] flex-1">
          <LanguageSelect label="Source language" value={source} onChange={onSourceChange} compact stateFor={getSourceState} onOpenChange={onDropdownOpenChange} />
        </div>
        <span className="shrink-0 text-island-faint">
          <ArrowIcon size={12} />
        </span>
        <div className="min-w-[80px] flex-1">
          <LanguageSelect label="Target language" value={target} onChange={onTargetChange} placeholder="Select…" compact stateFor={getTargetState} onOpenChange={onDropdownOpenChange} />
        </div>
      </div>

      <div ref={modeGroupRef} className="relative z-10 w-fit shrink-0">
        <span
          aria-hidden="true"
          data-live={liveMode ? true : undefined}
          style={
            pill
              ? { transform: `translate(${pill.x}px, ${pill.y}px)`, width: pill.w, height: pill.h }
              : { opacity: 0 }
          }
          className="mode-pill segment-indicator absolute top-0 left-0 transition-[transform,width,height] duration-[var(--card-duration)] ease-[var(--card-spring-easing)]"
        />
        <ToggleGroup
          value={[liveMode ? "live" : "once"]}
          onValueChange={(values) => {
            if (values[0]) onLiveModeChange(values[0] === "live");
          }}
          aria-label="Capture mode"
          className="h-7 gap-0.5 rounded-[5px] border border-[var(--control-border)] bg-[var(--control-bg)] p-[2px]"
        >
          <ToggleGroupItem
            value="live"
            className="relative isolate h-[22px] min-w-[36px] rounded-[4px] px-1.5 text-[10px] aria-pressed:bg-transparent hover:bg-transparent data-[state=on]:text-[var(--panel-accent)]"
          >
            <span className="relative z-10">Live</span>
          </ToggleGroupItem>
          <ToggleGroupItem
            value="once"
            className="relative isolate h-[22px] min-w-[36px] rounded-[4px] px-1.5 text-[10px] aria-pressed:bg-transparent hover:bg-transparent data-[state=on]:text-[var(--panel-accent)]"
          >
            <span className="relative z-10">Once</span>
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      {/* Icon-only while a region is active: Resize/Clear join the row then,
          and the label would push the language selects off the panel. */}
      <SpringButton
        variant={needsLocalInstall ? "install" : "island"}
        size={hasRegion && !needsLocalInstall ? "icon" : "default"}
        className={`relative z-10 h-7 shrink-0 px-2.5 text-[11px] ${hasRegion && !needsLocalInstall ? "w-7" : "min-w-[84px] max-w-[116px]"}`}
        onClick={onPrimary}
        disabled={primaryDisabled}
        title={captureLabel}
        aria-label={captureLabel}
      >
        {installBusy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : needsLocalInstall ? <DownloadIcon /> : <CropIcon />}
        {!(hasRegion && !needsLocalInstall) && <span className="truncate">{captureLabel}</span>}
      </SpringButton>

      {hasRegion && (
        <>
          <SpringButton
            variant="icon"
            size="icon"
            className="relative z-10 size-7 shrink-0"
            title="Resize region"
            aria-label="Resize region"
            disabled={primaryDisabled}
            onClick={onResize}
          >
            <ResizeIcon />
          </SpringButton>
          <SpringButton
            variant="icon"
            size="icon"
            className="relative z-10 size-7 shrink-0"
            title={clearLabel}
            aria-label={clearLabel}
            onClick={onClear}
          >
            <ClearIcon live={live} />
          </SpringButton>
        </>
      )}

      <SpringButton
        variant="icon"
        size="icon"
        className={`relative z-10 size-7 shrink-0 ${optionsOpen ? "border-brand/60 bg-brand/15 text-brand" : ""}`}
        title="Translation options"
        aria-label="Translation options"
        aria-pressed={optionsOpen}
        onClick={onToggleOptions}
      >
        <GearIcon />
      </SpringButton>

      {docked && onTogglePin && (
        <Button
          variant="icon"
          size="icon"
          className={`relative z-10 size-7 shrink-0 ${pinned ? "border-brand/60 bg-brand/15 text-brand" : ""}`}
          title={pinned ? "Unpin from edge" : "Pin open"}
          aria-label={pinned ? "Unpin from edge" : "Pin open"}
          aria-pressed={pinned}
          onClick={onTogglePin}
        >
          {pinned ? <PinOff className="size-3.5" aria-hidden="true" /> : <Pin className="size-3.5" aria-hidden="true" />}
        </Button>
      )}

      <Button
        variant="icon"
        size="icon"
        className="relative z-10 size-7 shrink-0"
        title={docked ? "Hide to edge" : "Collapse panel"}
        aria-label={docked ? "Hide to edge" : "Collapse panel"}
        onClick={onCollapse}
      >
        <CollapseIcon />
      </Button>
    </div>
  );
}
