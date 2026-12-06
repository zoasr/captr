import {
  ArrowRight,
  ChevronDown,
  Crop,
  Download,
  Frame,
  GripVertical,
  Maximize2,
  Minimize2,
  Settings2,
  Square,
  X,
} from "lucide-react";

export function GripIcon() {
  return <GripVertical className="size-3" strokeWidth={2.5} />;
}

export function ArrowIcon({ size = 13 }: { size?: number }) {
  return <ArrowRight size={size} strokeWidth={2.4} />;
}

export function ChevronIcon() {
  return <ChevronDown className="size-3" strokeWidth={2.4} />;
}

export function CropIcon() {
  return <Crop className="size-3.5" strokeWidth={2.2} />;
}

export function DownloadIcon() {
  return <Download className="size-3.5" strokeWidth={2.2} />;
}

export function CollapseIcon() {
  return <Minimize2 className="size-3.5" strokeWidth={2.2} />;
}

export function ExpandIcon() {
  return <Maximize2 className="size-3.5" strokeWidth={2.2} />;
}

export function ResizeIcon() {
  return <Frame className="size-3.5" strokeWidth={2.2} />;
}

export function GearIcon() {
  return <Settings2 className="size-3.5" strokeWidth={2.2} />;
}

export function ClearIcon({ live }: { live: boolean }) {
  return live ? (
    <Square className="size-3 fill-current" strokeWidth={2} />
  ) : (
    <X className="size-3.5" strokeWidth={2.4} />
  );
}
