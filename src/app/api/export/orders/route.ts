import { and, desc, eq, inArray } from "drizzle-orm";
import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { orders, stores } from "@/lib/db/schema";
import { EXPORT_COLUMNS, orderRow, toCsv, toXlsx } from "@/lib/growth/export";
import { rateLimit } from "@/lib/guard/rate-limit";
import { problem } from "@/lib/http/json";

/** GET /api/export/orders?format=csv|xlsx[&storeId=st_…] — the merchant's own orders (latest 10,000). */
export async function GET(req: Request) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const rl = rateLimit("export", auth.merchant.id);
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
  const q = new URL(req.url).searchParams;
  const format = q.get("format") === "xlsx" ? "xlsx" : "csv";
  const storeId = q.get("storeId");
  const db = getDb();
  const owned = db
    .select({ id: stores.id, draft: stores.draft, published: stores.published })
    .from(stores)
    .where(storeId ? and(eq(stores.merchantId, auth.merchant.id), eq(stores.id, storeId)) : eq(stores.merchantId, auth.merchant.id))
    .all();
  if (storeId && owned.length === 0) return problem(404, "not_found");
  const names = new Map(owned.map((s) => [s.id, (s.published ?? s.draft).product.name]));
  const rows = owned.length
    ? db.select().from(orders).where(inArray(orders.storeId, [...names.keys()])).orderBy(desc(orders.createdAt)).limit(10_000).all()
    : [];
  const data = rows.map((o) => orderRow(o, names.get(o.storeId) ?? ""));
  const stamp = new Date().toISOString().slice(0, 10);
  const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
  if (format === "xlsx") {
    return new Response(new Uint8Array(toXlsx(EXPORT_COLUMNS, data)), {
      headers: { ...headers, "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="orders-${stamp}.xlsx"` },
    });
  }
  return new Response(toCsv(EXPORT_COLUMNS, data), {
    headers: { ...headers, "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="orders-${stamp}.csv"` },
  });
}
