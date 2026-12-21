import "server-only";
import sharp from "sharp";

/**
 * Studio scenes: the product photo placed on a clean backdrop with a soft
 * floor shadow. When the photo has a plain, even background we cut the
 * product out of it (flood fill from the edges); otherwise it is shown as a
 * rounded card. This is an honest local composite, not a generated scene.
 *
 * TODO(phase-4): add an AI scene provider (lifestyle backgrounds) behind
 * `SCENE_PROVIDER`, keeping this composite as the fallback.
 */

export const SCENES = ["studio_white", "soft_gray", "warm_sand", "brand"] as const;
export type Scene = (typeof SCENES)[number];

const SIZE = 1600;
const FIT = 1080; // product box inside the canvas

type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0x0f766e;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mix a colour toward white: t=0 keeps it, t=1 is white. */
export function tint([r, g, b]: Rgb, t: number): string {
  const mix = (c: number) => Math.round(c + (255 - c) * t);
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

export function backdropColors(scene: Scene, brand = "#0F766E"): { center: string; edge: string } {
  switch (scene) {
    case "studio_white":
      return { center: "#ffffff", edge: "#e9eaec" };
    case "soft_gray":
      return { center: "#f4f4f5", edge: "#c9cbd0" };
    case "warm_sand":
      return { center: "#fbf3e6", edge: "#e2cfb0" };
    case "brand": {
      const rgb = hexToRgb(brand);
      return { center: tint(rgb, 0.9), edge: tint(rgb, 0.55) };
    }
  }
}

function backdropSvg(scene: Scene, brand?: string): Buffer {
  const { center, edge } = backdropColors(scene, brand);
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
      <defs><radialGradient id="g" cx="50%" cy="42%" r="75%">
        <stop offset="0%" stop-color="${center}"/><stop offset="100%" stop-color="${edge}"/>
      </radialGradient></defs>
      <rect width="100%" height="100%" fill="url(#g)"/>
    </svg>`,
  );
}

function shadowSvg(width: number): Buffer {
  const rx = Math.round(width * 0.42);
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}">
      <defs><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="28"/></filter></defs>
      <ellipse cx="${SIZE / 2}" cy="${Math.round(SIZE * 0.83)}" rx="${rx}" ry="46" fill="rgba(0,0,0,0.28)" filter="url(#b)"/>
    </svg>`,
  );
}

/**
 * Background mask by flood fill from the image border. Returns null when the
 * border is not an even colour (a busy photo), so we don't cut into it.
 * `data` is RGB(A) raw pixels; the result is 255 = product, 0 = background.
 */
export function cutoutMask(data: Uint8Array, width: number, height: number, channels: number, tolerance = 38): Uint8Array | null {
  const at = (i: number): Rgb => [data[i * channels], data[i * channels + 1], data[i * channels + 2]];
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) border.push(y * width, y * width + width - 1);

  // Reference colour = mean of the border; reject if the border varies too much.
  let sr = 0, sg = 0, sb = 0;
  for (const i of border) {
    const [r, g, b] = at(i);
    sr += r; sg += g; sb += b;
  }
  const ref: Rgb = [sr / border.length, sg / border.length, sb / border.length];
  const dist = ([r, g, b]: Rgb) => Math.hypot(r - ref[0], g - ref[1], b - ref[2]);
  let near = 0;
  for (const i of border) if (dist(at(i)) < tolerance) near++;
  if (near / border.length < 0.9) return null;

  const mask = new Uint8Array(width * height).fill(255);
  const stack: number[] = [];
  for (const i of border) if (dist(at(i)) < tolerance) { mask[i] = 0; stack.push(i); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    const y = (i - x) / width;
    const next = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1];
    for (const n of next) {
      if (n >= 0 && mask[n] === 255 && dist(at(n)) < tolerance) {
        mask[n] = 0;
        stack.push(n);
      }
    }
  }
  // A "cut-out" that removed almost everything (or nothing) is not a real product edge.
  let kept = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) kept++;
  const share = kept / mask.length;
  if (share < 0.04 || share > 0.97) return null;
  return mask;
}

/** Fit inside the product box, enlarging a small cut-out at most 1.6x. */
const fitScale = (b: { width: number; height: number }) => Math.min(FIT / b.width, FIT / b.height, 1.6);

/** Bounding box of the kept (product) pixels, with a small margin. */
export function maskBounds(mask: Uint8Array, width: number, height: number): { left: number; top: number; width: number; height: number } {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return { left: 0, top: 0, width, height };
  const m = 4;
  const left = Math.max(0, x0 - m), top = Math.max(0, y0 - m);
  return { left, top, width: Math.min(width, x1 + m + 1) - left, height: Math.min(height, y1 + m + 1) - top };
}

async function cardWithRoundedCorners(input: Buffer): Promise<{ buf: Buffer; width: number; height: number }> {
  const resized = await sharp(input).rotate().resize({ width: FIT, height: FIT, fit: "inside" }).toBuffer({ resolveWithObject: true });
  const { width, height } = resized.info;
  const r = Math.round(Math.min(width, height) * 0.05);
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${r}" ry="${r}"/></svg>`);
  const buf = await sharp(resized.data).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
  return { buf, width, height };
}

export type SceneResult = { buf: Buffer; cutout: boolean };

export async function renderScene(input: Buffer, scene: Scene, brand?: string): Promise<SceneResult> {
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: FIT, height: FIT, fit: "inside" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const mask = cutoutMask(data, info.width, info.height, info.channels);
  let product: { buf: Buffer; width: number; height: number };
  if (mask) {
    // Feather the edge a little so it doesn't look scissor-cut.
    const alpha = await sharp(Buffer.from(mask), { raw: { width: info.width, height: info.height, channels: 1 } }).blur(1.2).extractChannel(0).raw().toBuffer(); // blur outputs 3 bands; keep one
    const box = maskBounds(mask, info.width, info.height);
    const cut = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
      .joinChannel(alpha, { raw: { width: info.width, height: info.height, channels: 1 } })
      .png()
      .toBuffer();
    // Crop to the product itself and fit it to the product box, so it stands on the shadow.
    const fitted = await sharp(cut)
      .extract(box)
      .resize(Math.round(box.width * fitScale(box)), Math.round(box.height * fitScale(box)), { fit: "fill" })
      .png()
      .toBuffer({ resolveWithObject: true });
    product = { buf: fitted.data, width: fitted.info.width, height: fitted.info.height };
  } else {
    product = await cardWithRoundedCorners(input);
  }

  const left = Math.round((SIZE - product.width) / 2);
  const top = Math.max(40, Math.round(SIZE * 0.83 - product.height - (mask ? 10 : 40)));
  const buf = await sharp(backdropSvg(scene, brand))
    .composite([{ input: shadowSvg(product.width) }, { input: product.buf, left, top }])
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer();
  return { buf, cutout: !!mask };
}
