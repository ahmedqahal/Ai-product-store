import "server-only";
import { getEnhancer } from "./enhance";
import { renderScene, type Scene } from "./scenes";
import { MAX_GENERATED_BYTES, mediaName, readImage, saveImage } from "./uploads";

export type MediaError = "not_our_media" | "not_found" | "processing_failed";

async function load(url: string): Promise<Buffer | MediaError> {
  const name = mediaName(url);
  if (!name) return "not_our_media";
  const img = await readImage(name);
  return img ? img.buf : "not_found";
}

/** Enhance one of our stored photos. The original file is never changed. */
export async function enhanceStoredImage(url: string): Promise<{ url: string } | { error: MediaError }> {
  const buf = await load(url);
  if (typeof buf === "string") return { error: buf };
  try {
    const out = await getEnhancer().enhance(buf);
    const saved = await saveImage(out, MAX_GENERATED_BYTES);
    return "error" in saved ? { error: "processing_failed" } : { url: saved.url };
  } catch (e) {
    console.error("[media] enhance failed:", e instanceof Error ? e.message : e);
    return { error: "processing_failed" };
  }
}

export async function sceneFromStoredImage(url: string, scene: Scene, brand?: string): Promise<{ url: string; cutout: boolean } | { error: MediaError }> {
  const buf = await load(url);
  if (typeof buf === "string") return { error: buf };
  try {
    const out = await renderScene(buf, scene, brand);
    const saved = await saveImage(out.buf, MAX_GENERATED_BYTES);
    return "error" in saved ? { error: "processing_failed" } : { url: saved.url, cutout: out.cutout };
  } catch (e) {
    console.error("[media] scene failed:", e instanceof Error ? e.message : e);
    return { error: "processing_failed" };
  }
}
