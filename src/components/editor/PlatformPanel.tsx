"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { StoreBlueprint } from "@/lib/blueprint/schema";
import type { PlatformLink } from "@/lib/db/schema";
import type { PublicIntegration } from "@/lib/integrations/repo";
import type { ExternalProduct } from "@/lib/integrations/types";

const L = {
  en: {
    platform: "Shopify / Salla / Zid", platformHint: "Link this store to a product in your platform store. Confirmed COD orders are then created there for fulfilment.",
    none: "No platform connected.", connect: "Connect one →", pickInteg: "Store", pickProduct: "Product", load: "Load products", link: "Link",
    linked: (t: string) => `Linked to “${t}”`, unlink: "Unlink", sandbox: "sandbox",
    mapping: "Variant mapping", ours: "On this page", theirs: "On the platform", def: "Default (no choice)",
    tiers: "Bundle offers (optional)", tierHint: "If you sell a bundle as its own variant (e.g. “Pack of 3”), pick it here. Otherwise the order uses the variant × quantity.",
    sameVariant: "Variant × quantity", sync: "Send confirmed orders to this store", save: "Save mapping", saved: "Saved.",
    priceNote: "Variant prices on the platform can differ; orders are sent at this page's price.",
    embed: "Embed on another site", embedHint: "Publish first. Paste one of these into your platform's theme or any page.",
    button: "Buy button (link)", iframe: "Embedded page (iframe)", copy: "Copy", copied: "Copied", buy: "Order now – cash on delivery",
    err: "Couldn't save. Check the mapping and try again.", reconnect: "The connection expired. Reconnect it on the Integrations page.",
  },
  ar: {
    platform: "شوبيفاي / سلة / زد", platformHint: "اربط هذا المتجر بمنتج في متجرك على المنصة. الطلبات المؤكدة بالدفع عند الاستلام تُنشأ هناك للتنفيذ.",
    none: "لا توجد منصة مربوطة.", connect: "اربط منصة ←", pickInteg: "المتجر", pickProduct: "المنتج", load: "اعرض المنتجات", link: "اربط",
    linked: (t: string) => `مرتبط بـ «${t}»`, unlink: "إلغاء الربط", sandbox: "تجريبي",
    mapping: "مطابقة الخيارات", ours: "في هذه الصفحة", theirs: "في المنصة", def: "الافتراضي (بدون خيار)",
    tiers: "عروض الكمية (اختياري)", tierHint: "إذا كنت تبيع العرض كخيار مستقل (مثل «3 حبات»)، اختره هنا. وإلا يُرسل الطلب بالخيار × الكمية.",
    sameVariant: "الخيار × الكمية", sync: "أرسل الطلبات المؤكدة إلى هذا المتجر", save: "احفظ المطابقة", saved: "تم الحفظ.",
    priceNote: "قد تختلف أسعار الخيارات في المنصة؛ هذه الصفحة تبيع بسعرها، والطلب يُرسل بهذا السعر.",
    embed: "التضمين في موقع آخر", embedHint: "انشر المتجر أولاً. الصق أحد هذه الأكواد في قالب متجرك أو أي صفحة.",
    button: "زر شراء (رابط)", iframe: "صفحة مضمّنة (iframe)", copy: "نسخ", copied: "تم النسخ", buy: "اطلب الآن – الدفع عند الاستلام",
    err: "تعذّر الحفظ. راجع المطابقة وحاول مرة أخرى.", reconnect: "انتهت صلاحية الربط. أعد الربط من صفحة الربط بالمنصات.",
  },
};

const input = "w-full rounded-lg border border-zinc-300 px-2 py-1.5 text-sm";
const btn = "rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50";
const ghost = "rounded-lg border border-zinc-300 px-3 py-1.5 text-sm";

type LinkInfo = { link: PlatformLink | null; integration: PublicIntegration | null; product: ExternalProduct | null; error?: string };

