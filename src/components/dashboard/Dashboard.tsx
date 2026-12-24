"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth/client";
import type { SellerField } from "@/lib/seller/schema";
import type { Currency, Locale } from "@/lib/blueprint/schema";
import type { DeliveryStats } from "@/lib/orders/delivery-stats";
import { FLAG_LABELS, type RiskFlag } from "@/lib/cod-shield/score";
import { dirOf } from "@/lib/i18n/dict";
import { formatMoney } from "@/lib/money";
import { normalizeNationalAddress } from "@/lib/orders/national-address";

type StoreItem = { id: string; slug: string; name: string; locale: Locale; layoutMode: string; published: boolean };
type OrderItem = {
  id: string;
  storeId: string;
  createdAt: string;
  customerName: string;
  phone: string;
  city: string;
  address: string;
  nationalAddress: string | null;
  /** Colour / size the shopper chose. */
  variantLabel: string | null;
  qty: number;
  total: number;
  currency: string;
  status: string;
  riskScore: number;
  riskLevel: "low" | "medium" | "high";
  flags: string[];
  trackingNumber: string | null;
  confirmationStatus: "unverified" | "otp_verified" | "confirmed" | "flagged";
  /** Phase 6: copy in the linked Shopify/Salla/Zid store. */
  syncStatus: "none" | "pending" | "synced" | "failed" | "needs_setup";
  syncError: string | null;
  linked: boolean;
};

