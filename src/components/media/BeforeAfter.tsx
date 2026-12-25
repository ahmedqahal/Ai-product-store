"use client";

import { useState } from "react";
import { COMPARE_SIZES, photoProps } from "@/lib/media/sizes";

/**
 * Drag-to-compare slider. "Before" sits on the reading-start side (left in
 * English, right in Arabic) and the range input follows the page direction,
 * so dragging toward the end reveals more of "before". Keyboard: arrow keys.
 */
export function BeforeAfter({
  before,
  after,
  beforeLabel,
  afterLabel,
  dir,
  alt = "",
  className = "",
  testId,
}: {
  before: string;
  after: string;
  beforeLabel: string;
  afterLabel: string;
  dir: "rtl" | "ltr";
  alt?: string;
  className?: string;
  testId?: string;
}) {
  const [pos, setPos] = useState(50);
  // clip-path has no logical form, so mirror it by direction.
  const clip = dir === "rtl" ? `inset(0 0 0 ${100 - pos}%)` : `inset(0 ${100 - pos}% 0 0)`;
  return (
    <div dir={dir} className={`relative select-none overflow-hidden bg-zinc-100 ${className}`} data-testid={testId}>
      {/* eslint-disable-next-line @next/next/no-img-element -- our own /media files */}
      <img {...photoProps(after, COMPARE_SIZES)} loading="lazy" alt={alt ? `${alt} (${afterLabel})` : ""} className="block h-full w-full object-cover" draggable={false} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img {...photoProps(before, COMPARE_SIZES)} loading="lazy" alt={alt ? `${alt} (${beforeLabel})` : ""} className="absolute inset-0 h-full w-full object-cover" style={{ clipPath: clip }} draggable={false} />
      <span className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow rtl:translate-x-1/2" style={{ insetInlineStart: `${pos}%` }}>
        <span className="absolute top-1/2 start-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-xs text-zinc-700 shadow rtl:translate-x-1/2">⇆</span>
      </span>
      <span className="pointer-events-none absolute start-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">{beforeLabel}</span>
      <span className="pointer-events-none absolute end-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">{afterLabel}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={pos}
        onChange={(e) => setPos(Number(e.target.value))}
        aria-label={`${beforeLabel} / ${afterLabel}`}
        className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        data-testid={testId ? `${testId}-range` : undefined}
      />
    </div>
  );
}
