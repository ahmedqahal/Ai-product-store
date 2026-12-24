import "server-only";
import { cookies } from "next/headers";
import { StoreView } from "@/components/store/StoreView";
import type { Db } from "@/lib/db/client";
import type { StoreRow } from "@/lib/db/schema";
import { getSeller } from "@/lib/seller/repo";
import { resolveStorefront, VISITOR_COOKIE } from "./storefront";

/** Render a published store for this visitor (A/B arm from the visitor cookie). */
export async function StorefrontFor({ db, base }: { db: Db; base: StoreRow }) {
  const vid = (await cookies()).get(VISITOR_COOKIE)?.value;
  const { store, attribution } = resolveStorefront(db, base, vid);
  return (
    <StoreView
      bp={store.published!}
      slug={store.slug}
      mode="live"
      seller={getSeller(db, store.merchantId)}
      tracking={{ visitorId: attribution.visitorId ?? null, abTestId: attribution.abTestId ?? null }}
    />
  );
}