const L = {
  en: {
    title: "Dashboard", stores: "Stores", orders: "COD orders", create: "+ New store", brand: "Brand kit", business: "Business details",
    missing: (f: SellerField[]) => `Your published stores don't show: ${f.map((k) => ({ name: "seller name", crNumber: "commercial registration number", address: "address", contact: "phone or email", returns: "return policy" })[k]).join(", ")}.`, addDetails: "Add them", exportCsv: "Export CSV", exportXlsx: "Export Excel", edit: "Edit", view: "View", draft: "Draft",
    all: "All", high: "High risk", medium: "Medium", low: "Low", needsAction: "Needs action",
    risk: "Risk", customer: "Customer", total: "Total", confirmation: "Confirmation", status: "Status", actions: "Actions",
    signOut: "Sign out", confirm: "Mark confirmed", hold: "Flag / hold", cancel: "Cancel", ship: "Mark shipped", deliver: "Delivered, cash collected", return: "Returned / refused", undo: "Undo last step", toShip: "To ship", onWay: "On the way", tracking: "Tracking number", trackingPh: "Tracking no. (optional)", actFailed: "That didn't work. Refresh and try again.",
    delivery: "Delivery, last 30 days", collected: "Cash collected", toCollect: "Still with the courier", rate: "Delivered rate", rateOf: (d: number, t: number) => `${d} of ${t} finished deliveries`, orderCount: (n: number) => `${n} ${n === 1 ? "order" : "orders"}`, noRate: "No finished deliveries yet",
    emailMe: (to: string) => `Email me each new order (${to})`, emailOff: "New-order emails aren't set up on this server yet.", none: "No orders yet.",
    conf: { unverified: "Unverified", otp_verified: "OTP verified", confirmed: "Confirmed", flagged: "Flagged" },
    st: { pending_confirmation: "Pending", confirmed: "Confirmed", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled", returned: "Returned" } as Record<string, string>,
    lv: { low: "Low", medium: "Medium", high: "High" },
    na: "National address", naMissing: "No national address", naSave: "Save", naBad: "4 letters then 4 numbers", naFail: "Not saved. Try again.",
    integrations: "Integrations", resync: "Send to platform",
    sync: { none: "", pending: "Sending…", synced: "In platform", failed: "Sync failed", needs_setup: "Sync needs setup" } as Record<string, string>,
  },
  ar: {
    title: "لوحة التحكم", stores: "المتاجر", orders: "طلبات الدفع عند الاستلام", create: "+ متجر جديد", brand: "هوية العلامة", business: "بيانات النشاط",
    missing: (f: SellerField[]) => `متاجرك المنشورة لا تعرض: ${f.map((k) => ({ name: "اسم البائع", crNumber: "رقم السجل التجاري", address: "العنوان", contact: "الهاتف أو البريد", returns: "سياسة الاسترجاع" })[k]).join("، ")}.`, addDetails: "أضفها الآن", exportCsv: "تصدير CSV", exportXlsx: "تصدير Excel", edit: "تعديل", view: "عرض", draft: "مسودة",
    all: "الكل", high: "خطورة عالية", medium: "متوسطة", low: "منخفضة", needsAction: "تحتاج إجراء",
    risk: "الخطورة", customer: "العميل", total: "الإجمالي", confirmation: "التأكيد", status: "الحالة", actions: "إجراءات",
    signOut: "تسجيل الخروج", confirm: "تأكيد الطلب", hold: "تعليق / تمييز", cancel: "إلغاء", ship: "تم الشحن", deliver: "تم التسليم والتحصيل", return: "مرتجع / مرفوض", undo: "تراجع عن آخر خطوة", toShip: "جاهزة للشحن", onWay: "في الطريق", tracking: "رقم التتبع", trackingPh: "رقم التتبع (اختياري)", actFailed: "لم ينجح ذلك. حدّث الصفحة وحاول مرة أخرى.",
    delivery: "التوصيل، آخر 30 يومًا", collected: "النقد المحصّل", toCollect: "لدى شركة الشحن", rate: "نسبة التسليم", rateOf: (d: number, t: number) => `${d} من ${t} شحنات منتهية`, orderCount: (n: number) => `عدد الطلبات: ${n}`, noRate: "لا توجد شحنات منتهية بعد",
    emailMe: (to: string) => `أرسل لي بريدًا عند كل طلب جديد (${to})`, emailOff: "رسائل الطلبات الجديدة غير مفعّلة على الخادم بعد.", none: "لا توجد طلبات بعد.",
    conf: { unverified: "غير موثّق", otp_verified: "موثّق برمز", confirmed: "مؤكَّد", flagged: "مُعلَّم" },
    st: { pending_confirmation: "بانتظار التأكيد", confirmed: "مؤكَّد", shipped: "تم الشحن", delivered: "تم التسليم", cancelled: "ملغي", returned: "مرتجع" } as Record<string, string>,
    lv: { low: "منخفضة", medium: "متوسطة", high: "عالية" },
    na: "العنوان الوطني", naMissing: "بدون عنوان وطني", naSave: "حفظ", naBad: "4 أحرف إنجليزية ثم 4 أرقام", naFail: "لم يُحفظ. حاول مرة أخرى.",
    integrations: "الربط بالمنصات", resync: "أرسل إلى المنصة",
    sync: { none: "", pending: "جارٍ الإرسال…", synced: "في المنصة", failed: "فشل الإرسال", needs_setup: "الإرسال يحتاج إعداداً" } as Record<string, string>,
  },
};

const levelCls = { low: "bg-emerald-100 text-emerald-800", medium: "bg-amber-100 text-amber-900", high: "bg-red-100 text-red-800" };

type Action = "confirm" | "hold" | "cancel" | "ship" | "deliver" | "return" | "undo";
type Filter = "all" | "action" | "toShip" | "onWay" | "high" | "medium" | "low";
const BY_STATUS = { action: "pending_confirmation", toShip: "confirmed", onWay: "shipped" } as const;

/** Buttons per status. The server has the final say (ALLOWED_ACTIONS in lib/orders/service.ts). */
const BUTTONS: Record<string, Action[]> = {
  pending_confirmation: ["confirm", "hold", "cancel"],
  confirmed: ["ship", "hold", "cancel"],
  shipped: ["deliver", "return", "undo"],
  delivered: ["return", "undo"],
  returned: ["undo"],
};
const actionCls: Record<Action, string> = {
  confirm: "bg-teal-700 text-white",
  ship: "bg-teal-700 text-white",
  deliver: "bg-teal-700 text-white",
  hold: "border border-amber-500 text-amber-800",
  cancel: "border border-red-300 text-red-700",
  return: "border border-red-300 text-red-700",
  undo: "text-zinc-600 hover:bg-zinc-100",
};

/** Stores list, delivery totals, and COD orders from confirmation (COD Shield) to delivery. */
export function Dashboard({
  stores,
  orders: initial,
  stats,
  alerts,
  missingDetails,
  merchant,
}: {
  stores: StoreItem[];
  orders: OrderItem[];
  stats: DeliveryStats;
  /** New-order emails: where they go, whether the server can send, and the merchant's choice. */
  alerts: { email: string; available: boolean; on: boolean };
  /** Seller details shoppers can't see yet. */
  missingDetails: SellerField[];
  merchant: { name: string; contact: string };
}) {
  const router = useRouter();
  const [lang, setLang] = useState<Locale>("ar");
  const [orders, setOrders] = useState(initial);
  // A refresh brings a new list from the server: take it over the local copy.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setOrders(initial);
  }
  const [filter, setFilter] = useState<Filter>("action");
  const [emailsOn, setEmailsOn] = useState(alerts.on);
  const [actError, setActError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Rows acted on stay visible in the current filter so the merchant sees the result.
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const d = L[lang];
  const waiting = orders.filter((o) => o.status === "pending_confirmation").length;

  // New orders show up without reloading, and the tab title counts the ones waiting.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden && busy === null) router.refresh();
    }, 30_000);
    return () => clearInterval(timer);
  }, [router, busy]);
  useEffect(() => {
    document.title = waiting > 0 ? `(${waiting}) ${d.title}` : d.title;
  }, [waiting, d.title]);

  const storeName = useMemo(() => Object.fromEntries(stores.map((s) => [s.id, s.name])), [stores]);

  const shown = orders.filter((o) => {
    if (filter === "all" || touched.has(o.id)) return true;
    if (filter in BY_STATUS) return o.status === BY_STATUS[filter as keyof typeof BY_STATUS];
    return o.riskLevel === filter;
  });

  async function act(id: string, action: Action, trackingNumber?: string) {
    setBusy(id + action);
    setActError(null);
    const res = await fetch(`/api/admin/orders/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, trackingNumber: trackingNumber || undefined }),
    }).catch(() => null);
    if (res?.ok) {
      const out = await res.json();
      setOrders((prev) =>
        prev.map((o) => (o.id === id ? { ...o, status: out.status, confirmationStatus: out.confirmationStatus, trackingNumber: out.trackingNumber, syncStatus: out.syncing ? "pending" : o.syncStatus } : o)),
      );
      setTouched((prev) => new Set(prev).add(id));
      router.refresh(); // the delivery totals come from the server
    } else setActError(id);
    setBusy(null);
  }

  async function toggleEmails(on: boolean) {
    setEmailsOn(on);
    const res = await fetch("/api/merchant/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ orderEmails: on }),
    }).catch(() => null);
    if (!res?.ok) setEmailsOn(!on);
  }

  async function resync(id: string) {
    setBusy(id + "sync");
    const res = await fetch(`/api/admin/orders/${id}/sync`, { method: "POST" }).catch(() => null);
    if (res?.ok) {
      const out = (await res.json()) as { syncStatus: OrderItem["syncStatus"]; syncError: string | null };
      setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, syncStatus: out.syncStatus, syncError: out.syncError } : o)));
    }
    setBusy(null);
  }

  return (
    <main dir={dirOf(lang)} lang={lang} className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-8 px-4 py-8">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{d.title}</h1>
          <p data-testid="merchant" className="text-sm text-zinc-600" dir="auto">{merchant.name}{merchant.contact && merchant.contact !== merchant.name ? ` · ${merchant.contact}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await authClient.signOut();
              router.replace("/sign-in");
            }}
            className="rounded-lg px-3 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100"
          >
            {d.signOut}
          </button>
          <button type="button" onClick={() => setLang(lang === "ar" ? "en" : "ar")} className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm">
            {lang === "ar" ? "English" : "العربية"}
          </button>
          <Link href="/business" className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm" data-testid="business-link">{d.business}</Link>
          <Link href="/brand" className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm" data-testid="brand-link">{d.brand}</Link>
          <Link href="/integrations" className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm" data-testid="integrations-link">{d.integrations}</Link>
          <Link href="/create" className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white">{d.create}</Link>
        </div>
      </header>

      {missingDetails.length > 0 && stores.some((s) => s.published) && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="missing-details">
          {d.missing(missingDetails)} <Link href="/business" className="font-semibold underline underline-offset-2">{d.addDetails}</Link>
        </p>
      )}

      <section>
        <h2 className="mb-3 text-lg font-semibold">{d.stores}</h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {stores.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 p-3">
              <div className="min-w-0">
                <p className="truncate font-medium" lang={s.locale}>{s.name}</p>
                <p className="text-xs text-zinc-500">{s.layoutMode} · {s.published ? `/s/${s.slug}` : d.draft}</p>
              </div>
              <div className="flex shrink-0 gap-2 text-sm">
                <Link href={`/editor/${s.id}`} className="text-teal-700 hover:underline">{d.edit}</Link>
                {s.published && <a href={`/s/${s.slug}`} target="_blank" rel="noreferrer" className="text-zinc-500 hover:underline">{d.view}</a>}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {stats.byCurrency.length > 0 && (
        <section data-testid="delivery-stats">
          <h2 className="mb-3 text-lg font-semibold">{d.delivery}</h2>
          {stats.byCurrency.map((s) => {
            const done = s.delivered + s.returned;
            return (
              <dl key={s.currency} className="mb-2 grid gap-2 sm:grid-cols-3">
                <Stat label={d.collected} value={formatMoney(s.collected, s.currency as Currency, lang)} note={d.orderCount(s.delivered)} testId="stat-collected" />
                <Stat label={d.toCollect} value={formatMoney(s.toCollect, s.currency as Currency, lang)} note={d.orderCount(s.shipped)} testId="stat-to-collect" />
                <Stat label={d.rate} value={s.deliveredRate === null ? "–" : `${Math.round(s.deliveredRate * 100)}%`} note={done > 0 ? d.rateOf(s.delivered, done) : d.noRate} testId="stat-rate" />
              </dl>
            );
          })}
        </section>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold">{d.orders}</h2>
            <a href="/api/export/orders?format=csv" className="text-sm text-teal-700 hover:underline" data-testid="dash-export-csv">{d.exportCsv}</a>
            <a href="/api/export/orders?format=xlsx" className="text-sm text-teal-700 hover:underline">{d.exportXlsx}</a>
          </div>
          <div className="flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1 text-sm">
            {(["action", "toShip", "onWay", "high", "medium", "low", "all"] as const).map((f) => (
              <button key={f} type="button" onClick={() => {
                  setFilter(f);
                  setTouched(new Set());
                }} className={`rounded-md px-2.5 py-1 ${filter === f ? "bg-white font-semibold shadow" : "text-zinc-500"}`}>
                {f === "action" ? d.needsAction : d[f]}
              </button>
            ))}
          </div>
        </div>

        {alerts.available ? (
          <label className="mb-3 flex w-fit items-center gap-2 text-sm">
            <input type="checkbox" data-testid="order-emails" checked={emailsOn} onChange={(e) => toggleEmails(e.target.checked)} />
            {d.emailMe(alerts.email)}
          </label>
        ) : (
          <p className="mb-3 text-xs text-zinc-500" data-testid="order-emails-off">{d.emailOff}</p>
        )}

        {shown.length === 0 ? (
          <p className="text-sm text-zinc-500">{d.none}</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-zinc-200">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="p-3 text-start">{d.risk}</th>
                  <th className="p-3 text-start">{d.customer}</th>
                  <th className="p-3 text-start">{d.total}</th>
                  <th className="p-3 text-start">{d.confirmation}</th>
                  <th className="p-3 text-start">{d.status}</th>
                  <th className="p-3 text-start">{d.actions}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((o) => {
                  return (
                    <tr key={o.id} className="border-t border-zinc-200 align-top" data-testid={`order-row-${o.id}`}>
                      <td className="p-3">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${levelCls[o.riskLevel]}`} data-testid="risk-level">
                          {d.lv[o.riskLevel]} · {o.riskScore}
                        </span>
                        {o.flags.length > 0 && (
                          <ul className="mt-2 flex flex-col gap-0.5 text-xs text-zinc-600">
                            {o.flags.map((f) => (
                              <li key={f}>• {FLAG_LABELS[f as RiskFlag]?.[lang] ?? f}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="p-3">
                        <p className="font-medium">{o.customerName}</p>
                        <p className="text-xs text-zinc-500" dir="ltr">{o.phone}</p>
                        <p className="text-xs text-zinc-500">{o.city} · {o.address}</p>
                        {(o.nationalAddress || o.currency === "SAR") && (
                          <NationalAddress
                            key={o.nationalAddress ?? ""}
                            order={o}
                            d={d}
                            onSaved={(v) => setOrders((prev) => prev.map((x) => (x.id === o.id ? { ...x, nationalAddress: v } : x)))}
                          />
                        )}
                        <p className="mt-1 font-mono text-[11px] text-zinc-400">{o.id} · {storeName[o.storeId]}</p>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        {formatMoney(o.total, o.currency as Currency, lang)}
                        <span className="block text-xs text-zinc-500">× {o.qty}</span>
                        {o.variantLabel && <span className="mt-1 block whitespace-normal text-xs font-semibold" dir="auto" data-testid="order-variant">{o.variantLabel}</span>}
                      </td>
                      <td className="p-3" data-testid="confirmation">{d.conf[o.confirmationStatus]}</td>
                      <td className="p-3" data-testid="status">
                        {d.st[o.status] ?? o.status}
                        {o.trackingNumber && <span className="block text-xs text-zinc-500">{d.tracking}: <bdi className="font-mono">{o.trackingNumber}</bdi></span>}
                        {o.syncStatus !== "none" && (
                          <span
                            data-testid="sync-status"
                            title={o.syncError ?? undefined}
                            className={`mt-1 block text-xs ${o.syncStatus === "synced" ? "text-teal-700" : o.syncStatus === "pending" ? "text-zinc-500" : "text-red-700"}`}
                          >
                            {d.sync[o.syncStatus]}
                          </span>
                        )}
                        {o.linked && o.status === "confirmed" && (o.syncStatus === "failed" || o.syncStatus === "needs_setup" || o.syncStatus === "none") && (
                          <button type="button" disabled={busy !== null} onClick={() => resync(o.id)} className="mt-1 text-xs font-semibold text-teal-700 hover:underline" data-testid="resync">
                            {d.resync}
                          </button>
                        )}
                      </td>
                      <td className="p-3">
                        <OrderActions order={o} d={d} busy={busy !== null} onAct={(a, tracking) => act(o.id, a, tracking)} />
                        {actError === o.id && <p className="mt-1 text-xs text-red-700" role="alert">{d.actFailed}</p>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

/** Shows the order's national address, or a box to add it while the order can still change. */
function NationalAddress({ order, d, onSaved }: { order: OrderItem; d: (typeof L)["en"] | (typeof L)["ar"]; onSaved: (v: string | null) => void }) {
  const [value, setValue] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "bad" | "fail">("idle");
  if (order.nationalAddress) {
    return (
      <p className="text-xs text-zinc-500" data-testid="national-address">
        {d.na}: <span dir="ltr" className="font-mono">{order.nationalAddress}</span>
      </p>
    );
  }
  if (order.status !== "pending_confirmation" && order.status !== "confirmed") return null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!normalizeNationalAddress(value)) return setState("bad");
    setState("busy");
    const res = await fetch(`/api/admin/orders/${order.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "national_address", value }),
    }).catch(() => null);
    if (!res?.ok) return setState("fail");
    onSaved(((await res.json()) as { nationalAddress: string | null }).nationalAddress);
  }

  return (
    <form onSubmit={save} className="mt-1 flex flex-wrap items-center gap-1 text-xs">
      <span className="text-amber-800" data-testid="national-address-missing">{d.naMissing}</span>
      <input
        aria-label={d.na}
        dir="ltr"
        placeholder="RAAA2919"
        maxLength={12}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setState("idle");
        }}
        className="w-24 rounded-md border border-zinc-300 px-2 py-1 font-mono"
      />
      <button type="submit" disabled={state === "busy" || !value.trim()} className="rounded-md px-2 py-1 font-semibold text-teal-700 disabled:opacity-40">{d.naSave}</button>
      {(state === "bad" || state === "fail") && <span className="w-full text-red-700" role="alert">{state === "bad" ? d.naBad : d.naFail}</span>}
    </form>
  );
}

function Stat({ label, value, note, testId }: { label: string; value: string; note: string; testId: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 p-3">
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd className="text-xl font-bold" data-testid={testId}>{value}</dd>
      <dd className="text-xs text-zinc-500">{note}</dd>
    </div>
  );
}

function OrderActions({ order, d, busy, onAct }: { order: OrderItem; d: (typeof L)["en"] | (typeof L)["ar"]; busy: boolean; onAct: (a: Action, tracking?: string) => void }) {
  const [tracking, setTracking] = useState("");
  return (
    <div className="flex flex-col gap-1">
      {order.status === "confirmed" && (
        <input
          aria-label={d.tracking}
          placeholder={d.trackingPh}
          dir="auto"
          maxLength={60}
          value={tracking}
          onChange={(e) => setTracking(e.target.value)}
          className="w-full rounded-md border border-zinc-300 px-2 py-1 text-xs"
        />
      )}
      {(BUTTONS[order.status] ?? []).map((a) => (
        <button
          key={a}
          type="button"
          disabled={busy}
          onClick={() => onAct(a, a === "ship" ? tracking.trim() : undefined)}
          className={`rounded-md px-2 py-1 text-xs font-semibold disabled:opacity-40 ${actionCls[a]}`}
        >
          {d[a]}
        </button>
      ))}
    </div>
  );
}
