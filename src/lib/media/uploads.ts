import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { customAlphabet } from "nanoid";
import type { ImageInput } from "@/lib/ai/types";

const fileId = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 16);
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export const uploadDir = () => path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.UPLOAD_DIR ?? "./data/uploads");

type Kind = { ext: "jpg" | "png" | "webp"; mediaType: ImageInput["mediaType"] };

/** Identify by magic bytes, never by the client-supplied type or name. */
export function sniffImage(buf: Uint8Array): Kind | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: "jpg", mediaType: "image/jpeg" };
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: "png", mediaType: "image/png" };
  const riff = String.fromCharCode(...buf.slice(0, 4));
  const webp = String.fromCharCode(...buf.slice(8, 12));
  if (riff === "RIFF" && webp === "WEBP") return { ext: "webp", mediaType: "image/webp" };
  return null;
}

export type SavedImage = { url: string; file: string; mediaType: ImageInput["mediaType"] };

/** Our own output (enhanced photos, scenes) may be a little larger than a shopper upload. */
export const MAX_GENERATED_BYTES = 15 * 1024 * 1024;

export async function saveImage(buf: Uint8Array, maxBytes = MAX_UPLOAD_BYTES): Promise<SavedImage | { error: "too_large" | "unsupported_type" }> {
  if (buf.byteLength > maxBytes) return { error: "too_large" };
  const kind = sniffImage(buf);
  if (!kind) return { error: "unsupported_type" };
  const file = `${fileId()}.${kind.ext}`;
  await fs.mkdir(uploadDir(), { recursive: true });
  await fs.writeFile(path.join(/*turbopackIgnore: true*/ uploadDir(), file), buf);
  return { url: `/media/${file}`, file, mediaType: kind.mediaType };
}

const SAFE_NAME = /^[a-z0-9]{16}\.(jpg|png|webp)$/;

export async function readImage(name: string): Promise<{ buf: Buffer; mediaType: ImageInput["mediaType"] } | null> {
  if (!SAFE_NAME.test(name)) return null;
  try {
    const buf = await fs.readFile(path.join(/*turbopackIgnore: true*/ uploadDir(), name));
    const kind = sniffImage(buf);
    return kind ? { buf, mediaType: kind.mediaType } : null;
  } catch {
    return null;
  }
}

/** The stored file name behind one of our /media/ URLs, or null for anything else. */
export function mediaName(url: string): string | null {
  if (!url.startsWith("/media/")) return null;
  const name = url.slice("/media/".length);
  return SAFE_NAME.test(name) ? name : null;
}

/** Load our own uploaded images (by /media/ URL) as base64 for vision input. */
export async function imagesForAi(urls: string[]): Promise<ImageInput[]> {
  const out: ImageInput[] = [];
  for (const url of urls) {
    const name = url.startsWith("/media/") ? url.slice("/media/".length) : null;
    if (!name) continue;
    const img = await readImage(name);
    if (img) out.push({ mediaType: img.mediaType, base64: img.buf.toString("base64") });
  }
  return out;
}
