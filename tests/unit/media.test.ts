import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { brightnessFor, levelsFor, localEnhancer, scaleFor } from "@/lib/media/enhance";
import { backdropColors, cutoutMask, renderScene } from "@/lib/media/scenes";
import { sniffImage } from "@/lib/media/uploads";

/** A dark orange circle on a plain light background, like a phone photo on a table. */
async function productOnPlain(bg = "#f2f2f2", size = 600) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%" fill="${bg}"/><circle cx="${size / 2}" cy="${size / 2}" r="${size / 4}" fill="#b45309"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}

/** Random noise: a busy background that must not be cut out. */
async function busyPhoto(size = 300) {
  const data = Buffer.alloc(size * size * 3);
  for (let i = 0; i < data.length; i++) data[i] = (i * 2654435761) >>> 24;
  return sharp(data, { raw: { width: size, height: size, channels: 3 } }).jpeg().toBuffer();
}

describe("enhancer math", () => {
  it("brightens dark photos, never darkens bright ones", () => {
    expect(brightnessFor(0.2)).toBeGreaterThan(1.3);
    expect(brightnessFor(0.4)).toBeCloseTo(1.25, 2);
    expect(brightnessFor(0.5)).toBe(1);
    expect(brightnessFor(0.9)).toBe(1);
  });
  it("upscales small photos at most 2x and shrinks huge ones", () => {
    expect(scaleFor(400, 300)).toBe(2);
    expect(scaleFor(1000, 800)).toBeCloseTo(1.6);
    expect(scaleFor(4000, 3000)).toBeCloseTo(0.4);
  });
});

describe("levels", () => {
  it("stretches a narrow range, capped, and leaves a full-range photo alone", () => {
    const { a } = levelsFor(60, 160);
    expect(a).toBeCloseTo(1.35);
    expect(levelsFor(0, 255)).toEqual({ a: 1, b: 0 });
    expect(levelsFor(100, 104)).toEqual({ a: 1, b: 0 });
  });
});

describe("localEnhancer", () => {
  it("keeps the product's hue (no colour shift)", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="100%" height="100%" fill="#8a8a8a"/><rect x="150" y="100" width="100" height="200" fill="#7c3f0b"/></svg>`;
    const src = await sharp(Buffer.from(svg)).jpeg().toBuffer();
    const out = await localEnhancer.enhance(src);
    // stats() reads the input, not the pipeline, so crop to a buffer first.
    const px = await sharp(await sharp(out).extract({ left: 390, top: 390, width: 20, height: 20 }).toBuffer()).stats(); // centre of the bottle at 2x
    const [r, g, b] = px.channels.map((c) => c.mean);
    // Brown stays brown: red > green > blue, and not crushed to near-black.
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(r).toBeGreaterThan(90);
  });

  it("returns a larger, brighter JPEG of a small dark photo", async () => {
    // A dim, low-contrast gradient (values ~30..110), like a photo taken indoors.
    const w = 500, h = 400;
    const px = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.fill(30 + Math.round((80 * (x + y)) / (w + h)), (y * w + x) * 3, (y * w + x) * 3 + 3);
    const dark = await sharp(px, { raw: { width: w, height: h, channels: 3 } }).jpeg().toBuffer();
    const { buf, stats } = await localEnhancer.enhanceWithStats(dark);
    expect(sniffImage(buf)?.ext).toBe("jpg");
    const meta = await sharp(buf).metadata();
    expect(meta.width).toBe(1000);
    expect(meta.height).toBe(800);
    expect(stats.scale).toBe(2);
    const before = (await sharp(dark).greyscale().stats()).channels[0].mean;
    const after = (await sharp(buf).greyscale().stats()).channels[0].mean;
    expect(after).toBeGreaterThan(before);
  });
});

describe("studio scenes", () => {
  it("cuts the product out of a plain background", async () => {
    const { data, info } = await sharp(await productOnPlain()).raw().toBuffer({ resolveWithObject: true });
    const mask = cutoutMask(data, info.width, info.height, info.channels);
    expect(mask).not.toBeNull();
    const kept = mask!.reduce((n, v) => n + (v ? 1 : 0), 0) / mask!.length;
    // Circle area / square area = pi/16 ≈ 0.196
    expect(kept).toBeGreaterThan(0.17);
    expect(kept).toBeLessThan(0.23);
  });

  it("keeps the product opaque and in colour in the cut-out scene", async () => {
    const { buf } = await renderScene(await productOnPlain(), "studio_white");
    // The product is centred horizontally and stands on the floor shadow (y ≈ 1328).
    const meta = await sharp(await sharp(buf).extract({ left: 780, top: 1000, width: 40, height: 40 }).toBuffer()).stats();
    const [r, g, b] = meta.channels.map((c) => c.mean);
    expect(Math.abs(r - 0xb4)).toBeLessThan(20);
    expect(Math.abs(g - 0x53)).toBeLessThan(20);
    expect(Math.abs(b - 0x09)).toBeLessThan(20);
  });

  it("refuses to cut a busy photo", async () => {
    const { data, info } = await sharp(await busyPhoto()).raw().toBuffer({ resolveWithObject: true });
    expect(cutoutMask(data, info.width, info.height, info.channels)).toBeNull();
  });

  it("renders a square JPEG for every case", async () => {
    const cut = await renderScene(await productOnPlain(), "studio_white");
    expect(cut.cutout).toBe(true);
    const card = await renderScene(await busyPhoto(), "brand", "#7c3aed");
    expect(card.cutout).toBe(false);
    for (const r of [cut, card]) {
      const meta = await sharp(r.buf).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1600, 1600]);
    }
  });

  it("tints the brand backdrop from the brand colour", () => {
    expect(backdropColors("brand", "#000000").center).toBe("rgb(230,230,230)");
  });
});
