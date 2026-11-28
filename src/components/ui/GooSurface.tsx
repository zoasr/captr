import { useId, useLayoutEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { spring } from "@/lib/motion";

type Props = {
  /** Height of the pill at the top of the card; the rest is the expanding body. */
  headerHeight?: number;
  roundness?: number;
  fill?: string;
  expanded?: boolean;
};

/**
 * Sileo's gooey surface: two Motion-animated rects (pill + body) merged by an
 * SVG filter — feGaussianBlur → alpha feColorMatrix → feComposite atop.
 * Content stays in a crisp HTML layer above this component.
 */
export function GooSurface({
  headerHeight = 28,
  roundness = 16,
  fill = "#1a1a1a",
  expanded = true,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const filterId = `goo-${useId().replace(/:/g, "")}`;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      setSize((previous) =>
        previous.width === rect.width && previous.height === rect.height
          ? previous
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const blur = roundness * 0.5;
  const margin = blur * 2;
  const pillHeight = Math.min(headerHeight, size.height);
  const bodyHeight = Math.max(0, size.height - pillHeight);
  const pillHeightAnimated = expanded ? pillHeight + blur * 3 : pillHeight;

  return (
    <div ref={ref} className="goo-surface" aria-hidden="true">
      {size.width > 0 && size.height > 0 && (
        <svg
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          overflow="visible"
        >
          <defs>
            <filter
              id={filterId}
              filterUnits="userSpaceOnUse"
              x={-margin}
              y={-margin}
              width={size.width + margin * 2}
              height={size.height + margin * 2}
              colorInterpolationFilters="sRGB"
            >
              <feGaussianBlur in="SourceGraphic" stdDeviation={blur} result="blur" />
              <feColorMatrix
                in="blur"
                type="matrix"
                values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -10"
                result="goo"
              />
              <feComposite in="SourceGraphic" in2="goo" operator="atop" />
            </filter>
          </defs>
          <g filter={`url(#${filterId})`}>
            <motion.rect
              x={0}
              y={0}
              rx={roundness}
              ry={roundness}
              fill={fill}
              initial={false}
              animate={{ width: size.width, height: pillHeightAnimated }}
              transition={spring}
            />
            <motion.rect
              x={0}
              y={pillHeight}
              rx={roundness}
              ry={roundness}
              fill={fill}
              initial={false}
              animate={{ width: size.width, height: expanded ? bodyHeight : 0 }}
              transition={expanded ? spring : { ...spring, bounce: 0 }}
            />
          </g>
        </svg>
      )}
    </div>
  );
}
