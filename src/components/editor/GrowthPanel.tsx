"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { PIXEL_FORMATS, type StoreBlueprint } from "@/lib/blueprint/schema";
import { AdTokens, type AdStatus } from "./AdTokens";
import { formatMoney } from "@/lib/money";
import type { Currency } from "@/lib/blueprint/schema";

type Growth = {
  funnel: {
    days: number;
    steps: { view: number; cta: number; checkout: number; order: number };
    revenue: number;
    collected: number;
    currency: string | null;
    bySource: { source: string; visitors: number; orders: number }[];
  };
  ab: null | {
    variant: { id: string; slug: string; name: string };
    results: {
      a: { visitors: number; orders: number; revenue: number; rate: number };
      b: { visitors: number; orders: number; revenue: number; rate: number };
      lift: number | null;
      pValue: number | null;
      verdict: "collecting" | "no_difference_yet" | "b_wins" | "a_wins";
    };
  };
  otherStores: { id: string; name: string; published: boolean }[];
  ads: AdStatus[];
  webhook: { secret: string; deliveries: { id: string; event: string; status: string; attempts: number; responseStatus: number | null; lastError: string | null; createdAt: string }[] };
  address: { slug: string; subdomain: string | null; rootDomain: string | null; cnameTarget: string | null; verifyPrefix: string };
  domains: { domain: string; token: string; verified: boolean; lastCheckError: string | null }[];
};

