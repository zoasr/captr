import { LoaderCircle, MousePointerClick, Radio } from "lucide-react";
import { dockPreviewBlobStyle, panelMotionClass, panelOpenClass, usePresence } from "@/lib/motion";
import type { Dock } from "@/lib/geometry";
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
  open: boolean;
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
  /** Worker/local activity: trailing dot becomes a spinner while busy. */
  activityBusy?: boolean;
  activityLabel?: string;
  onDropdownOpenChange?: (open: boolean) => void;
  getSourceState?: (code: string) => LanguageOptionState;
  getTargetState?: (code: string) => LanguageOptionState;
  /** First active dock-preview edge while dragging (blob morphs to the
   *  docked rail shape flush to this edge). */
  dockPreviewEdge?: Dock;
};

export function PillPanel({
  open,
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
  activityBusy,
  activityLabel,
  onDropdownOpenChange,
  getSourceState,
  getTargetState,
  dockPreviewEdge,
}: Props) {
  const { mounted, entered } = usePresence(open);
  if (!mounted) return null;
  return (
    <div
      data-open={entered ? true : undefined}
      className={`${panelMotionClass} ${panelOpenClass} scale-95 data-open:scale-100 island-surface block-backed absolute inset-x-0 top-0 flex h-12 items-center gap-1 px-2 group-data-[dragging=true]:[&>*:not(.drag-blob)]:pointer-events-none group-data-[dragging=true]:[&>*:not(.drag-blob)]:opacity-0`}
    >
      <BlockSurface />
      {/* Drag blob at the grip (center 16×24); content fades out above. */}
      <span
        aria-hidden="true"
        style={{
          inset: "auto",
          left: 0,
          top: 2,
          width: 44,
          height: 44,
          borderRadius: "50%",
          ...dockPreviewBlobStyle(dockPreviewEdge),
        }}
        className="drag-blob block-surface pointer-events-none absolute opacity-0 scale-[0.6] transition-[opacity,scale,width,height,left,top,border-radius] duration-[var(--card-duration)] ease-[var(--card-spring-easing)] group-data-[dragging=true]:opacity-100 group-data-[dragging=true]:scale-100 group-data-[dragging=true]:animate-[drag-blob_1.8s_ease-in-out_infinite]"
      />
      <div className="relative flex min-w-0 flex-1 items-center gap-0.5 transition-[opacity] duration-200">
        <span
          data-drag-handle
          data-tauri-drag-region="deep"
          title="Drag to move"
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
            className="w-max min-w-44 max-w-[calc(100vw-16px)] border border-white/10 bg-[var(--select-popup-fill)] text-island-ink [&_[data-slot=select-item]]:text-[11px]"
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
        {installBusy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : needsLocalInstall ? <DownloadIcon /> : <CropIcon />}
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
        role="status"
        aria-label={activityLabel}
        title={activityLabel}
        className="flex size-4 shrink-0 items-center justify-center"
      >
        {activityBusy ? (
          <LoaderCircle className="size-4 animate-spin text-[var(--panel-accent)] motion-reduce:animate-none" aria-hidden="true" />
        ) : (
          <span className={`size-2 rounded-full ${live ? "bg-brand" : "bg-ready"}`} />
        )}
      </span>
    </div>
  );
}
