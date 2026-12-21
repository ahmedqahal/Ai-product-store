"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { LayoutMode, Locale } from "@/lib/blueprint/schema";
import { dirOf } from "@/lib/i18n/dict";
import type { PublicIntegration } from "@/lib/integrations/repo";
import type { ExternalProduct } from "@/lib/integrations/types";

type Platform = "shopify" | "salla" | "zid";
const NAMES: Record<Platform, string> = { shopify: "Shopify", salla: "Salla", zid: "Zid" };

const L = {
  en: {
    title: "Integrations", back: "← Dashboard",
    intro: "Connect your Shopify, Salla or Zid store to build a one-product page from a product you already sell, and to send confirmed COD orders back to that store for fulfilment.",
    live: "Live", sandbox: "Sandbox",
    sandboxHint: "No app keys on this server yet: connecting uses a built-in sample catalog so you can try the whole flow. Orders are not sent anywhere.",
    connect: "Connect", reconnect: "Reconnect", shopPh: "your-store.myshopify.com", disconnect: "Disconnect",
    confirmDisconnect: "Disconnect? Linked stores stop sending orders until you reconnect.",
    status: { connected: "Connected", needs_reconnect: "Needs reconnect", uninstalled: "App removed" },
    products: "Pick a product", search: "Search products", load: "Show products", more: "More",
    language: "Page language", layout: "Layout", landing: "Landing page", productOnly: "Product only",
    build: "Build page", building: "Building…", variants: (n: number) => `${n} variants`,
    settings: "Order settings", save: "Save", saved: "Saved.",
    salla: { courier: "Shipping company id (courier_id)", country: "Country id (Saudi Arabia in your store)", hint: "Salla needs these on every order. Find them in Salla's shipping settings or API." },
    zid: { pay: "Cash-on-delivery payment method id", ship: "Shipping method id", hint: "Zid needs these on every order. Products are ordered by SKU, so each variant needs one." },
    connectedOk: "Connected.", errors: {} as Record<string, string>, genericError: "Something went wrong. Try again.",
    imported: (a: number, b: number) => `Page ready. ${a} photo(s) copied${b ? `, ${b} skipped` : ""}.`,
  },
  ar: {
    title: "الربط بالمنصات", back: "→ لوحة التحكم",
    intro: "اربط متجرك في شوبيفاي أو سلة أو زد لتبني صفحة منتج واحد من منتج تبيعه أصلاً، ولترسل طلبات الدفع عند الاستلام المؤكدة إلى ذلك المتجر للتنفيذ.",
    live: "مباشر", sandbox: "تجريبي",
    sandboxHint: "لا توجد مفاتيح تطبيق على هذا الخادم بعد: الربط يستخدم كتالوجاً تجريبياً لتجربة المسار كاملاً. لا تُرسل الطلبات إلى أي مكان.",
    connect: "ربط", reconnect: "إعادة الربط", shopPh: "your-store.myshopify.com", disconnect: "إلغاء الربط",
    confirmDisconnect: "إلغاء الربط؟ المتاجر المرتبطة ستتوقف عن إرسال الطلبات حتى تعيد الربط.",
    status: { connected: "مربوط", needs_reconnect: "يحتاج إعادة ربط", uninstalled: "حُذف التطبيق" },
    products: "اختر منتجاً", search: "ابحث في المنتجات", load: "اعرض المنتجات", more: "المزيد",
    language: "لغة الصفحة", layout: "التخطيط", landing: "صفحة هبوط", productOnly: "المنتج فقط",
    build: "ابنِ الصفحة", building: "جارٍ البناء…", variants: (n: number) => `${n} خيارات`,
    settings: "إعدادات الطلبات", save: "حفظ", saved: "تم الحفظ.",
    salla: { courier: "رقم شركة الشحن (courier_id)", country: "رقم الدولة (السعودية في متجرك)", hint: "سلة تطلب هذه القيم في كل طلب. تجدها في إعدادات الشحن في سلة أو عبر الواجهة البرمجية." },
    zid: { pay: "رقم طريقة الدفع عند الاستلام", ship: "رقم طريقة الشحن", hint: "زد تطلب هذه القيم في كل طلب. الطلبات تُرسل برمز SKU، لذا يحتاج كل خيار رمزاً." },
    connectedOk: "تم الربط.", errors: {} as Record<string, string>, genericError: "حدث خطأ. حاول مرة أخرى.",
    imported: (a: number, b: number) => `الصفحة جاهزة. نُسخت ${a} صورة${b ? `، وتُخطيت ${b}` : ""}.`,
  },
};
L.en.errors = {
  bad_shop: "Enter your Shopify address, like your-store.myshopify.com.", denied: "The connection was cancelled.",
  state_expired: "The connection took too long. Try again.", bad_hmac: "Shopify's reply couldn't be verified.",
  exchange_failed: "The platform refused the connection. Try again.", rate_limited: "Too many tries. Wait a few minutes.",
  reconnect_required: "This connection expired. Reconnect it.", currency_not_supported: "This product's currency isn't supported yet.",
};
L.ar.errors = {
  bad_shop: "اكتب عنوان متجرك في شوبيفاي، مثل your-store.myshopify.com.", denied: "أُلغي الربط.",
  state_expired: "استغرق الربط وقتاً طويلاً. حاول مرة أخرى.", bad_hmac: "تعذّر التحقق من رد شوبيفاي.",
  exchange_failed: "رفضت المنصة الربط. حاول مرة أخرى.", rate_limited: "محاولات كثيرة. انتظر بضع دقائق.",
  reconnect_required: "انتهت صلاحية الربط. أعد الربط.", currency_not_supported: "عملة هذا المنتج غير مدعومة بعد.",
};