const L = {
  en: {
    funnel: "Funnel", last: (n: number) => `Last ${n} days`, steps: { view: "Visitors", cta: "Opened checkout", checkout: "Pressed place order", order: "Orders" },
    funnelHint: "Unique visitors per step (once per day). Orders and their value come from your orders, excluding cancelled and returned.",
    revenue: "Value of orders", collected: "Collected (delivered)", sources: "Top sources (utm_source)", source: "Source", visitors: "Visitors", orders: "Orders", none: "No visits yet. Publish and share your link.",
    pixels: "Ad pixels", pixelsHint: "Paste each platform's pixel ID. Empty = not loaded. Events: view, checkout, order (Purchase).",
    consent: "Ask shoppers before loading pixels", consentHint: "Recommended (Saudi PDPL, GDPR). Pixels load only after the shopper accepts. Your own visitor counts are not affected.",
    invalid: "That doesn't look like a valid ID.", formats: { meta: "Meta pixel ID (digits)", tiktok: "TikTok pixel ID", snap: "Snap pixel ID (UUID)", ga4: "GA4 measurement ID (G-…)" },
    ab: "A/B test", abHint: "Show a second version of this store to part of the visitors on this same link, and compare orders.",
    clone: "Make a copy to test", cloning: "Copying…", openCopy: "Edit the copy →", variant: "Version B (another of your stores)", pick: "Choose a store…",
    unpublished: "Publish version B first, or the test won't start.", split: (n: number) => `${n}% of visitors see B`, abOn: "Run the test",
    results: "Results", arm: "Version", rate: "Order rate", lift: "Change", pvalue: "p-value",
    verdicts: { collecting: "Collecting data: wait for at least 100 visitors per version.", no_difference_yet: "No clear difference yet. Keep it running or try a bigger change.", b_wins: "Version B is ahead (p < 0.05).", a_wins: "Version A is ahead (p < 0.05)." },
    webhook: "Webhook", webhookHint: "We POST order.created and order.updated (JSON) to this https address, signed with your secret.",
    url: "Webhook URL (https)", secret: "Signing secret", show: "Show", hide: "Hide", rotate: "Rotate", test: "Send test", sent: "Test queued.", needUrl: "Save a URL first.",
    deliveries: "Recent deliveries", status: { pending: "Retrying", delivered: "Delivered", failed: "Failed" },
    address: "Store address", sub: "Subdomain", subSave: "Save", subNone: "Subdomains need STORE_ROOT_DOMAIN on the server (and a wildcard DNS record).",
    subTaken: "That subdomain is taken.", subInvalid: "3–30 letters, digits or dashes.",
    domains: "Custom domain", domainAdd: "Add", domainPh: "shop.example.com", verify: "Check DNS", verified: "Verified", notVerified: "Not verified yet",
    dnsSteps: "Add these two DNS records where you bought the domain, then press Check DNS. Your host also needs the domain added for HTTPS.",
    remove: "Remove", export: "Export orders", csv: "CSV", xlsx: "Excel (.xlsx)", failed: "That didn't work. Try again.",
  },
  ar: {
    funnel: "مسار التحويل", last: (n: number) => `آخر ${n} يومًا`, steps: { view: "الزوار", cta: "فتحوا الطلب", checkout: "ضغطوا تأكيد الطلب", order: "الطلبات" },
    funnelHint: "زوار فريدون في كل خطوة (مرة يوميًا). الطلبات وقيمتها من طلباتك، دون الملغاة والمرتجعة.",
    revenue: "قيمة الطلبات", collected: "المحصّل (تم تسليمه)", sources: "أهم المصادر (utm_source)", source: "المصدر", visitors: "الزوار", orders: "الطلبات", none: "لا زيارات بعد. انشر متجرك وشارك الرابط.",
    pixels: "بكسلات الإعلانات", pixelsHint: "الصق معرّف البكسل لكل منصة. الفارغ لا يُحمَّل. الأحداث: مشاهدة، بدء الطلب، الطلب (Purchase).",
    consent: "اطلب موافقة المتسوق قبل تحميل البكسلات", consentHint: "موصى به (نظام حماية البيانات الشخصية). لا تُحمَّل البكسلات إلا بعد الموافقة. لا يتأثر عدّ زوارك.",
    invalid: "المعرّف لا يبدو صحيحًا.", formats: { meta: "معرّف بكسل ميتا (أرقام)", tiktok: "معرّف بكسل تيك توك", snap: "معرّف بكسل سناب (UUID)", ga4: "معرّف قياس GA4 (G-…)" },
    ab: "اختبار A/B", abHint: "اعرض نسخة ثانية من هذا المتجر لجزء من الزوار على نفس الرابط، وقارن الطلبات.",
    clone: "أنشئ نسخة للاختبار", cloning: "جارٍ النسخ…", openCopy: "عدّل النسخة ←", variant: "النسخة B (متجر آخر من متاجرك)", pick: "اختر متجرًا…",
    unpublished: "انشر النسخة B أولًا، وإلا لن يبدأ الاختبار.", split: (n: number) => `${n}% من الزوار يرون B`, abOn: "شغّل الاختبار",
    results: "النتائج", arm: "النسخة", rate: "نسبة الطلب", lift: "الفرق", pvalue: "قيمة p",
    verdicts: { collecting: "جمع البيانات: انتظر 100 زائر على الأقل لكل نسخة.", no_difference_yet: "لا فرق واضح بعد. استمر أو جرّب تغييرًا أكبر.", b_wins: "النسخة B متقدمة (p < 0.05).", a_wins: "النسخة A متقدمة (p < 0.05)." },
    webhook: "Webhook", webhookHint: "نرسل order.created و order.updated (JSON) إلى هذا العنوان https، موقّعة بمفتاحك السري.",
    url: "عنوان Webhook (https)", secret: "مفتاح التوقيع", show: "إظهار", hide: "إخفاء", rotate: "تغيير", test: "أرسل تجربة", sent: "أُرسلت التجربة.", needUrl: "احفظ العنوان أولًا.",
    deliveries: "آخر الإرسالات", status: { pending: "إعادة محاولة", delivered: "وصل", failed: "فشل" },
    address: "عنوان المتجر", sub: "نطاق فرعي", subSave: "حفظ", subNone: "النطاقات الفرعية تحتاج STORE_ROOT_DOMAIN على الخادم (وسجل DNS عام).",
    subTaken: "هذا النطاق الفرعي مستخدم.", subInvalid: "من 3 إلى 30 حرفًا أو رقمًا أو شرطة.",
    domains: "دومين خاص", domainAdd: "أضف", domainPh: "shop.example.com", verify: "افحص DNS", verified: "موثّق", notVerified: "غير موثّق بعد",
    dnsSteps: "أضف هذين السجلين حيث اشتريت الدومين، ثم اضغط افحص DNS. ويجب إضافة الدومين لدى الاستضافة لتفعيل HTTPS.",
    remove: "حذف", export: "تصدير الطلبات", csv: "CSV", xlsx: "Excel (.xlsx)", failed: "لم ينجح ذلك. حاول مرة أخرى.",
  },
};

