import clsx from "clsx";

/**
 * The SANKET logo, traced from the supplied artwork (1774×887) as vectors, so it
 * sits on any surface with no background of its own and takes the theme's colour.
 */

const WORDMARK_LABEL = "Sanket — Supply Chain & Forecasting";

/** The "A": a chevron with no crossbar, holding a solid triangle. */
const A_CHEVRON = "M499 485 598 320h24l98 165h-38L610 362l-73 123Z";
const A_TRIANGLE = "m610 419 45 66h-88Z";

const LETTERS = [
  // S
  "M485.5 328.5C458 319.5 430 315 400 315c-52 0-80.5 21-80.5 52 0 31 25.5 44.500 71.5 48.500l32 3c20 2 29 7.500 29 19 0 13.500-16 21.500-48 21.500-27 0-53-6-78-17l-13.500 29.500C341 483 372 489 404 489c59 0 90-21 90-54 0-30-24-44-67-48l-33-3c-21-2-30-7-30-18 0-13 15-20.500 41-20.500 24 0 46 4 68 12Z",
  A_CHEVRON,
  A_TRIANGLE,
  // N
  "M734 320h27l115 113V320h33v165h-29L769 376v109h-35Z",
  // K
  "M938 320h37v74l90-74h46l-88 75 93 90h-49l-72-70-20 15v55h-37Z",
  // E
  "M1129 320h150v30h-113v36h112v29h-112v25c0 10 5 15 15 15h103v30h-114c-27 0-41-14-41-39Z",
  // T
  "M1299 320h165v29h-64v136h-39V349h-62Z",
];

const TAGLINE = [
  { word: "PREDICT", x: 311, width: 300 },
  { word: "OPTIMIZE", x: 734, width: 338 },
  { word: "SUPPLY", x: 1200, width: 265 },
];
const TAGLINE_DOTS = [673, 1137];

interface BrandLogoProps {
  /** Rendered height in pixels; the width follows. */
  height?: number;
  className?: string;
  /** For layouts that stay dark in both themes: draws the logo in cream. */
  onDark?: boolean;
  /** Adds "Predict • Optimize • Supply". Only where it is large enough to read (40px and up). */
  tagline?: boolean;
}

export function BrandLogo({ height = 24, className, onDark = false, tagline = false }: BrandLogoProps) {
  const box = tagline ? { width: 1156, height: 250 } : { width: 1154, height: 176 };
  return (
    <svg
      role="img"
      aria-label={WORDMARK_LABEL}
      viewBox={`311 314 ${box.width} ${box.height}`}
      width={Math.round((height * box.width) / box.height)}
      height={height}
      fill="currentColor"
      className={clsx("block max-w-full shrink-0", onDark ? "text-[rgb(var(--cream))]" : "text-content", className)}
    >
      {LETTERS.map((d) => <path key={d} d={d} />)}
      {tagline && (
        <g fontSize="48" fontWeight="500" fontFamily="'DM Sans', sans-serif">
          {TAGLINE.map(({ word, x, width }) => (
            <text key={word} x={x} y="561" textLength={width} lengthAdjust="spacing">{word}</text>
          ))}
          {TAGLINE_DOTS.map((x) => <circle key={x} cx={x} cy="544" r="8" />)}
        </g>
      )}
    </svg>
  );
}

interface LogoMarkProps {
  /** Square size of the mark in pixels. */
  size?: number;
  /** "tile" = the A on a rounded square; "bare" = the A alone, in currentColor. */
  variant?: "tile" | "bare";
  className?: string;
  title?: string;
}

/** The compact mark for places too small for the wordmark: the A and its triangle. */
export function LogoMark({ size = 36, variant = "tile", className, title = "SANKET" }: LogoMarkProps) {
  const isTile = variant === "tile";
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={title} className={className}>
      {isTile && <rect width="64" height="64" rx="14" fill="var(--accent)" />}
      <g transform="translate(10 15.57) scale(0.199) translate(-499 -320)" fill={isTile ? "var(--accent-fg)" : "currentColor"}>
        <path d={A_CHEVRON} />
        <path d={A_TRIANGLE} />
      </g>
    </svg>
  );
}
