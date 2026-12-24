import { after } from "next/server";
import { z } from "zod";
import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { abResults, funnel } from "@/lib/growth/funnel";
import { addDomain, cnameTarget, listDomains, removeDomain, rootDomain, setSubdomain, verifyDomain, VERIFY_PREFIX } from "@/lib/growth/domains";
import { adStatus, AD_PLATFORMS, removeAdToken, saveAdToken } from "@/lib/growth/ad-events";
import { activeVariant } from "@/lib/growth/storefront";
import { deliverDue, enqueue, ensureSecret, recentDeliveries, rotateSecret } from "@/lib/growth/webhooks";
import { rateLimit } from "@/lib/guard/rate-limit";
import { json, problem, readJson } from "@/lib/http/json";
import { getOwnedStore, listStores } from "@/lib/stores/repo";

/** Everything the editor's Growth tab shows for one store. */
export async function GET(req: Request, ctx: RouteContext<"/api/stores/[id]/growth">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  const db = getDb();
  const store = getOwnedStore(db, id, auth.merchant.id);
  if (!store) return problem(404, "not_found");
  const days = Math.min(90, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 30));
  const variant = activeVariant(db, store);
  return json({
    funnel: funnel(db, id, days),
    ab: variant ? { variant: { id: variant.id, slug: variant.slug, name: variant.published!.product.name }, results: abResults(db, store.id, [store.id, variant.id]) } : null,
    otherStores: listStores(db, auth.merchant.id)
      .filter((s) => s.id !== id)
      .map((s) => ({ id: s.id, name: (s.published ?? s.draft).product.name, published: Boolean(s.published) })),
    ads: adStatus(db, auth.merchant.id, store.draft),
    webhook: { secret: ensureSecret(db, store), deliveries: recentDeliveries(db, id) },
    address: { slug: store.slug, subdomain: store.subdomain, rootDomain: rootDomain(), cnameTarget: cnameTarget(), verifyPrefix: VERIFY_PREFIX },
    domains: listDomains(db, id).map((d) => ({ domain: d.domain, token: d.token, verified: Boolean(d.verifiedAt), lastCheckError: d.lastCheckError })),
  });
}

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("set_subdomain"), subdomain: z.string().trim().toLowerCase().max(30).nullable() }),
  z.object({ action: z.literal("add_domain"), domain: z.string().max(260) }),
  z.object({ action: z.literal("verify_domain"), domain: z.string().max(260) }),
  z.object({ action: z.literal("remove_domain"), domain: z.string().max(260) }),
  z.object({ action: z.literal("webhook_test") }),
  z.object({ action: z.literal("webhook_rotate") }),
  /** null removes it. Kept with the pixel ID it belongs to. */
  z.object({ action: z.literal("ad_token"), platform: z.enum(AD_PLATFORMS), token: z.string().trim().min(10).max(1000).regex(/^[\x21-\x7e]+$/).nullable() }),
]);

export async function POST(req: Request, ctx: RouteContext<"/api/stores/[id]/growth">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  const db = getDb();
  const store = getOwnedStore(db, id, auth.merchant.id);
  if (!store) return problem(404, "not_found");
  const body = await readJson(req, Action, 2_000);
  if (!body.ok) return body.res;
  const a = body.data;

  switch (a.action) {
    case "set_subdomain": {
      const out = setSubdomain(db, id, a.subdomain || null);
      return "error" in out ? problem(out.error === "taken" ? 409 : 400, `subdomain_${out.error}`) : json({ subdomain: a.subdomain || null });
    }
    case "add_domain": {
      const out = addDomain(db, id, a.domain);
      return "error" in out ? problem(out.error === "taken" ? 409 : 400, `domain_${out.error}`) : json(out, 201);
    }
    case "verify_domain": {
      const rl = rateLimit("domains", auth.merchant.id);
      if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
      const out = await verifyDomain(db, id, a.domain.toLowerCase());
      if ("error" in out) return problem(404, "not_found");
      return json({ domain: out.domain!.domain, verified: Boolean(out.domain!.verifiedAt), lastCheckError: out.domain!.lastCheckError });
    }
    case "remove_domain":
      return removeDomain(db, id, a.domain.toLowerCase()) ? json({ removed: true }) : problem(404, "not_found");
    case "webhook_test": {
      const deliveryId = enqueue(db, store, "test.ping", { storeId: id, message: "Test event from your store." });
      if (!deliveryId) return problem(422, "no_webhook_url");
      after(() => deliverDue(db).catch((e) => console.error("[webhooks]", e)));
      return json({ deliveryId }, 202);
    }
    case "ad_token": {
      const pixelId = store.draft.growth.pixels[a.platform];
      if (!pixelId) return problem(422, "no_pixel_id");
      if (a.token) saveAdToken(db, auth.merchant.id, a.platform, pixelId, a.token);
      else removeAdToken(db, auth.merchant.id, a.platform, pixelId);
      return json({ on: Boolean(a.token) });
    }
    case "webhook_rotate":
      return json({ secret: rotateSecret(db, id) });
  }
}
