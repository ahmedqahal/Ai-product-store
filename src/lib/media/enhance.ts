import "server-only";
import sharp from "sharp";

/**
 * Photo enhancer. The local enhancer is real image processing (no AI, no
 * network): it fixes orientation, lifts dark exposure, stretches contrast,
 * adds a little colour, sharpens, and upscales small photos. It never
 * invents detail or changes what the product looks like.
 *
 * `IMAGE_PROVIDER` picks the enhancer. Only "local" exists today.
 * TODO(phase-4): add an AI image provider (e.g. an upscaling or relighting
 * API) behind this interface, keeping `local` as the fallback when it fails.
 */
export interface ImageEnhancer {
  readonly name: string;
  enhance(input: Buffer): Promise<Buffer>;
}

/** Long side of the output. Small photos are upscaled to this (at most 2x). */
export const TARGET_LONG_SIDE = 1600;
const MAX_UPSCALE = 2;

export type EnhanceStats = { meanLuma: number; brightness: number; scale: number };

/** How much to brighten, from the photo's mean luminance (0..1). Never darkens. */
export function brightnessFor(meanLuma: number): number {
  const target = 0.5;
  if (meanLuma >= target - 0.04) return 1;
  return Math.min(1.35, target / Math.max(meanLuma, 0.05));
}

/** Scale factor for the long side: upscale small photos (capped), shrink huge ones. */
export function scaleFor(width: number, height: number): number {
  const long = Math.max(width, height);
  if (long <= 0) return 1;
  return Math.min(MAX_UPSCALE, TARGET_LONG_SIDE / long);
}

/** Contrast stretch from the 1st..99th luminance percentiles, capped so flat photos aren't crushed. */
export function levelsFor(lo: number, hi: number, maxGain = 1.35): { a: number; b: number } {
  if (hi - lo < 8) return { a: 1, b: 0 };
  const a = Math.min(maxGain, 255 / (hi - lo));
  // Map the middle of the used range to the middle of the output range.
  const b = 127.5 - a * ((lo + hi) / 2);
  // Keep the offset where lo stays >= 0 and hi stays <= 255.
  const bLo = -a * lo; // lo -> 0
  const bHi = 255 - a * hi; // hi -> 255
  return { a, b: Math.min(Math.max(b, bLo), bHi) + 0 }; // + 0 normalises -0
}

/** 1st and 99th percentile of luminance, from a small greyscale copy. */
export async function percentiles(input: Buffer): Promise<{ lo: number; hi: number }> {
  const px = await sharp(input).resize({ width: 256, height: 256, fit: "inside" }).greyscale().raw().toBuffer();
  const hist = new Uint32Array(256);
  for (const v of px) hist[v]++;
  const find = (q: number) => {
    let acc = 0;
    for (let i = 0; i < 256; i++) if ((acc += hist[i]) >= q * px.length) return i;
    return 255;
  };
  return { lo: find(0.01), hi: find(0.99) };
}

export async function analyse(input: Buffer): Promise<{ width: number; height: number; meanLuma: number; hasAlpha: boolean }> {
  const meta = await sharp(input).metadata();
  const stats = await sharp(input).greyscale().stats();
  const width = (meta.autoOrient?.width ?? meta.width) || 0;
  const height = (meta.autoOrient?.height ?? meta.height) || 0;
  return { width, height, meanLuma: stats.channels[0].mean / 255, hasAlpha: !!meta.hasAlpha };
}

export const localEnhancer: ImageEnhancer & { enhanceWithStats(input: Buffer): Promise<{ buf: Buffer; stats: EnhanceStats }> } = {
  name: "local",
  async enhance(input) {
    return (await this.enhanceWithStats(input)).buf;
  },
  async enhanceWithStats(input) {
    const { width, height, hasAlpha } = await analyse(input);
    const scale = scaleFor(width, height);
    // Pass 1: orientation, size and a gentle levels stretch. The same gain is
    // applied to every channel, so colours keep their hue (no colour cast).
    const sized = await sharp(input)
      .rotate()
      .resize({ width: Math.round(width * scale), height: Math.round(height * scale), kernel: "lanczos3", fit: "fill" })
      .toBuffer();
    const { lo, hi } = await percentiles(sized);
    const { a, b } = levelsFor(lo, hi);
    const levelled = await sharp(sized).linear(a, b).toBuffer();
    // Pass 2: exposure is judged after levels, so a stretch that darkened shadows is lifted back.
    const meanLuma = (await sharp(levelled).greyscale().stats()).channels[0].mean / 255;
    const brightness = brightnessFor(meanLuma);
    let img = sharp(levelled)
      .modulate({ brightness, saturation: 1.08 })
      .sharpen({ sigma: scale > 1.2 ? 1.1 : 0.8, m1: 0.6, m2: 2 });
    img = hasAlpha ? img.png() : img.flatten({ background: "#ffffff" }).jpeg({ quality: 88, mozjpeg: true });
    return { buf: await img.toBuffer(), stats: { meanLuma, brightness, scale } };
  },
};

export function getEnhancer(): ImageEnhancer {
  const name = process.env.IMAGE_PROVIDER ?? "local";
  if (name !== "local") console.warn(`[media] IMAGE_PROVIDER=${name} is not built yet; using local enhancer`);
  return localEnhancer;
}