const input = "w-full rounded-lg border border-zinc-300 px-2.5 py-2 text-sm outline-none focus:border-teal-700";
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-zinc-100 pt-4 first:border-0 first:pt-0">
      <h3 className="text-sm font-semibold">{title}</h3>
      {hint && <p className="text-xs text-zinc-500">{hint}</p>}
      {children}
    </section>
  );
}

/** A text field that only writes to the store when the value is valid (or empty). */
function CheckedInput({ value, ok, onValid, placeholder, testId, bad }: { value: string; ok: (v: string) => boolean; onValid: (v: string) => void; placeholder?: string; testId?: string; bad: string }) {
  const [text, setText] = useState(value);
  const valid = text.trim() === "" || ok(text.trim());
  return (
    <div className="flex flex-col gap-1">
      <input
        className={`${input} ${valid ? "" : "border-red-500"}`}
        dir="ltr"
        value={text}
        placeholder={placeholder}
        data-testid={testId}
        onChange={(e) => {
          setText(e.target.value);
          const v = e.target.value.trim();
          if (v === "" || ok(v)) onValid(v);
        }}
      />
      {!valid && <span className="text-xs text-red-600">{bad}</span>}
    </div>
  );
}

export function GrowthPanel({ storeId, bp, update, flush }: { storeId: string; bp: StoreBlueprint; update: (fn: (p: StoreBlueprint) => StoreBlueprint) => void; flush: () => Promise<void> }) {
  const d = L[bp.locale];
  const [days, setDays] = useState(30);
  const [g, setG] = useState<Growth | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const [sub, setSub] = useState("");
  const [newDomain, setNewDomain] = useState("");
  const [cloned, setCloned] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/stores/${storeId}/growth?days=${days}`).catch(() => null);
    if (res?.ok) {
      const data: Growth = await res.json();
      setG(data);
      setSub((s) => s || data.address.subdomain || "");
    }
  }, [storeId, days]);

  useEffect(() => {
    const t = setTimeout(load, 0); // after paint; keeps setState out of the effect body
    return () => clearTimeout(t);
  }, [load]);

  async function act(body: object): Promise<Response | null> {
    setBusy(true);
    setNote(null);
    const res = await fetch(`/api/stores/${storeId}/growth`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    if (res?.ok) await load();
    return res;
  }

  const setGrowth = (patch: Partial<StoreBlueprint["growth"]>) => update((p) => ({ ...p, growth: { ...p.growth, ...patch } }));
  const setAb = (patch: Partial<StoreBlueprint["growth"]["abTest"]>) =>
    update((p) => ({ ...p, growth: { ...p.growth, abTest: { ...p.growth.abTest, ...patch } } }));
  const cur = (g?.funnel.currency ?? bp.product.currency) as Currency;
  const steps = g?.funnel.steps;
  const variant = g?.otherStores.find((s) => s.id === bp.growth.abTest.variantStoreId);

  return (
    <div className="flex flex-col gap-4" data-testid="growth-panel">
      <Section title={d.funnel} hint={d.funnelHint}>
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1 text-sm">
          {[7, 30, 90].map((n) => (
            <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)} className={`flex-1 rounded-md px-2 py-1 ${days === n ? "bg-white font-semibold shadow" : "text-zinc-500"}`}>
              {d.last(n)}
            </button>
          ))}
        </div>
        {steps && (
          <div className="flex flex-col gap-1.5" data-testid="funnel">
            {(["view", "cta", "checkout", "order"] as const).map((k, i, all) => {
              const prev = i === 0 ? steps.view : steps[all[i - 1]];
              const w = steps.view > 0 ? Math.max(2, Math.min(100, (steps[k] / steps.view) * 100)) : 0;
              return (
                <div key={k} className="flex flex-col gap-0.5">
                  <div className="flex justify-between text-xs">
                    <span>{d.steps[k]}</span>
                    <span className="font-semibold" data-testid={`funnel-${k}`}>
                      {steps[k]}
                      {i > 0 && prev > 0 && <span className="ms-1 font-normal text-zinc-500">({pct(Math.min(1, steps[k] / prev))})</span>}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-zinc-100">
                    <div className="h-2 rounded-full bg-teal-600" style={{ width: `${w}%` }} />
                  </div>
                </div>
              );
            })}
            <p className="text-sm">
              {d.revenue}: <span className="font-semibold" data-testid="funnel-revenue">{formatMoney(g!.funnel.revenue, cur, bp.locale)}</span>
              <br />
              {d.collected}: <span className="font-semibold" data-testid="funnel-collected">{formatMoney(g!.funnel.collected, cur, bp.locale)}</span>
            </p>
            {steps.view === 0 && steps.order === 0 && <p className="text-xs text-zinc-500">{d.none}</p>}
            {g!.funnel.bySource.length > 0 && (
              <table className="w-full text-xs">
                <caption className="mb-1 text-start font-semibold">{d.sources}</caption>
                <thead><tr className="text-zinc-500"><th className="text-start">{d.source}</th><th className="text-end">{d.visitors}</th><th className="text-end">{d.orders}</th></tr></thead>
                <tbody>
                  {g!.funnel.bySource.map((s) => (
                    <tr key={s.source}><td dir="ltr" className="text-start">{s.source}</td><td className="text-end">{s.visitors}</td><td className="text-end">{s.orders}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </Section>

      <Section title={d.pixels} hint={d.pixelsHint}>
        {(Object.keys(PIXEL_FORMATS) as (keyof typeof PIXEL_FORMATS)[]).map((k) => (
          <label key={k} className="flex flex-col gap-1 text-xs text-zinc-600">
            {d.formats[k]}
            <CheckedInput
              value={bp.growth.pixels[k] ?? ""}
              ok={(v) => PIXEL_FORMATS[k].test(v)}
              onValid={(v) => setGrowth({ pixels: { ...bp.growth.pixels, [k]: v } })}
              testId={`pixel-${k}`}
              bad={d.invalid}
            />
          </label>
        ))}
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            data-testid="consent-required"
            checked={bp.growth.consent.required}
            onChange={(e) => setGrowth({ consent: { required: e.target.checked } })}
          />
          <span>
            {d.consent}
            <span className="block text-xs text-zinc-500">{d.consentHint}</span>
          </span>
        </label>
        {g && <AdTokens locale={bp.locale} status={g.ads} pixels={bp.growth.pixels} busy={busy} act={async (body) => { await flush(); return act(body); }} />}
      </Section>

      <Section title={d.ab} hint={d.abHint}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button
            type="button"
            disabled={busy}
            data-testid="clone"
            onClick={async () => {
              setBusy(true);
              await flush();
              const res = await fetch(`/api/stores/${storeId}/clone`, { method: "POST" }).catch(() => null);
              setBusy(false);
              if (!res?.ok) return setNote(d.failed);
              const { storeId: copyId } = await res.json();
              setCloned(copyId);
              setAb({ variantStoreId: copyId });
              await load();
            }}
            className="rounded-lg border border-teal-700 px-3 py-1.5 font-semibold text-teal-700 disabled:opacity-50"
          >
            {busy ? d.cloning : d.clone}
          </button>
          {cloned && <Link href={`/editor/${cloned}`} className="font-semibold text-teal-700 hover:underline" data-testid="open-copy">{d.openCopy}</Link>}
        </div>
        <label className="flex flex-col gap-1 text-xs text-zinc-600">
          {d.variant}
          <select className={input} value={bp.growth.abTest.variantStoreId ?? ""} onChange={(e) => setAb({ variantStoreId: e.target.value || undefined })} data-testid="ab-variant">
            <option value="">{d.pick}</option>
            {g?.otherStores.map((s) => <option key={s.id} value={s.id}>{s.name}{s.published ? "" : " (draft)"}</option>)}
          </select>
        </label>
        {variant && !variant.published && <p className="text-xs text-amber-700">{d.unpublished}</p>}
        <label className="flex flex-col gap-1 text-xs text-zinc-600">
          {d.split(bp.growth.abTest.splitPct)}
          <input type="range" min={5} max={95} step={5} value={bp.growth.abTest.splitPct} onChange={(e) => setAb({ splitPct: Number(e.target.value) })} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={bp.growth.abTest.enabled}
            disabled={!bp.growth.abTest.variantStoreId}
            data-testid="ab-enabled"
            onChange={(e) => setAb({ enabled: e.target.checked, startedAt: e.target.checked ? bp.growth.abTest.startedAt ?? new Date().toISOString() : bp.growth.abTest.startedAt })}
          />
          {d.abOn}
        </label>
        {g?.ab && (
          <div className="flex flex-col gap-1" data-testid="ab-results">
            <table className="w-full text-xs">
              <caption className="mb-1 text-start font-semibold">{d.results}</caption>
              <thead><tr className="text-zinc-500"><th className="text-start">{d.arm}</th><th className="text-end">{d.visitors}</th><th className="text-end">{d.orders}</th><th className="text-end">{d.rate}</th></tr></thead>
              <tbody>
                {(["a", "b"] as const).map((arm) => (
                  <tr key={arm}>
                    <td className="text-start">{arm.toUpperCase()}{arm === "b" ? ` · ${g.ab!.variant.name}` : ""}</td>
                    <td className="text-end">{g.ab!.results[arm].visitors}</td>
                    <td className="text-end">{g.ab!.results[arm].orders}</td>
                    <td className="text-end">{pct(g.ab!.results[arm].rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs">
              {g.ab.results.lift !== null && <>{d.lift}: <b dir="ltr">{g.ab.results.lift >= 0 ? "+" : ""}{(g.ab.results.lift * 100).toFixed(1)}%</b> · </>}
              {g.ab.results.pValue !== null && <>{d.pvalue}: <b dir="ltr">{g.ab.results.pValue.toFixed(3)}</b></>}
            </p>
            <p className="text-xs text-zinc-600" data-testid="ab-verdict">{d.verdicts[g.ab.results.verdict]}</p>
          </div>
        )}
      </Section>

      <Section title={d.webhook} hint={d.webhookHint}>
        <label className="flex flex-col gap-1 text-xs text-zinc-600">
          {d.url}
          <CheckedInput
            value={bp.growth.outboundWebhookUrl ?? ""}
            ok={(v) => /^https:\/\/[^\s]+$/.test(v) && v.length <= 2048}
            onValid={(v) => setGrowth({ outboundWebhookUrl: v })}
            placeholder="https://…"
            testId="webhook-url"
            bad={d.invalid}
          />
        </label>
        {g && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-zinc-600">{d.secret}:</span>
            <code dir="ltr" className="rounded bg-zinc-100 px-1.5 py-0.5" data-testid="webhook-secret">{showSecret ? g.webhook.secret : "whsec_••••••••"}</code>
            <button type="button" className="text-teal-700" onClick={() => setShowSecret(!showSecret)}>{showSecret ? d.hide : d.show}</button>
            <button type="button" className="text-zinc-600" disabled={busy} onClick={() => act({ action: "webhook_rotate" })}>{d.rotate}</button>
          </div>
        )}
        <button
          type="button"
          disabled={busy}
          data-testid="webhook-test"
          className="self-start rounded-lg border border-zinc-300 px-3 py-1.5 text-sm disabled:opacity-50"
          onClick={async () => {
            await flush();
            const res = await act({ action: "webhook_test" });
            setNote(res?.ok ? d.sent : res?.status === 422 ? d.needUrl : d.failed);
            setTimeout(load, 1500);
          }}
        >
          {d.test}
        </button>
        {g && g.webhook.deliveries.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs" data-testid="webhook-deliveries">
            <li className="font-semibold">{d.deliveries}</li>
            {g.webhook.deliveries.map((x) => (
              <li key={x.id} className="flex justify-between gap-2">
                <span dir="ltr">{x.event}</span>
                <span className={x.status === "delivered" ? "text-emerald-700" : x.status === "failed" ? "text-red-600" : "text-amber-700"}>
                  {d.status[x.status as keyof typeof d.status]} {x.responseStatus ? `(${x.responseStatus})` : x.lastError ? `(${x.lastError})` : ""} ×{x.attempts}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={d.address}>
        {g && (
          <>
            <a href={`/s/${g.address.slug}`} target="_blank" rel="noreferrer" dir="ltr" className="self-start text-sm text-teal-700 hover:underline">/s/{g.address.slug}</a>
            {g.address.rootDomain ? (
              <div className="flex items-center gap-2 text-sm" dir="ltr">
                <input className={input} value={sub} onChange={(e) => setSub(e.target.value.toLowerCase())} placeholder="my-shop" data-testid="subdomain" />
                <span className="shrink-0 text-zinc-500">.{g.address.rootDomain}</span>
                <button
                  type="button"
                  disabled={busy}
                  className="rounded-lg border border-zinc-300 px-3 py-1.5"
                  onClick={async () => {
                    const res = await act({ action: "set_subdomain", subdomain: sub || null });
                    if (!res?.ok) setNote(res?.status === 409 ? d.subTaken : d.subInvalid);
                  }}
                >
                  {d.subSave}
                </button>
              </div>
            ) : (
              <p className="text-xs text-zinc-500">{d.subNone}</p>
            )}
            <span className="mt-2 text-xs font-semibold text-zinc-600">{d.domains}</span>
            <div className="flex gap-2" dir="ltr">
              <input className={input} value={newDomain} onChange={(e) => setNewDomain(e.target.value)} placeholder={d.domainPh} data-testid="domain-input" />
              <button
                type="button"
                disabled={busy || !newDomain.trim()}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm disabled:opacity-50"
                data-testid="domain-add"
                onClick={async () => {
                  const res = await act({ action: "add_domain", domain: newDomain });
                  if (res?.ok) setNewDomain("");
                  else setNote(d.failed);
                }}
              >
                {d.domainAdd}
              </button>
            </div>
            {g.domains.map((dm) => (
              <div key={dm.domain} className="flex flex-col gap-1 rounded-lg bg-zinc-50 p-2 text-xs" data-testid="domain-row">
                <div className="flex items-center justify-between gap-2">
                  <b dir="ltr">{dm.domain}</b>
                  <span className={dm.verified ? "text-emerald-700" : "text-amber-700"} data-testid="domain-status">{dm.verified ? d.verified : d.notVerified}{dm.lastCheckError ? ` (${dm.lastCheckError})` : ""}</span>
                </div>
                {!dm.verified && (
                  <>
                    <p className="text-zinc-600">{d.dnsSteps}</p>
                    <code dir="ltr" className="block whitespace-pre-wrap break-all rounded bg-white p-1.5">
                      {`CNAME  ${dm.domain}  →  ${g.address.cnameTarget ?? "(your app host)"}\nTXT    ${g.address.verifyPrefix}.${dm.domain}  =  ${dm.token}`}
                    </code>
                  </>
                )}
                <div className="flex gap-3">
                  <button type="button" disabled={busy} className="font-semibold text-teal-700" onClick={() => act({ action: "verify_domain", domain: dm.domain })} data-testid="domain-verify">{d.verify}</button>
                  <button type="button" disabled={busy} className="text-red-600" onClick={() => act({ action: "remove_domain", domain: dm.domain })}>{d.remove}</button>
                </div>
              </div>
            ))}
          </>
        )}
      </Section>

      <Section title={d.export}>
        <div className="flex gap-3 text-sm">
          <a href={`/api/export/orders?format=csv&storeId=${storeId}`} className="font-semibold text-teal-700 hover:underline" data-testid="export-csv">{d.csv}</a>
          <a href={`/api/export/orders?format=xlsx&storeId=${storeId}`} className="font-semibold text-teal-700 hover:underline" data-testid="export-xlsx">{d.xlsx}</a>
        </div>
      </Section>

      {note && <p className="text-xs text-zinc-700" role="status" data-testid="growth-note">{note}</p>}
    </div>
  );
}
