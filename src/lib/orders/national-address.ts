import type { StoreBlueprint } from "@/lib/blueprint/schema";

/** Saudi short national address: four letters then four digits, e.g. RAAA2919. */
const SHORT_ADDRESS = /^[A-Z]{4}\d{4}$/;

/**
 * Clean up what a shopper typed (lower case, spaces, dashes, Arabic digits).
 * Returns the 8-character code, or null when it isn't one. This checks the
 * format only; it can't tell whether the address exists.
 */
export function normalizeNationalAddress(raw: string): string | null {
  const v = raw
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[\s\-\u200e\u200f]/g, "")
    .toUpperCase();
  return SHORT_ADDRESS.test(v) ? v : null;
}

/** Whether checkout asks for it: Saudi (SAR) stores, unless the merchant turned it off. */
export function nationalAddressMode(bp: StoreBlueprint): "off" | "optional" | "required" {
  return bp.product.currency === "SAR" ? bp.checkout.nationalAddress : "off";
}