/** HTML snippets for putting this store on another site. Escaped so a store name can't break out. */
export function embedSnippets(origin: string, slug: string, label: string) {
  const url = `${origin}/s/${encodeURIComponent(slug)}`;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return {
    button: `<a href="${esc(url)}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 24px;border-radius:12px;background:#0F766E;color:#fff;font-weight:700;text-decoration:none">${esc(label)}</a>`,
    iframe: `<iframe src="${esc(url)}" title="${esc(label)}" style="width:100%;max-width:480px;height:900px;border:0;border-radius:16px" loading="lazy"></iframe>`,
  };
}

export function PlatformPanel({ storeId, slug, bp }: { storeId: string; slug: string; bp: StoreBlueprint }) {
  const d = L[bp.locale];
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [integs, setIntegs] = useState<PublicIntegration[]>([]);
  const [pickInteg, setPickInteg] = useState("");
  const [products, setProducts] = useState<ExternalProduct[]>([]);
  const [pickProduct, setPickProduct] = useState("");
  const [variantMap, setVariantMap] = useState<Record<string, string>>({});
  const [tierMap, setTierMap] = useState<Record<string, string>>({});
  const [sync, setSync] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      fetch(`/api/stores/${storeId}/link`).then((r) => (r.ok ? (r.json() as Promise<LinkInfo>) : null)).catch(() => null),
      fetch(`/api/integrations`).then((r) => (r.ok ? (r.json() as Promise<{ integrations: PublicIntegration[] }>) : null)).catch(() => null),
    ]);
    if (a) {
      setInfo(a);
      if (a.link) {
        setVariantMap(Object.fromEntries(Object.entries(a.link.variantMap).map(([k, v]) => [k, v.id])));
        setTierMap(Object.fromEntries(Object.entries(a.link.tierMap).map(([k, v]) => [k, v.id])));
        setSync(a.link.syncOrders);
      }
    }
    if (b) {
      const ok = b.integrations.filter((i) => i.status === "connected");
      setIntegs(ok);
      setPickInteg((p) => p || ok[0]?.id || "");
    }
  }, [storeId]);

  useEffect(() => {
    const t = setTimeout(() => {
      setOrigin(window.location.origin);
      load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function loadProducts() {
    const res = await fetch(`/api/integrations/${pickInteg}/products`).catch(() => null);
    if (res?.ok) {
      const page = (await res.json()) as { products: ExternalProduct[] };
      setProducts(page.products);
      setPickProduct(page.products[0]?.id ?? "");
    }
  }

  async function save(integrationId: string, productId: string, vm: Record<string, string>, tm: Record<string, string>) {
    setNote(null);
    const res = await fetch(`/api/stores/${storeId}/link`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ integrationId, productId, variantMap: vm, tierMap: Object.fromEntries(Object.entries(tm).filter(([, v]) => v)), syncOrders: sync }),
    }).catch(() => null);
    const err = res && !res.ok ? ((await res.json().catch(() => ({}))) as { error?: string }).error : undefined;
    setNote(res?.ok ? d.saved : err === "reconnect_required" ? d.reconnect : d.err);
    if (res?.ok) load();
  }

  async function linkNew() {
    const p = products.find((x) => x.id === pickProduct);
    if (!p || !p.variants[0]) return;
    const vm: Record<string, string> = { _default: p.variants[0].id };
    bp.product.variants.forEach((v, i) => (vm[v.id] = (p.variants[i] ?? p.variants[0]).id));
    await save(pickInteg, p.id, vm, {});
  }

  async function unlink() {
    await fetch(`/api/stores/${storeId}/link`, { method: "DELETE" }).catch(() => null);
    setInfo((i) => (i ? { ...i, link: null, product: null, integration: null } : i));
  }

  function copy(key: string, text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    });
  }

  const link = info?.link;
  const product = info?.product;
  const choices = product?.variants ?? [];
  const label = (v: ExternalProduct["variants"][number]) => [v.title || product?.title, v.sku].filter(Boolean).join(" · ");
  const snippets = embedSnippets(origin, slug, bp.copy.ctaLabel || d.buy);

  return (
    <>
      <section className="flex flex-col gap-2 border-t border-zinc-100 pt-4" data-testid="platform-panel">
        <h3 className="text-sm font-semibold">{d.platform}</h3>
        <p className="text-xs text-zinc-500">{d.platformHint}</p>
        {!info ? null : link && info.integration ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium" data-testid="linked-product" dir="auto">
                {d.linked(link.productTitle)} · {info.integration.shopName}
                {info.integration.mode === "sandbox" ? ` (${d.sandbox})` : ""}
              </p>
              <button type="button" className={ghost} onClick={unlink}>{d.unlink}</button>
            </div>
            {info.error === "reconnect_required" && <p className="text-xs text-red-600">{d.reconnect}</p>}
            {product && (
              <>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-start text-xs text-zinc-500">
                      <th className="py-1 text-start font-normal">{d.ours}</th>
                      <th className="py-1 text-start font-normal">{d.theirs}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[{ id: "_default", label: d.def }, ...bp.product.variants].map((v) => (
                      <tr key={v.id}>
                        <td className="py-1 pe-2">{v.label}</td>
                        <td className="py-1">
                          <select className={input} value={variantMap[v.id] ?? ""} data-testid={`map-${v.id}`} onChange={(e) => setVariantMap({ ...variantMap, [v.id]: e.target.value })}>
                            <option value="" disabled>—</option>
                            {choices.map((c) => <option key={c.id} value={c.id}>{label(c)}</option>)}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {bp.bundles.enabled && bp.bundles.tiers.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <p className="text-xs font-semibold">{d.tiers}</p>
                    <p className="text-xs text-zinc-500">{d.tierHint}</p>
                    {bp.bundles.tiers.map((t) => (
                      <label key={t.id} className="flex items-center gap-2 text-sm">
                        <span className="w-28 shrink-0">{t.label || `×${t.qty}`}</span>
                        <select className={input} value={tierMap[t.id] ?? ""} data-testid={`tier-${t.id}`} onChange={(e) => setTierMap({ ...tierMap, [t.id]: e.target.value })}>
                          <option value="">{d.sameVariant}</option>
                          {choices.map((c) => <option key={c.id} value={c.id}>{label(c)}</option>)}
                        </select>
                      </label>
                    ))}
                  </div>
                )}
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={sync} onChange={(e) => setSync(e.target.checked)} data-testid="sync-orders" />
                  {d.sync}
                </label>
                <p className="text-xs text-zinc-500">{d.priceNote}</p>
                <button type="button" className={`${btn} self-start`} data-testid="save-mapping" onClick={() => save(link.integrationId, link.productId, variantMap, tierMap)}>
                  {d.save}
                </button>
              </>
            )}
          </div>
        ) : integs.length === 0 ? (
          <p className="text-sm">
            {d.none} <Link href="/integrations" className="font-semibold text-teal-700 hover:underline">{d.connect}</Link>
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-sm">
              {d.pickInteg}
              <select className={input} value={pickInteg} onChange={(e) => setPickInteg(e.target.value)}>
                {integs.map((i) => <option key={i.id} value={i.id}>{i.platform} · {i.shopName}</option>)}
              </select>
            </label>
            <button type="button" className={`${ghost} self-start`} onClick={loadProducts}>{d.load}</button>
            {products.length > 0 && (
              <>
                <label className="flex flex-col gap-1 text-sm">
                  {d.pickProduct}
                  <select className={input} value={pickProduct} onChange={(e) => setPickProduct(e.target.value)}>
                    {products.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                </label>
                <button type="button" className={`${btn} self-start`} onClick={linkNew}>{d.link}</button>
              </>
            )}
          </div>
        )}
        {note && <p className="text-xs text-zinc-700" role="status">{note}</p>}
      </section>

      <section className="flex flex-col gap-2 border-t border-zinc-100 pt-4" data-testid="embed-panel">
        <h3 className="text-sm font-semibold">{d.embed}</h3>
        <p className="text-xs text-zinc-500">{d.embedHint}</p>
        {(["button", "iframe"] as const).map((k) => (
          <div key={k} className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">{d[k]}</span>
              <button type="button" className="text-xs text-teal-700 hover:underline" onClick={() => copy(k, snippets[k])}>{copied === k ? d.copied : d.copy}</button>
            </div>
            <textarea readOnly dir="ltr" rows={3} className={`${input} font-mono text-xs`} value={snippets[k]} data-testid={`embed-${k}`} />
          </div>
        ))}
      </section>
    </>
  );
}
