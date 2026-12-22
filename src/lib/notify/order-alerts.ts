import "server-only";
import { and, eq, gte, lt } from "drizzle-orm";
import type { Currency, Locale } from "@/lib/blueprint/schema";
import type { Db } from "@/lib/db/client";
import { merchantSettings, orders, stores, user, type OrderRow } from "@/lib/db/schema";
import { rateLimit } from "@/lib/guard/rate-limit";
import { formatMoney } from "@/lib/money";
import { emailConfigured, resendSender, type Email, type EmailSender } from "./email";

const MAX_ATTEMPTS = 5;

export function orderEmailsOn(db: Db, merchantId: string): boolean {
  return db.select().from(merchantSettings).where(eq(merchantSettings.merchantId, merchantId)).get()?.orderEmails ?? true;
}

export function setOrderEmails(db: Db, merchantId: string, on: boolean): void {
  const row = { merchantId, orderEmails: on, updatedAt: new Date() };
  db.insert(merchantSettings).values(row).onConflictDoUpdate({ target: merchantSettings.merchantId, set: row }).run();
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim();

const L = {
  ar: {
    subject: (p: string, total: string) => `طلب جديد: ${p} · ${total}`,
    title: "وصلك طلب جديد",
    order: "رقم الطلب", item: "المنتج", total: "الإجمالي (عند الاستلام)", city: "المدينة", risk: "الخطورة",
    levels: { low: "منخفضة", medium: "متوسطة", high: "عالية" },
    open: "افتح الطلب وأكّده",
    off: "لإيقاف هذه الرسائل، افتح لوحة التحكم وألغِ خيار البريد.",
  },
  en: {
    subject: (p: string, total: string) => `New order: ${p} · ${total}`,
    title: "You have a new order",
    order: "Order number", item: "Item", total: "Total (on delivery)", city: "City", risk: "Risk",
    levels: { low: "Low", medium: "Medium", high: "High" },
    open: "Open and confirm it",
    off: "To stop these emails, turn them off in your dashboard.",
  },
};

/** The alert. Leaves out the shopper's name, phone and address: those stay behind sign-in. */
export function orderEmail(order: OrderRow, product: string, to: string, baseUrl: string): Email {
  const locale: Locale = order.locale === "en" ? "en" : "ar";
  const d = L[locale];
  const total = formatMoney(order.total, order.currency as Currency, locale);
  const link = `${baseUrl.replace(/\/+$/, "")}/dashboard`;
  const rows: [string, string][] = [
    [d.order, order.id],
    [d.item, `${oneLine(product)}${order.variantLabel ? ` · ${oneLine(order.variantLabel)}` : ""} × ${order.qty}`],
    [d.total, total],
    [d.city, oneLine(order.city)],
    [d.risk, d.levels[order.riskLevel]],
  ];
  return {
    to,
    subject: d.subject(oneLine(product), total).slice(0, 200),
    text: [d.title, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", `${d.open}: ${link}`, "", d.off].join("\n"),
    html: `<div dir="${locale === "ar" ? "rtl" : "ltr"}" lang="${locale}" style="font-family:Tahoma,Arial,sans-serif;max-width:480px;margin:0 auto;color:#18181b">
<h1 style="font-size:20px">${d.title}</h1>
<table style="width:100%;border-collapse:collapse;font-size:15px">${rows
      .map(([k, v]) => `<tr><td style="padding:6px 0;color:#52525b">${k}</td><td style="padding:6px 0;font-weight:bold"><bdi>${esc(v)}</bdi></td></tr>`)
      .join("")}</table>
<p style="margin:24px 0"><a href="${esc(link)}" style="background:#0f766e;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${d.open}</a></p>
<p style="font-size:12px;color:#71717a">${d.off}</p></div>`,
    idempotencyKey: `new-order/${order.id}`,
  };
}

/** Mark a new order for an alert. Returns whether there is something to send. */
export function queueOrderAlert(db: Db, order: OrderRow, configured = emailConfigured()): boolean {
  if (!configured) return false;
  const store = db.select({ m: stores.merchantId }).from(stores).where(eq(stores.id, order.storeId)).get();
  if (!store || !orderEmailsOn(db, store.m)) return false;
  db.update(orders).set({ alertStatus: "pending" }).where(eq(orders.id, order.id)).run();
  return true;
}

/**
 * Send every waiting alert. A failed one is tried again on the next pass, up
 * to 5 times, and dropped after a day. At most 60 an hour per merchant, so a
 * flood of fake orders can't flood the inbox.
 */
export async function sendDueAlerts(db: Db, send: EmailSender = resendSender, now = new Date()): Promise<number> {
  const due = db
    .select({ o: orders, s: stores, email: user.email })
    .from(orders)
    .innerJoin(stores, eq(stores.id, orders.storeId))
    .innerJoin(user, eq(user.id, stores.merchantId))
    .where(and(eq(orders.alertStatus, "pending"), lt(orders.alertAttempts, MAX_ATTEMPTS), gte(orders.createdAt, new Date(now.getTime() - 86400_000))))
    .limit(20)
    .all();
  let sent = 0;
  for (const { o, s, email } of due) {
    if (email.endsWith("@phone.invalid")) {
      db.update(orders).set({ alertStatus: "none" }).where(eq(orders.id, o.id)).run();
      continue;
    }
    if (!rateLimit("orderEmail", s.merchantId).ok) continue;
    // Claim this attempt first, so an overlapping pass skips it.
    const attempts = o.alertAttempts + 1;
    const claimed = db
      .update(orders)
      .set({ alertAttempts: attempts })
      .where(and(eq(orders.id, o.id), eq(orders.alertStatus, "pending"), eq(orders.alertAttempts, o.alertAttempts)))
      .run().changes;
    if (!claimed) continue;
    try {
      await send(orderEmail(o, (s.published ?? s.draft).product.name, email, process.env.BETTER_AUTH_URL ?? "http://localhost:3000"));
      db.update(orders).set({ alertStatus: "sent" }).where(eq(orders.id, o.id)).run();
      sent++;
    } catch (e) {
      console.error(`[alerts] order ${o.id} attempt ${attempts}:`, e instanceof Error ? e.message : e);
      if (attempts >= MAX_ATTEMPTS) db.update(orders).set({ alertStatus: "failed" }).where(eq(orders.id, o.id)).run();
    }
  }
  return sent;
}

const g = globalThis as unknown as { __alertTimer?: ReturnType<typeof setInterval> };

/** One retry timer per process, like the webhooks one. Starts with the first alert after a restart. */
export function startAlertTimer(getDb: () => Db) {
  if (g.__alertTimer || process.env.NODE_ENV === "test") return;
  g.__alertTimer = setInterval(() => {
    sendDueAlerts(getDb()).catch((e) => console.error("[alerts] sweep failed:", e));
  }, 60_000);
  g.__alertTimer.unref?.();
}
