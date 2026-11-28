import type { CSSProperties } from "react";
import type { OcrResult, Rect, TranslationResult } from "../types";

export type Point = { x: number; y: number };
export type Chip = {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  text: string;
  confidence: number;
};

/** Percent-based positioning shared by the selection box and the translated region. */
export function percentStyle(rect: Rect): CSSProperties {
  return {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  };
}

export function chipsFrom(recognized: OcrResult, translated: TranslationResult): Chip[] {
  const byId = new Map(
    translated.translations.map((item) => [item.blockId, item.translated]),
  );
  return recognized.blocks.flatMap((block) => {
    const text = byId.get(block.id);
    if (!text || !text.trim()) return [];
    const xs = block.polygon.map((point) => point[0]);
    const ys = block.polygon.map((point) => point[1]);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    return [
      {
        id: block.id,
        left: (minX / recognized.imageWidth) * 100,
        top: (minY / recognized.imageHeight) * 100,
        width: ((Math.max(...xs) - minX) / recognized.imageWidth) * 100,
        height: ((Math.max(...ys) - minY) / recognized.imageHeight) * 100,
        text,
        confidence: block.confidence,
      },
    ];
  });
}
