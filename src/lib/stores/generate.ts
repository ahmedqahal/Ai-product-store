import "server-only";
import { getAiProvider } from "@/lib/ai";
import { MockProvider } from "@/lib/ai/mock";
import type { CopyRequest, GenerateInput } from "@/lib/ai/types";
import { CURRENCIES, type Currency } from "@/lib/blueprint/schema";
import { buildBlueprint, repairCopy } from "@/lib/blueprint/build";
import type { Db } from "@/lib/db/client";
import { fetchImage, importFromUrl } from "@/lib/media/import-url";
import { imagesForAi, MAX_UPLOAD_BYTES, saveImage } from "@/lib/media/uploads";
import { enhanceStoredImage } from "@/lib/media/service";
import { getBrandKit } from "@/lib/brand/repo";
import { applyBrandKit } from "@/lib/brand/schema";
import type { StoreBlueprint } from "@/lib/blueprint/schema";
import { createStore } from "./repo";

export type GenerateOutcome = {
  storeId: string;
  provider: string;
  aiStatus: "valid" | "repaired" | "fallback";
  importError?: string;
};

/**
 * /create pipeline: optional URL import -> AI copy (vision when photos exist)
 * -> validate/repair/fallback -> assemble blueprint -> save draft.
 * Always produces a store, even with no AI key or a failing provider.
 */
export async function generateStore(db: Db, input: GenerateInput, merchantId: string): Promise<GenerateOutcome> {
  let importedFacts: string | undefined;
  let importError: string | undefined;
  const imageUrls = [...input.imageUrls];
  const working: GenerateInput = { ...input, product: { ...input.product } };

  if (input.product.url) {
    try {
      const imported = await importFromUrl(input.product.url);
      importedFacts = [imported.title, imported.description].filter(Boolean).join("\n");
      if (!working.product.name && imported.title) working.product.name = imported.title.slice(0, 120);
      if (working.product.price === undefined && imported.price) working.product.price = imported.price;
      const cur = imported.currency?.toUpperCase();
      if (cur && (CURRENCIES as readonly string[]).includes(cur) && working.product.price === imported.price) {
        working.product.currency = cur as Currency;
      }
      if (imageUrls.length === 0 && imported.image) imageUrls.push(await copyImportedImage(imported.image));
    } catch (e) {
      importError = e instanceof Error ? e.message : "import_failed";
    }
  }

  const images = await imagesForAi(imageUrls);
  const req: CopyRequest = { input: working, importedFacts, images };

  let provider = getAiProvider();
  let raw: unknown;
  try {
    raw = (await provider.generateCopy(req)).copy;
  } catch (e) {
    console.error("[ai] provider failed, using mock fallback:", e instanceof Error ? e.message : e);
    provider = new MockProvider();
    raw = (await provider.generateCopy(req)).copy;
  }

  const { copy, status } = repairCopy(raw, req);
  let blueprint = buildBlueprint(working, copy, imageUrls);
  const kit = getBrandKit(db, merchantId);
  if (kit?.applyToNewStores) blueprint = applyBrandKit(blueprint, kit);
  if (input.enhancePhotos) blueprint = await enhanceAll(blueprint);
  const store = createStore(db, blueprint, { aiProvider: provider.name, aiStatus: status, merchantId });
  return { storeId: store.id, provider: provider.name, aiStatus: status, importError };
}

/**
 * Copy an imported product image into our own storage, so the store doesn't
 * hot-link another site and the photo tools can work on it. If the copy fails
 * (not an image, too big, blocked host) the original link is kept.
 */
async function copyImportedImage(url: string): Promise<string> {
  try {
    const saved = await saveImage(await fetchImage(url, MAX_UPLOAD_BYTES), MAX_UPLOAD_BYTES);
    return "url" in saved ? saved.url : url;
  } catch (e) {
    console.warn("[import] image not copied, keeping link:", e instanceof Error ? e.message : e);
    return url;
  }
}

/**
 * The /create "AI-enhance photos" toggle: enhance each uploaded photo and show
 * the enhanced copy. A photo that fails keeps its original; the store is still made.
 */
async function enhanceAll(bp: StoreBlueprint): Promise<StoreBlueprint> {
  const images = await Promise.all(
    bp.product.images.map(async (img) => {
      const out = await enhanceStoredImage(img.url);
      return "url" in out ? { ...img, enhancedUrl: out.url, useEnhanced: true } : img;
    }),
  );
  return { ...bp, product: { ...bp.product, images } };
}

/**
 * Rewrite copy for an existing draft. Only text fields change; price, images,
 * bundles, sections and every toggle the merchant set are kept.
 */
export async function regenerateCopy(
  draft: import("@/lib/blueprint/schema").StoreBlueprint,
): Promise<{ draft: import("@/lib/blueprint/schema").StoreBlueprint; provider: string; aiStatus: string }> {
  const input: GenerateInput = {
    locale: draft.locale,
    layoutMode: draft.layoutMode,
    themePreset: draft.theme.preset,
    enhancePhotos: false,
    product: {
      name: draft.product.name,
      description: [draft.product.tagline, draft.product.summary, ...draft.copy.benefits.map((b) => `${b.title}: ${b.body}`)]
        .filter(Boolean)
        .join("\n"),
      price: draft.product.price,
      currency: draft.product.currency,
    },
    imageUrls: draft.product.images.map((i) => i.url),
  };
  const req: CopyRequest = { input, images: await imagesForAi(input.imageUrls) };
  let provider = getAiProvider();
  let raw: unknown;
  try {
    raw = (await provider.generateCopy(req)).copy;
  } catch (e) {
    console.error("[ai] regenerate failed, using mock:", e instanceof Error ? e.message : e);
    provider = new MockProvider();
    raw = (await provider.generateCopy(req)).copy;
  }
  const { copy, status } = repairCopy(raw, req);
  const fresh = buildBlueprint(input, copy, input.imageUrls);
  return {
    draft: {
      ...draft,
      product: { ...draft.product, tagline: fresh.product.tagline, summary: fresh.product.summary },
      copy: fresh.copy,
      faqs: fresh.faqs,
      comparison: { ...draft.comparison, leftLabel: fresh.comparison.leftLabel, rightLabel: fresh.comparison.rightLabel, rows: fresh.comparison.rows },
    },
    provider: provider.name,
    aiStatus: status,
  };
}
