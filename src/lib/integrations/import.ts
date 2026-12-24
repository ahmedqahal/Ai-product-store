import "server-only";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { CURRENCIES, type Currency, type LayoutMode, type Locale } from "@/lib/blueprint/schema";
import type { Db } from "@/lib/db/client";
import { stores, type IntegrationRow, type PlatformLink } from "@/lib/db/schema";
import { fetchImage } from "@/lib/media/import-url";
import { MAX_UPLOAD_BYTES, saveImage } from "@/lib/media/uploads";
import { generateStore } from "@/lib/stores/generate";
import { getAdapter } from "./index";
import { credentialsFor } from "./repo";
import { SANDBOX_IMAGE_PREFIX, sandboxImageSvg } from "./sandbox";
import type { ExternalProduct } from "./types";

export type ImportResult =
  | { ok: true; storeId: string; imagesCopied: number; imagesSkipped: number }
  | { ok: false; status: 404 | 422; error: string };

/**
 * Product pick: one platform product becomes a new draft store. Photos are
 * copied into our storage (SSRF-guarded fetch), the AI writes the page from
 * the product's own text, and the store is linked back to the product with a
 * default variant mapping the merchant can change in the editor.
 */
export async function importProduct(
  db: Db,
  integ: IntegrationRow,
  productId: string,
  opts: { locale: Locale; layoutMode: LayoutMode },
): Promise<ImportResult> {
  const creds = await credentialsFor(db, integ);
  const product = await getAdapter(integ.platform, integ.mode).getProduct(creds, productId);
  if (!product) return { ok: false, status: 404, error: "product_not_found" };
  const currency = product.currency.toUpperCase();
  if (!(CURRENCIES as readonly string[]).includes(currency)) return { ok: false, status: 422, error: "currency_not_supported" };

  const images: string[] = [];
  let skipped = 0;
  for (const src of product.images.slice(0, 3)) {
    const url = await copyPlatformImage(src);
    if (url) images.push(url);
    else skipped++;
  }

  const out = await generateStore(
    db,
    {
      locale: opts.locale,
      layoutMode: opts.layoutMode,
      themePreset: "clean",
      enhancePhotos: false,
      product: { name: product.title.slice(0, 120), description: product.description, price: product.price, currency: currency as Currency },
      imageUrls: images,
    },
    integ.merchantId,
  );

  const store = db.select().from(stores).where(eq(stores.id, out.storeId)).get()!;
  const { variants, link } = linkFor(integ, product);
  const draft = {
    ...store.draft,
    product: {
      ...store.draft.product,
      price: product.price,
      compareAtPrice: product.compareAtPrice,
      currency: currency as Currency,
      variants,
    },
  };
  db.update(stores).set({ draft, platformLink: link, updatedAt: new Date() }).where(eq(stores.id, store.id)).run();
  return { ok: true, storeId: store.id, imagesCopied: images.length, imagesSkipped: skipped };
}

/** Our store variants + the default mapping to the platform's variants. */
export function linkFor(integ: Pick<IntegrationRow, "id">, product: ExternalProduct) {
  const real = product.variants.filter((v) => v.title);
  const variants = real.length > 1
      ? real.slice(0, 12).map((v, i) => ({
          id: `v${i + 1}`,
          label: v.title.slice(0, 60),
          // Only when it differs, so editing the main price still moves the rest. A variant listed at
          // the product's before-sale price is on sale too: Salla and Zid may give only the regular one.
          ...(v.price !== undefined && v.price !== product.price && v.price !== product.compareAtPrice ? { price: v.price } : {}),
        }))
      : [];
  const ref = (v: ExternalProduct["variants"][number]) => ({ id: v.id, sku: v.sku, title: v.title || undefined });
  const variantMap: PlatformLink["variantMap"] = {};
  // Default = the variant sold at the product's headline price (else the first one).
  const def = product.variants.find((v) => v.price === product.price) ?? product.variants[0];
  if (def) variantMap._default = ref(def);
  variants.forEach((v, i) => (variantMap[v.id] = ref(real[i])));
  const link: PlatformLink = {
    integrationId: integ.id,
    productId: product.id,
    productTitle: product.title.slice(0, 120),
    variantMap,
    tierMap: {},
    syncOrders: true,
  };
  return { variants, link };
}

async function copyPlatformImage(src: string): Promise<string | null> {
  try {
    let buf: Buffer;
    if (src.startsWith(SANDBOX_IMAGE_PREFIX)) {
      const svg = sandboxImageSvg(src);
      if (!svg) return null;
      buf = await sharp(Buffer.from(svg)).png().toBuffer();
    } else {
      buf = await fetchImage(src, MAX_UPLOAD_BYTES);
    }
    const saved = await saveImage(buf, MAX_UPLOAD_BYTES);
    return "url" in saved ? saved.url : null;
  } catch (e) {
    console.warn("[integrations] image not copied:", e instanceof Error ? e.message : e);
    return null;
  }
}
