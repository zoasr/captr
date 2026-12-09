import { useLayoutEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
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
  /** Docked: collapse is disabled — moving the pointer away retracts to the tab. */
  docked: boolean;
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
  onToggleOptions,
  onDropdownOpenChange,
  getSourceState,
  getTargetState,
}: Props) {
  // Mode pill geometry, measured from the real toggle buttons (replaces
  // Motion's layoutId FLIP and the old hard-coded 48px offset). Layout
  // `offset*` values, not rects, so the panel's scale enter/exit
  // animation can't skew the measurement. Wrapper is the buttons'
  // offsetParent (relative, ToggleGroup itself stays static).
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
    <div className="island-surface block-backed relative z-10 flex h-[98px] shrink-0 flex-col justify-center gap-2 px-3 py-2 transition-[opacity] duration-200">
      <BlockSurface />
      <div className="relative flex h-7 items-center gap-1.5">
        <span
          data-drag-handle
          data-tauri-drag-region="deep"
          title="Drag to move"
          aria-label="Drag to move"
          className="flex h-7 w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-[8px] bg-white/[0.05] text-island-faint transition-colors hover:bg-white/[0.12] hover:text-island-ink active:cursor-grabbing [&_svg]:size-3.5"
        >
          <GripIcon />
        </span>
        <span className="status-tick h-4 w-0.5 shrink-0" aria-hidden="true" />
        <LanguageSelect label="Source language" value={source} onChange={onSourceChange} stateFor={getSourceState} onOpenChange={onDropdownOpenChange} />
        <span className="shrink-0 text-island-faint">
          <ArrowIcon />
        </span>
        <LanguageSelect label="Target language" value={target} onChange={onTargetChange} placeholder="Select…" stateFor={getTargetState} onOpenChange={onDropdownOpenChange} />
        <Button
          variant="icon"
          size="icon"
          className="size-7 disabled:pointer-events-auto"
          disabled={docked}
          title={docked ? "Docked — move pointer away to hide" : "Collapse panel"}
          aria-label={docked ? "Collapse panel (unavailable while docked)" : "Collapse panel"}
          onClick={onCollapse}
        >
          <CollapseIcon />
        </Button>
      </div>

      <div className="relative flex h-9 items-center gap-1.5">
        <div ref={modeGroupRef} className="relative w-fit">
          {/* Sliding mode indicator, positioned from measured button
              geometry above; paints under the (transparent-bg) items. */}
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
            className="h-8 gap-0.5 rounded-[10px] border border-white/10 bg-black/25 p-[3px]"
          >
            <ToggleGroupItem
              value="live"
              className="relative isolate h-[26px] min-w-[46px] rounded-[8px] px-2 text-[11px] aria-pressed:bg-transparent hover:bg-transparent data-[state=on]:text-[var(--panel-accent)]"
            >
              <span className="relative z-10">Live</span>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="once"
              className="relative isolate h-[26px] min-w-[46px] rounded-[8px] px-2 text-[11px] aria-pressed:bg-transparent hover:bg-transparent data-[state=on]:text-[var(--panel-accent)]"
            >
              <span className="relative z-10">Once</span>
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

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

        {hasRegion && (
          <SpringButton
            variant="icon"
            size="icon"
            className="size-8"
            title="Resize region"
            aria-label="Resize region"
            disabled={primaryDisabled}
            onClick={onResize}
          >
            <ResizeIcon />
          </SpringButton>
        )}

        <SpringButton
          variant={needsLocalInstall ? "install" : "island"}
          size="default"
          className="h-9 min-w-0 flex-1 px-2 text-[11px]"
          onClick={onPrimary}
          disabled={primaryDisabled}
          title={captureLabel}
        >
          {installBusy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : needsLocalInstall ? <DownloadIcon /> : <CropIcon />}
          <span className="truncate">{captureLabel}</span>
        </SpringButton>

        {hasRegion && (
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
        )}
      </div>
    </div>
  );
}
