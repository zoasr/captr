import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { GooSurface } from "@/components/ui/GooSurface";
import { percentStyle, type Chip } from "../../lib/overlay";
import type { Rect } from "../../types";

type Props = {
  selection: Rect;
  imageUrl: string;
  live: boolean;
  chips: Chip[];
  sourceLanguage: string;
  targetLanguage: string;
  latency: number | null;
  statusLabel: string;
};

/** Sileo cards positioned on their source boxes, with a dashed line back to the line. */
export function TranslationRegion({
  selection,
  imageUrl,
  live,
  chips,
  sourceLanguage,
  targetLanguage,
  latency,
  statusLabel,
}: Props) {
  const regionRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Fit each card into its source box. 11px is the legibility floor; anything
  // still taller stays anchored to its own line and is clipped by the region.
  useLayoutEffect(() => {
    const region = regionRef.current;
    if (!region) return;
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
  }, [chips]);

  return (
    <div
      className={`overlay-region${live ? " live-region" : ""}`}
      ref={regionRef}
      style={percentStyle(selection)}
    >
      {!live && (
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
      )}
      <div className="text-layer">
        {chips.map((chip, index) => (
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
              } as CSSProperties
            }
          >
            <GooSurface headerHeight={26} />
            {/*<span className="gloss-status">
              <span className="status-tick size-1.5 rounded-full" />
              {statusLabel}
            </span>
            <span className="gloss-label">
              {sourceLanguage} → {targetLanguage}
            </span>*/}
            <span className="gloss-text">{chip.text}</span>
            {/*<span className="gloss-meta">
              {live && latency !== null
                ? `${(latency / 1000).toFixed(2)}s`
                : `${Math.round(chip.confidence <= 1 ? chip.confidence * 100 : chip.confidence)}% match`}
            </span>
            <span className="gloss-dash" aria-hidden="true" />*/}
          </div>
        ))}
      </div>
    </div>
  );
}
