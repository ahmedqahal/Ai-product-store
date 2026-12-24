import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { ImageWidth } from "./sizes";
import { readImage, uploadDir } from "./uploads";

const running = new Map<string, Promise<Buffer | null>>();

/**
 * A WebP copy of a stored photo, at most `width` wide. Made on first request
 * and kept beside the originals, which are never changed. Requests for the
 * same copy share one job. Null = no such photo, or it can't be resized.
 */
export function resizedImage(name: string, width: ImageWidth): Promise<Buffer | null> {
  const key = `${name}@${width}`;
  const job = running.get(key) ?? make(name, width).finally(() => running.delete(key));
  running.set(key, job);
  return job;
}

async function make(name: string, width: ImageWidth): Promise<Buffer | null> {
  const original = await readImage(name); // also checks the name
  if (!original) return null;
  const dir = path.join(/*turbopackIgnore: true*/ uploadDir(), "sized");
  const file = path.join(/*turbopackIgnore: true*/ dir, `${name}.${width}.webp`);
  const cached = await fs.readFile(file).catch(() => null);
  if (cached?.length) return cached;
  try {
    // rotate() applies the camera's orientation, which resizing would otherwise drop.
    const out = await sharp(original.buf).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
    // Write then rename, so a crash can't leave half a photo. A full disk only costs the cache.
    const tmp = `${file}.${process.pid}.tmp`;
    await fs
      .mkdir(dir, { recursive: true })
      .then(() => fs.writeFile(tmp, out))
      .then(() => fs.rename(tmp, file))
      .catch(() => fs.rm(tmp, { force: true }).catch(() => {}));
    return out;
  } catch {
    return null;
  }
}
