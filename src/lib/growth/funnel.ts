import { and, eq, gte, inArray, ne, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { events, orders, type FunnelStep } from "@/lib/db/schema";
import { readout, type AbReadout, type ArmStats } from "./ab";

export const VisitorId = /^[A-Za-z0-9_-]{16,40}$/;

export type Attribution = {
  visitorId?: string | null;
  abTestId?: string | null;
  abArm?: "a" | "b" | null;
  utmSource?: string | null;
};

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Record a funnel step once per visitor per day. Returns false if it was already counted. */
export function recordEvent(db: Db, storeId: string, type: FunnelStep, attr: Attribution & { visitorId: string }, now = new Date()): boolean {
  const res = db
    .insert(events)
    .values({
      storeId,
      type,
      visitorId: attr.visitorId,
      day: day(now),
      abTestId: attr.abTestId ?? null,
      abArm: attr.abArm ?? null,
      utmSource: attr.utmSource ?? null,
      createdAt: now,
    })
    .onConflictDoNothing()
    .run();
  return res.changes > 0;
}

export type Funnel = {
  days: number;
  steps: { view: number; cta: number; checkout: number; order: number };
  revenue: number; // minor units, orders not cancelled/returned
  collected: number; // minor units, delivered orders only
  currency: string | null;
  bySource: { source: string; visitors: number; orders: number }[];
};

/**
 * Unique visitors per step over the last `days`, plus orders and revenue.
 * Orders come from the orders table (all orders, not only tracked visitors),
 * so the order count matches the dashboard.
 */
export function funnel(db: Db, storeId: string, days = 30, now = new Date()): Funnel {
  const since = new Date(now.getTime() - days * 86400_000);
  const stepRows = db
    .select({ type: events.type, n: sql<number>`count(distinct ${events.visitorId})` })
    .from(events)
    .where(and(eq(events.storeId, storeId), gte(events.createdAt, since)))
    .groupBy(events.type)
    .all();
  const steps = { view: 0, cta: 0, checkout: 0, order: 0 };
  for (const r of stepRows) steps[r.type] = r.n;

  const live = and(eq(orders.storeId, storeId), gte(orders.createdAt, since), ne(orders.status, "cancelled"), ne(orders.status, "returned"));
  const o = db.select({ n: sql<number>`count(*)`, rev: sql<number>`coalesce(sum(${orders.total}), 0)`, paid: sql<number>`coalesce(sum(case when ${orders.status} = 'delivered' then ${orders.total} end), 0)`, cur: sql<string | null>`max(${orders.currency})` }).from(orders).where(live).get();
  steps.order = o?.n ?? 0;

  const views = db
    .select({ source: sql<string>`coalesce(${events.utmSource}, 'direct')`, n: sql<number>`count(distinct ${events.visitorId})` })
    .from(events)
    .where(and(eq(events.storeId, storeId), eq(events.type, "view"), gte(events.createdAt, since)))
    .groupBy(sql`1`)
    .all();
  const ords = db
    .select({ source: sql<string>`coalesce(${orders.utmSource}, 'direct')`, n: sql<number>`count(*)` })
    .from(orders)
    .where(live)
    .groupBy(sql`1`)
    .all();
  const map = new Map<string, { source: string; visitors: number; orders: number }>();
  for (const v of views) map.set(v.source, { source: v.source, visitors: v.n, orders: 0 });
  for (const r of ords) map.set(r.source, { ...(map.get(r.source) ?? { source: r.source, visitors: 0 }), orders: r.n });
  const bySource = [...map.values()].sort((x, y) => y.visitors - x.visitors).slice(0, 10);

  return { days, steps, revenue: o?.rev ?? 0, collected: o?.paid ?? 0, currency: o?.cur ?? null, bySource };
}

/**
 * A/B results for a test (the test id is the A store's id). Visitors are
 * unique viewers per arm; orders and revenue are attributed by the arm the
 * visitor was shown, across both stores.
 */
export function abResults(db: Db, testId: string, storeIds: string[]): AbReadout {
  const arms: Record<"a" | "b", ArmStats> = { a: { visitors: 0, orders: 0, revenue: 0 }, b: { visitors: 0, orders: 0, revenue: 0 } };
  const v = db
    .select({ arm: events.abArm, n: sql<number>`count(distinct ${events.visitorId})` })
    .from(events)
    .where(and(eq(events.abTestId, testId), eq(events.type, "view")))
    .groupBy(events.abArm)
    .all();
  for (const r of v) if (r.arm) arms[r.arm].visitors = r.n;
  const o = db
    .select({ arm: orders.abArm, n: sql<number>`count(*)`, rev: sql<number>`coalesce(sum(${orders.total}), 0)` })
    .from(orders)
    .where(and(eq(orders.abTestId, testId), inArray(orders.storeId, storeIds), ne(orders.status, "cancelled")))
    .groupBy(orders.abArm)
    .all();
  for (const r of o) if (r.arm) Object.assign(arms[r.arm], { orders: r.n, revenue: r.rev });
  return readout(arms.a, arms.b);
}
