import { and, eq } from "drizzle-orm";
import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { orders, stores } from "@/lib/db/schema";
import { rateLimit } from "@/lib/guard/rate-limit";
import { json, problem } from "@/lib/http/json";
import { syncOrder } from "@/lib/integrations/sync";

/** Send (or re-send) a confirmed order to the linked Shopify/Salla/Zid store. */
export async function POST(req: Request, ctx: RouteContext<"/api/admin/orders/[id]/sync">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const rl = rateLimit("platform", auth.merchant.id);
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
  const { id } = await ctx.params;
  const db = getDb();
  const row = db
    .select({ o: orders, s: stores })
    .from(orders)
    .innerJoin(stores, eq(stores.id, orders.storeId))
    .where(and(eq(orders.id, id), eq(stores.merchantId, auth.merchant.id)))
    .get();
  if (!row) return problem(404, "not_found");
  if (row.o.status !== "confirmed") return problem(409, "confirm_first");
  if (!row.s.platformLink) return problem(409, "store_not_linked");
  const status = await syncOrder(db, id);
  const after = db.select().from(orders).where(eq(orders.id, id)).get()!;
  return json({ id, syncStatus: status, externalOrderId: after.externalOrderId, syncError: after.syncError });
}