const input = "w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm";
const btn = "rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
const ghost = "rounded-lg border border-zinc-300 px-3 py-2 text-sm";

export function IntegrationsView({
  platforms,
  initial,
  connected,
  error,
}: {
  platforms: { platform: Platform; mode: "live" | "sandbox" }[];
  initial: PublicIntegration[];
  connected: string | null;
  error: string | null;
}) {
  const [lang, setLang] = useState<Locale>("ar");
  const d = L[lang];
  const [list, setList] = useState(initial);
  const [shop, setShop] = useState("");

  return (
    <main dir={dirOf(lang)} lang={lang} className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/dashboard" className="text-sm text-teal-700 hover:underline">{d.back}</Link>
          <h1 className="text-2xl font-bold">{d.title}</h1>
        </div>
        <button type="button" onClick={() => setLang(lang === "ar" ? "en" : "ar")} className={ghost}>
          {lang === "ar" ? "English" : "العربية"}
        </button>
      </header>
      <p className="text-sm text-zinc-600">{d.intro}</p>
      {connected && <p className="rounded-lg bg-teal-50 p-3 text-sm text-teal-800" data-testid="connected-ok">{d.connectedOk}</p>}
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{d.errors[error] ?? d.genericError}</p>}

      <div className="grid gap-4 md:grid-cols-3">
        {platforms.map(({ platform, mode }) => (
          <section key={platform} className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-4" data-testid={`platform-${platform}`}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">{NAMES[platform]}</h2>
              <span className={`rounded-full px-2 py-0.5 text-xs ${mode === "live" ? "bg-teal-100 text-teal-800" : "bg-amber-100 text-amber-800"}`}>
                {mode === "live" ? d.live : d.sandbox}
              </span>
            </div>
            {mode === "sandbox" && <p className="text-xs text-zinc-500">{d.sandboxHint}</p>}
            <form action={`/api/integrations/connect/${platform}`} method="get" className="flex flex-col gap-2">
              {platform === "shopify" && mode === "live" && (
                <input name="shop" required dir="ltr" className={input} placeholder={d.shopPh} value={shop} onChange={(e) => setShop(e.target.value)} />
              )}
              <button type="submit" className={btn} data-testid={`connect-${platform}`}>{d.connect}</button>
            </form>
          </section>
        ))}
      </div>

      {list.map((i) => (
        <Connection key={i.id} integ={i} d={d} lang={lang} onRemoved={() => setList((l) => l.filter((x) => x.id !== i.id))} onSaved={(n) => setList((l) => l.map((x) => (x.id === n.id ? n : x)))} />
      ))}
    </main>
  );
}

