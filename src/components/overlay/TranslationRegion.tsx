import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Check, Copy } from "lucide-react";
import { BlockSurface } from "@/components/ui/BlockSurface";
import { copyText } from "../../lib/clipboard";
import { percentStyle, type Chip } from "../../lib/overlay";
import type { Rect } from "../../types";

type Props = {
  selection: Rect;
  imageUrl: string;
  live: boolean;
  chips: Chip[];
  backdrop?: boolean;
  sourceLanguage: string;
  targetLanguage: string;
  latency: number | null;
  statusLabel: string;
  /** Select/copy mode: chips take pointer events and show a per-chip copy button. */
  selectable?: boolean;
};

/** Sileo cards positioned on their source boxes, with a dashed line back to the line. */
export function TranslationRegion({
  selection,
  imageUrl,
  live,
  chips,
  backdrop,
  sourceLanguage,
  targetLanguage,
  latency,
  statusLabel,
  selectable,
}: Props) {
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  const chipRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Size each card to its own text and center it in the source box. Forcing the
  // card to fill a merged multi-line box left a huge empty surface with the text
  // pinned to the top, which is what read as "crooked". Only shrink when the
  // translation genuinely overflows the source box.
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
      while (size > 11 && element.getBoundingClientRect().height > boxHeight) {
        size = Math.max(11, size - 1);
        element.style.fontSize = `${size}px`;
      }
      const textHeight = element.getBoundingClientRect().height;
      const centeredTop = regionHeight * (chip.top / 100) + Math.max(0, (boxHeight - textHeight) / 2);
      element.style.top = `${centeredTop}px`;
    });
  }, [chips]);

  return (
    <div
      className={`overlay-region${live ? " live-region" : ""}${live && backdrop ? " live-backdrop" : ""}`}
      ref={regionRef}
      style={percentStyle(selection)}
    >
      {/* Live stays see-through: OCR reads the target window directly, so painting
          a captured frame here would only freeze the real screen behind the cards. */}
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
                width: `${chip.width}%`,
                "--box-h": `${chip.height}cqh`,
                "--i": index,
              } as CSSProperties
            }
          >
            <BlockSurface />
            {/*<span className="gloss-status">
              <span className="status-tick size-1.5 rounded-full" />
              {statusLabel}
            </span>
            <span className="gloss-label">
              {sourceLanguage} → {targetLanguage}
            </span>*/}
            <span className="gloss-text">{chip.text}</span>
            {selectable && (
              <button
                type="button"
                className="chip-copy"
                aria-label={copiedIndex === index ? "Copied" : "Copy this block"}
                title={copiedIndex === index ? "Copied" : "Copy this block"}
                onClick={() => {
                  void copyText(chip.text).then((ok) => {
                    if (!ok) return;
                    setCopiedIndex(index);
                    window.setTimeout(() => setCopiedIndex(null), 1500);
                  });
                }}
              >
                {copiedIndex === index ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
              </button>
            )}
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
