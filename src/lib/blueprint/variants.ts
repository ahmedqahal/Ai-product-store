import type { StoreBlueprint, Variant } from "./schema";

/** The choices a shopper sees. Unnamed ones (half-typed in the editor) are skipped. */
export function shopVariants(bp: StoreBlueprint): Variant[] {
  return bp.product.variants.filter((v) => v.label.trim() !== "");
}

export function findVariant(bp: StoreBlueprint, id: string | null | undefined): Variant | undefined {
  return id ? shopVariants(bp).find((v) => v.id === id) : undefined;
}

/** Price of one piece in major units: the choice's own price, else the product's. */
export function priceOf(bp: StoreBlueprint, variantId: string | null | undefined): number {
  return findVariant(bp, variantId)?.price ?? bp.product.price;
}

/** An id no current choice uses, so a new choice never inherits an old one's platform mapping. */
export function nextVariantId(variants: Variant[]): string {
  const used = variants.map((v) => Number(/^v(\d+)$/.exec(v.id)?.[1] ?? 0));
  return `v${Math.max(0, ...used) + 1}`;
}
