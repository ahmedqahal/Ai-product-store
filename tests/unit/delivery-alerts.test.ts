import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, type Db } from "@/lib/db/client";
import { orders, user } from "@/lib/db/schema";
import { funnel } from "@/lib/growth/funnel";
import { resendSender, type Email } from "@/lib/notify/email";
import { orderEmail, queueOrderAlert, sendDueAlerts, setOrderEmails } from "@/lib/notify/order-alerts";
import { deliveryStats } from "@/lib/orders/delivery-stats";
import { createCodOrder, getOrder, triageOrder, type TriageAction } from "@/lib/orders/service";
import { createStore, publishStore } from "@/lib/stores/repo";
import { blueprint } from "./fixtures";

let db: Db;
let storeId: string;
let slug: string;
let merchant: string;
let n = 0;

beforeEach(() => {
  db = createDb(":memory:");
  merchant = `M${n++}`; // a fresh id, so the in-memory rate limit doesn't carry over
  const s = createStore(db, blueprint(), { merchantId: merchant });
  publishStore(db, s.id);
  ({ id: storeId, slug } = s);
  db.insert(user).values({ id: merchant, name: "M", email: "owner@example.test", createdAt: new Date(), updatedAt: new Date() }).run();
});

const place = () => {
  const r = createCodOrder(db, { slug, tierId: "t1", customer: { name: "Sara Al-Harbi", phone: "0551234567", city: "Riyadh", address: "Al Narjis district, street 12" } }, `key-delivery-${n++}`);
  if (r.kind !== "created") throw new Error(r.kind);
  return r.order;
};
const go = (id: string, ...steps: TriageAction[]) => steps.map((a) => triageOrder(db, id, a, merchant)).at(-1)!;

describe("delivery steps", () => {
  it("goes confirmed -> shipped -> delivered and counts the cash as collected", () => {
    const o = place();
    go(o.id, "confirm");
    expect(triageOrder(db, o.id, "ship", merchant, { trackingNumber: " SMSA123 " })).toMatchObject({ status: "shipped", trackingNumber: "SMSA123", shippedAt: expect.any(Date) });
    expect(go(o.id, "deliver")).toMatchObject({ status: "delivered", paymentStatus: "paid", deliveredAt: expect.any(Date) });
  });

  it("refuses steps out of order and for another merchant", () => {
    const o = place();
    for (const a of ["ship", "deliver", "return", "undo"] as const) expect(triageOrder(db, o.id, a, merchant)).toEqual({ error: "not_allowed" });
    go(o.id, "confirm", "ship");
    expect(go(o.id, "cancel")).toEqual({ error: "not_allowed" });
    expect(triageOrder(db, o.id, "deliver", "someone-else")).toEqual({ error: "not_found" });
  });

  it("tells a refused parcel from a return after payment, and undoes one step at a time", () => {
    const refused = place();
    expect(go(refused.id, "confirm", "ship", "return")).toMatchObject({ status: "returned", paymentStatus: "unpaid" });
    expect(go(refused.id, "undo")).toMatchObject({ status: "shipped", returnedAt: null });
    const later = place();
    expect(go(later.id, "confirm", "ship", "deliver", "return")).toMatchObject({ status: "returned", paymentStatus: "refunded" });
    expect(go(later.id, "undo")).toMatchObject({ status: "delivered", paymentStatus: "paid", returnedAt: null });
    expect(go(later.id, "undo")).toMatchObject({ status: "shipped", paymentStatus: "unpaid", deliveredAt: null });
    expect(go(later.id, "undo")).toMatchObject({ status: "confirmed", shippedAt: null });
  });

  it("adds up collected cash, cash with the courier and the delivered rate", () => {
    expect(deliveryStats(db, merchant).byCurrency).toEqual([]);
    const [a, b, c, d] = [place(), place(), place(), place()];
    place(); // still waiting: not part of any total
    go(a.id, "confirm", "ship", "deliver");
    go(b.id, "confirm", "ship", "deliver");
    go(c.id, "confirm", "ship", "return");
    go(d.id, "confirm", "ship");
    expect(deliveryStats(db, merchant).byCurrency).toEqual([
      { currency: "SAR", shipped: 1, toCollect: d.total, delivered: 2, collected: a.total + b.total, returned: 1, deliveredRate: 2 / 3 },
    ]);
    expect(deliveryStats(db, "someone-else").byCurrency).toEqual([]);
    expect(funnel(db, storeId).collected).toBe(a.total + b.total);
  });
});

describe("new-order emails", () => {
  it("sends each order once, to the merchant's own address", async () => {
    const out: Email[] = [];
    const o = place();
    expect(queueOrderAlert(db, o, true)).toBe(true);
    expect(await sendDueAlerts(db, async (m) => void out.push(m))).toBe(1);
    expect(await sendDueAlerts(db, async (m) => void out.push(m))).toBe(0);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ to: "owner@example.test", idempotencyKey: `new-order/${o.id}` });
    expect(getOrder(db, o.id)!.alertStatus).toBe("sent");
  });

  it("keeps the shopper's name, phone and address out, and escapes text", () => {
    const m = orderEmail({ ...place(), city: "<b>Riyadh</b>\nBcc: x", locale: "en" }, "Fan\r\n<script>", "a@b.c", "https://app.test/");
    const all = m.subject + m.text + m.html;
    for (const s of ["Sara", "551234567", "Narjis"]) expect(all).not.toContain(s);
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;b&gt;Riyadh");
    expect(m.text).toContain("https://app.test/dashboard");
  });

  it("sends nothing when email isn't set up, is turned off, or the account has no address", async () => {
    expect(queueOrderAlert(db, place(), false)).toBe(false);
    setOrderEmails(db, merchant, false);
    expect(queueOrderAlert(db, place(), true)).toBe(false);
    setOrderEmails(db, merchant, true);
    db.update(user).set({ email: "966551234567@phone.invalid" }).where(eq(user.id, merchant)).run();
    expect(queueOrderAlert(db, place(), true)).toBe(true);
    expect(await sendDueAlerts(db, async () => { throw new Error("must not send"); })).toBe(0);
  });

  it("tries a failed email again, then gives up after five", async () => {
    const o = place();
    queueOrderAlert(db, o, true);
    const fail = async () => { throw new Error("down"); };
    for (let i = 0; i < 5; i++) await sendDueAlerts(db, fail);
    expect(db.select().from(orders).where(eq(orders.id, o.id)).get()).toMatchObject({ alertStatus: "failed", alertAttempts: 5 });
    expect(await sendDueAlerts(db, async () => {})).toBe(0);
  });

  it("calls Resend with the key, sender and idempotency key, and fails on a refusal", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("EMAIL_FROM", "Orders <orders@example.com>");
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response('{"id":"1"}', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const mail = { to: "a@b.c", subject: "s", text: "t", html: "<p>t</p>", idempotencyKey: "new-order/1" };
    await resendSender(mail);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers).toMatchObject({ authorization: "Bearer re_test", "idempotency-key": "new-order/1" });
    expect(JSON.parse(String(init.body))).toMatchObject({ from: "Orders <orders@example.com>", to: "a@b.c", subject: "s" });
    vi.stubGlobal("fetch", async () => new Response("domain not verified", { status: 403 }));
    await expect(resendSender(mail)).rejects.toThrow("email_http_403");
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
