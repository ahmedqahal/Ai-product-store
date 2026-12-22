import { and, eq, gte, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { orders, stores } from "@/lib/db/schema";

export type DeliveryStats = {
  days: number;
  /** One row per currency, because amounts in different currencies can't be added up. */
  byCurrency: {
    currency: string;
    /** Orders on the way, and the cash the courier still has to collect. */
    shipped: number;
    toCollect: number;
    delivered: number;
    /** Cash collected on delivered orders, minor units. */
    collected: number;
    returned: number;
    /** delivered / (delivered + returned); null until one of them has happened. */
    deliveredRate: number | null;
  }[];
};

/** What happened to this merchant's orders placed in the last `days`. */
export function deliveryStats(db: Db, merchantId: string, days = 30, now = new Date()): DeliveryStats {
  const since = new Date(now.getTime() - days * 86400_000);
  const n = (status: string) => sql<number>`coalesce(sum(${orders.status} = ${status}), 0)`;
  const money = (status: string) => sql<number>`coalesce(sum(case when ${orders.status} = ${status} then ${orders.total} end), 0)`;
  const rows = db
    .select({
      currency: orders.currency,
      shipped: n("shipped"),
      toCollect: money("shipped"),
      delivered: n("delivered"),
      collected: money("delivered"),
      returned: n("returned"),
    })
    .from(orders)
    .innerJoin(stores, eq(stores.id, orders.storeId))
    .where(and(eq(stores.merchantId, merchantId), gte(orders.createdAt, since)))
    .groupBy(orders.currency)
    .all();
  return {
    days,
    byCurrency: rows
      .filter((r) => r.shipped + r.delivered + r.returned > 0)
      .map((r) => ({ ...r, deliveredRate: r.delivered + r.returned > 0 ? r.delivered / (r.delivered + r.returned) : null })),
  };
}