function Connection({
  integ,
  d,
  lang,
  onRemoved,
  onSaved,
}: {
  integ: PublicIntegration;
  d: (typeof L)["en"];
  lang: Locale;
  onRemoved: () => void;
  onSaved: (i: PublicIntegration) => void;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [products, setProducts] = useState<ExternalProduct[] | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [locale, setLocale] = useState<Locale>(lang);
  const [layout, setLayout] = useState<LayoutMode>("landing_page");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [settings, setSettings] = useState(integ.settings);
  const ok = integ.status === "connected";

  async function load(more = false) {
    setBusy("load");
    setNote(null);
    const sp = new URLSearchParams();
    if (q.trim()) sp.set("q", q.trim());
    if (more && cursor) sp.set("cursor", cursor);
    const res = await fetch(`/api/integrations/${integ.id}/products?${sp}`).catch(() => null);
    setBusy(null);
    if (!res?.ok) {
      const e = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
      return setNote(d.errors[e ?? ""] ?? d.genericError);
    }
    const page = (await res.json()) as { products: ExternalProduct[]; nextCursor?: string };
    setProducts((p) => (more && p ? [...p, ...page.products] : page.products));
    setCursor(page.nextCursor);
  }

  async function build(productId: string) {
    setBusy(productId);
    setNote(null);
    const res = await fetch(`/api/integrations/${integ.id}/import`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId, locale, layoutMode: layout }),
    }).catch(() => null);
    if (!res?.ok) {
      setBusy(null);
      const e = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
      return setNote(d.errors[e ?? ""] ?? d.genericError);
    }
    const out = (await res.json()) as { storeId: string; imagesCopied: number; imagesSkipped: number };
    setNote(d.imported(out.imagesCopied, out.imagesSkipped));
    router.push(`/editor/${out.storeId}`);
  }

  async function remove() {
    if (!confirm(d.confirmDisconnect)) return;
    const res = await fetch(`/api/integrations/${integ.id}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) onRemoved();
  }

  async function save() {
    setBusy("save");
    const res = await fetch(`/api/integrations/${integ.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(settings),
    }).catch(() => null);
    setBusy(null);
    if (res?.ok) {
      onSaved((await res.json()) as PublicIntegration);
      setNote(d.saved);
    } else setNote(d.genericError);
  }

  const field = (label: string, key: keyof typeof settings) => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <input dir="ltr" className={input} value={settings[key] ?? ""} onChange={(e) => setSettings({ ...settings, [key]: e.target.value.trim() })} data-testid={`setting-${key}`} />
    </label>
  );

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-zinc-200 p-4" data-testid={`integration-${integ.platform}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold" dir="auto">{NAMES[integ.platform]} · {integ.shopName}</h2>
          <p className="text-xs text-zinc-500" dir="ltr">{integ.shop}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`rounded-full px-2 py-0.5 text-xs ${ok ? "bg-teal-100 text-teal-800" : "bg-red-100 text-red-700"}`}>
            {integ.mode === "sandbox" ? `${d.sandbox} · ` : ""}{d.status[integ.status]}
          </span>
          {!ok && <a href={`/api/integrations/connect/${integ.platform}${integ.platform === "shopify" ? `?shop=${encodeURIComponent(integ.shop)}` : ""}`} className={btn}>{d.reconnect}</a>}
          <button type="button" onClick={remove} className={ghost}>{d.disconnect}</button>
        </div>
      </div>

      {(integ.platform === "salla" || integ.platform === "zid") && (
        <details className="rounded-lg bg-zinc-50 p-3" open={integ.platform === "salla" ? !integ.settings.sallaCourierId : !integ.settings.zidPaymentMethodId}>
          <summary className="cursor-pointer text-sm font-semibold">{d.settings}</summary>
          <div className="mt-2 grid gap-2 md:grid-cols-2">
            {integ.platform === "salla" ? (
              <>
                {field(d.salla.courier, "sallaCourierId")}
                {field(d.salla.country, "sallaCountryId")}
              </>
            ) : (
              <>
                {field(d.zid.pay, "zidPaymentMethodId")}
                {field(d.zid.ship, "zidShippingMethodId")}
              </>
            )}
          </div>
          <p className="mt-2 text-xs text-zinc-500">{integ.platform === "salla" ? d.salla.hint : d.zid.hint}</p>
          <button type="button" onClick={save} disabled={busy === "save"} className={`${btn} mt-2`} data-testid="save-settings">{d.save}</button>
        </details>
      )}

      {ok && (
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">{d.products}</h3>
          <div className="flex flex-wrap gap-2">
            <input className={`${input} max-w-xs`} placeholder={d.search} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && load()} />
            <button type="button" onClick={() => load()} disabled={busy === "load"} className={ghost} data-testid="load-products">{d.load}</button>
            <label className="flex items-center gap-1 text-sm">
              {d.language}
              <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)} className="rounded border border-zinc-300 px-2 py-1">
                <option value="ar">العربية</option>
                <option value="en">English</option>
              </select>
            </label>
            <label className="flex items-center gap-1 text-sm">
              {d.layout}
              <select value={layout} onChange={(e) => setLayout(e.target.value as LayoutMode)} className="rounded border border-zinc-300 px-2 py-1">
                <option value="landing_page">{d.landing}</option>
                <option value="product_only">{d.productOnly}</option>
              </select>
            </label>
          </div>
          {products && (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((p) => (
                <li key={p.id} className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-3" data-testid="platform-product">
                  {p.images[0]?.startsWith("http") ? (
                    // Platform CDN thumbnail, shown as-is; the store itself uses our own copy.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.images[0]} alt="" className="aspect-square w-full rounded object-cover" loading="lazy" />
                  ) : (
                    <div className="aspect-square w-full rounded bg-zinc-100" />
                  )}
                  <p className="font-medium" dir="auto">{p.title}</p>
                  <p className="text-sm text-zinc-600" dir="ltr">
                    {p.price} {p.currency}
                    {p.variants.filter((v) => v.title).length > 1 ? ` · ${d.variants(p.variants.length)}` : ""}
                  </p>
                  <button type="button" onClick={() => build(p.id)} disabled={busy !== null} className={btn} data-testid="build-page">
                    {busy === p.id ? d.building : d.build}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {cursor && <button type="button" onClick={() => load(true)} className={ghost}>{d.more}</button>}
        </div>
      )}
      {note && <p className="text-sm text-zinc-700" role="status">{note}</p>}
    </section>
  );
}
