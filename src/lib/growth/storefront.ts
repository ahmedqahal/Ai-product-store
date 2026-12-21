import "server-only";
import type { Db } from "@/lib/db/client";
import type { StoreRow } from "@/lib/db/schema";
import { getStore, getStoreBySlug } from "@/lib/stores/repo";
import { armFor } from "./ab";
import { VisitorId, type Attribution } from "./funnel";

export const VISITOR_COOKIE = "op_vid";

/** The variant store of an A/B test, if the test is live and the variant is valid. */
export function activeVariant(db: Db, base: StoreRow): StoreRow | null {
  const ab = base.published?.growth.abTest;
  if (!ab?.enabled || !ab.variantStoreId || ab.variantStoreId === base.id) return null;
  const v = getStore(db, ab.variantStoreId);
  // Same merchant only, and only once the variant itself is published.
  if (!v?.published || v.merchantId !== base.merchantId) return null;
  return v;
}

export type ResolvedStorefront = { store: StoreRow; attribution: Attribution };

/**
 * Which store a visitor sees at `slug`. With an A/B test on, the visitor's
 * stable arm (from the visitor cookie) picks the base or the variant store.
 */
export function resolveStorefront(db: Db, base: StoreRow, visitorId: string | undefined): ResolvedStorefront {
  const vid = visitorId && VisitorId.test(visitorId) ? visitorId : null;
  const variant = activeVariant(db, base);
  if (!variant || !vid) return { store: base, attribution: { visitorId: vid } };
  const arm = armFor(vid, base.id, base.published!.growth.abTest.splitPct);
  return { store: arm === "b" ? variant : base, attribution: { visitorId: vid, abTestId: base.id, abArm: arm } };
}

const UTM = /^[\w .\-+]{1,60}$/;

/**
 * Re-derive attribution on the server from what a storefront sends, so a
 * client can't put itself in the other arm or into someone else's test.
 */
export function verifyAttribution(db: Db, shown: StoreRow, raw: { visitorId?: string | null; abTestId?: string | null; utmSource?: string | null; utmCampaign?: string | null }) {
  const visitorId = raw.visitorId && VisitorId.test(raw.visitorId) ? raw.visitorId : null;
  const utmSource = raw.utmSource && UTM.test(raw.utmSource) ? raw.utmSource.toLowerCase() : null;
  const utmCampaign = raw.utmCampaign && UTM.test(raw.utmCampaign) ? raw.utmCampaign : null;
  let abTestId: string | null = null;
  let abArm: "a" | "b" | null = null;
  if (visitorId && raw.abTestId) {
    const base = raw.abTestId === shown.id ? shown : getStore(db, raw.abTestId);
    const variant = base ? activeVariant(db, base) : null;
    if (base && variant) {
      const arm = armFor(visitorId, base.id, base.published!.growth.abTest.splitPct);
      const expected = arm === "b" ? variant.id : base.id;
      if (expected === shown.id) {
        abTestId = base.id;
        abArm = arm;
      }
    }
  }
  return { visitorId, abTestId, abArm, utmSource, utmCampaign };
}

export { getStoreBySlug };
