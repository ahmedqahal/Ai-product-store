import type { Platform } from "@/lib/db/schema";
import type { Connected, Credentials, ExternalProduct, PlatformAdapter, ProductPage, PushOrder, PushResult } from "./types";

/**
 * Sandbox mode: used when this server has no app credentials for a platform.
 * The connect flow, product pick, mapping and order sync all run end to end
 * against this built-in catalog, so the feature can be tried and tested
 * without a Shopify/Salla/Zid account. Nothing leaves the server.
 * TODO(live): set SHOPIFY_/SALLA_/ZID_CLIENT_ID and _SECRET to switch to the real platform.
 */
export const SANDBOX_IMAGE_PREFIX = "sandbox-image:";

const CATALOG: ExternalProduct[] = [
  {
    id: "sbx-oud",
    title: "عطر عود ملكي ١٠٠ مل",
    description: "عطر عود فاخر يدوم طويلاً. تركيبة من العود والعنبر والمسك. مناسب للمناسبات والاستخدام اليومي.",
    price: 189,
    compareAtPrice: 249,
    currency: "SAR",
    images: [`${SANDBOX_IMAGE_PREFIX}bottle:#7c2d12`],
    variants: [
      { id: "sbx-oud-50", title: "50 مل", sku: "OUD-50", price: 129 },
      { id: "sbx-oud-100", title: "100 مل", sku: "OUD-100", price: 189 },
      { id: "sbx-oud-3pack", title: "3 × 100 مل", sku: "OUD-100-X3", price: 449 },
    ],
  },
  {
    id: "sbx-bottle",
    title: "Thermal Steel Bottle 750ml",
    description: "Keeps drinks cold for 24 hours and hot for 12. Leak-proof lid, fits car cup holders.",
    price: 79,
    currency: "SAR",
    images: [`${SANDBOX_IMAGE_PREFIX}bottle:#0f766e`],
    variants: [
      { id: "sbx-bottle-black", title: "Black", sku: "BTL-BLK", price: 79 },
      { id: "sbx-bottle-sand", title: "Sand", sku: "BTL-SND", price: 79 },
    ],
  },
  {
    id: "sbx-serum",
    title: "سيروم فيتامين سي",
    description: "سيروم يومي بفيتامين سي لنضارة البشرة. ٣٠ مل.",
    price: 99,
    currency: "SAR",
    images: [`${SANDBOX_IMAGE_PREFIX}dropper:#b45309`],
    variants: [{ id: "sbx-serum", title: "", sku: "SER-C-30", price: 99 }],
  },
];

/** A plain product drawing (SVG) for sandbox items, so imports have a real photo to work on. */
export function sandboxImageSvg(spec: string): string | null {
  const [shape, color] = spec.replace(SANDBOX_IMAGE_PREFIX, "").split(":");
  if (!/^#[0-9a-f]{6}$/i.test(color ?? "")) return null;
  const body =
    shape === "dropper"
      ? `<rect x="330" y="360" width="340" height="460" rx="60" fill="${color}"/><rect x="430" y="200" width="140" height="170" rx="30" fill="#1f2937"/><rect x="460" y="120" width="80" height="100" rx="40" fill="#111827"/>`
      : shape === "bottle"
        ? `<rect x="360" y="260" width="280" height="600" rx="90" fill="${color}"/><rect x="420" y="160" width="160" height="130" rx="24" fill="#1f2937"/><rect x="400" y="470" width="200" height="160" rx="12" fill="#ffffff" opacity="0.85"/>`
        : null;
  if (!body) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect width="1000" height="1000" fill="#f4f4f5"/><ellipse cx="500" cy="880" rx="220" ry="26" fill="#000" opacity="0.12"/>${body}</svg>`;
}

export class SandboxAdapter implements PlatformAdapter {
  readonly mode = "sandbox" as const;
  constructor(readonly platform: Platform) {}

  /** Skips the platform: straight back to our own callback with a sandbox code. */
  authorizeUrl({ state, redirectUri }: { state: string; redirectUri: string }) {
    const q = new URLSearchParams({ code: "sandbox", state });
    return `${redirectUri}?${q}`;
  }

  async exchangeCode(): Promise<Connected> {
    return { accessToken: `sandbox-${this.platform}`, shop: `sandbox-${this.platform}`, shopName: `Sandbox ${this.platform}` };
  }

  async listProducts(_c: Credentials, { query }: { query?: string }): Promise<ProductPage> {
    const q = query?.trim().toLowerCase();
    return { products: q ? CATALOG.filter((p) => p.title.toLowerCase().includes(q)) : CATALOG };
  }

  async getProduct(_c: Credentials, id: string) {
    return CATALOG.find((p) => p.id === id) ?? null;
  }

  async createOrder(c: Credentials, o: PushOrder): Promise<PushResult> {
    if (this.platform === "salla" && (!c.settings.sallaCourierId || !c.settings.sallaCountryId)) {
      return { ok: false, error: "salla_needs_courier_and_country", needsSetup: true, retryable: false };
    }
    if (this.platform === "zid" && (!c.settings.zidPaymentMethodId || !c.settings.zidShippingMethodId)) {
      return { ok: false, error: "zid_needs_payment_and_shipping_ids", needsSetup: true, retryable: false };
    }
    if (o.lines.some((l) => !l.custom && !l.variant.id)) return { ok: false, error: "unmapped_variant", needsSetup: true, retryable: false };
    return { ok: true, externalId: `SANDBOX-${o.ref}` };
  }
}
