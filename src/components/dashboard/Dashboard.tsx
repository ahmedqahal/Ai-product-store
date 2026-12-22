"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth/client";
import type { Currency, Locale } from "@/lib/blueprint/schema";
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
  confirmationStatus: "unverified" | "otp_verified" | "confirmed" | "flagged";
  /** Phase 6: copy in the linked Shopify/Salla/Zid store. */
  syncStatus: "none" | "pending" | "synced" | "failed" | "needs_setup";
  syncError: string | null;
  linked: boolean;
};

const L = {
  en: {
    title: "Dashboard", stores: "Stores", orders: "COD orders", create: "+ New store", brand: "Brand kit", exportCsv: "Export CSV", exportXlsx: "Export Excel", edit: "Edit", view: "View", draft: "Draft",
    all: "All", high: "High risk", medium: "Medium", low: "Low", needsAction: "Needs action",
    risk: "Risk", customer: "Customer", total: "Total", confirmation: "Confirmation", status: "Status", actions: "Actions",
    signOut: "Sign out", confirm: "Mark confirmed", hold: "Flag / hold", cancel: "Cancel", none: "No orders yet.",
    conf: { unverified: "Unverified", otp_verified: "OTP verified", confirmed: "Confirmed", flagged: "Flagged" },
    st: { pending_confirmation: "Pending", confirmed: "Confirmed", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled", returned: "Returned" } as Record<string, string>,
    lv: { low: "Low", medium: "Medium", high: "High" },
    na: "National address", naMissing: "No national address", naSave: "Save", naBad: "4 letters then 4 numbers", naFail: "Not saved. Try again.",
    integrations: "Integrations", resync: "Send to platform",
    sync: { none: "", pending: "Sending…", synced: "In platform", failed: "Sync failed", needs_setup: "Sync needs setup" } as Record<string, string>,
  },
  ar: {
    title: "لوحة التحكم", stores: "المتاجر", orders: "طلبات الدفع عند الاستلام", create: "+ متجر جديد", brand: "هوية العلامة", exportCsv: "تصدير CSV", exportXlsx: "تصدير Excel", edit: "تعديل", view: "عرض", draft: "مسودة",
    all: "الكل", high: "خطورة عالية", medium: "متوسطة", low: "منخفضة", needsAction: "تحتاج إجراء",
    risk: "الخطورة", customer: "العميل", total: "الإجمالي", confirmation: "التأكيد", status: "الحالة", actions: "إجراءات",
    signOut: "تسجيل الخروج", confirm: "تأكيد الطلب", hold: "تعليق / تمييز", cancel: "إلغاء", none: "لا توجد طلبات بعد.",
    conf: { unverified: "غير موثّق", otp_verified: "موثّق برمز", confirmed: "مؤكَّد", flagged: "مُعلَّم" },
    st: { pending_confirmation: "بانتظار التأكيد", confirmed: "مؤكَّد", shipped: "تم الشحن", delivered: "تم التسليم", cancelled: "ملغي", returned: "مرتجع" } as Record<string, string>,
    lv: { low: "منخفضة", medium: "متوسطة", high: "عالية" },
    na: "العنوان الوطني", naMissing: "بدون عنوان وطني", naSave: "حفظ", naBad: "4 أحرف إنجليزية ثم 4 أرقام", naFail: "لم يُحفظ. حاول مرة أخرى.",
    integrations: "الربط بالمنصات", resync: "أرسل إلى المنصة",
    sync: { none: "", pending: "جارٍ الإرسال…", synced: "في المنصة", failed: "فشل الإرسال", needs_setup: "الإرسال يحتاج إعداداً" } as Record<string, string>,
  },
};

const levelCls = { low: "bg-emerald-100 text-emerald-800", medium: "bg-amber-100 text-amber-900", high: "bg-red-100 text-red-800" };

/** Stores list + COD order triage (COD Shield). */
export function Dashboard({
  stores,
  orders: initial,
  merchant,
}: {
  stores: StoreItem[];
  orders: OrderItem[];
  merchant: { name: string; contact: string };
}) {
  const router = useRouter();
  const [lang, setLang] = useState<Locale>("ar");
  const [orders, setOrders] = useState(initial);
  const [filter, setFilter] = useState<"all" | "action" | "high" | "medium" | "low">("action");
  const [busy, setBusy] = useState<string | null>(null);
  // Rows acted on stay visible in the current filter so the merchant sees the result.
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const d = L[lang];
  const storeName = useMemo(() => Object.fromEntries(stores.map((s) => [s.id, s.name])), [stores]);

  const shown = orders.filter((o) => {
    if (filter === "all" || touched.has(o.id)) return true;
    if (filter === "action") return o.status === "pending_confirmation";
    return o.riskLevel === filter;
  });

  async function act(id: string, action: "confirm" | "hold" | "cancel") {
    setBusy(id + action);
    const res = await fetch(`/api/admin/orders/${id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action }),
    }).catch(() => null);
    if (res?.ok) {
      const out = await res.json();
      setOrders((prev) =>
        prev.map((o) => (o.id === id ? { ...o, status: out.status, confirmationStatus: out.confirmationStatus, syncStatus: out.syncing ? "pending" : o.syncStatus } : o)),
      );
      setTouched((prev) => new Set(prev).add(id));
    }
    setBusy(null);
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
          <Link href="/brand" className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm" data-testid="brand-link">{d.brand}</Link>
          <Link href="/integrations" className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm" data-testid="integrations-link">{d.integrations}</Link>
          <Link href="/create" className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white">{d.create}</Link>
        </div>
      </header>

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

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold">{d.orders}</h2>
            <a href="/api/export/orders?format=csv" className="text-sm text-teal-700 hover:underline" data-testid="dash-export-csv">{d.exportCsv}</a>
            <a href="/api/export/orders?format=xlsx" className="text-sm text-teal-700 hover:underline">{d.exportXlsx}</a>
          </div>
          <div className="flex gap-1 rounded-lg bg-zinc-100 p-1 text-sm">
            {(["action", "high", "medium", "low", "all"] as const).map((f) => (
              <button key={f} type="button" onClick={() => {
                  setFilter(f);
                  setTouched(new Set());
                }} className={`rounded-md px-2.5 py-1 ${filter === f ? "bg-white font-semibold shadow" : "text-zinc-500"}`}>
                {f === "action" ? d.needsAction : d[f]}
              </button>
            ))}
          </div>
        </div>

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
                  const final = o.status !== "pending_confirmation" && o.status !== "confirmed";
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
                        <div className="flex flex-col gap-1">
                          {(["confirm", "hold", "cancel"] as const).map((a) => (
                            <button
                              key={a}
                              type="button"
                              disabled={final || busy !== null}
                              onClick={() => act(o.id, a)}
                              className={`rounded-md px-2 py-1 text-xs font-semibold disabled:opacity-40 ${a === "confirm" ? "bg-teal-700 text-white" : a === "hold" ? "border border-amber-500 text-amber-800" : "border border-red-300 text-red-700"}`}
                            >
                              {d[a]}
                            </button>
                          ))}
                        </div>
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
