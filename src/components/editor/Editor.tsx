"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { nextVariantId } from "@/lib/blueprint/variants";
import Link from "next/link";
import { StoreView } from "@/components/store/StoreView";
import { switchLayout } from "@/lib/blueprint/build";
import { CURRENCIES, type Currency, type Sections, type StoreBlueprint } from "@/lib/blueprint/schema";
import { dirOf, t } from "@/lib/i18n/dict";
import type { SellerProfile } from "@/lib/seller/schema";
import type { StudioResult } from "@/lib/studio/schema";
import { BrandKitBar } from "./BrandKitBar";
import { GrowthPanel } from "./GrowthPanel";
import { PlatformPanel } from "./PlatformPanel";
import { OffersPanel } from "./OffersPanel";
import { PhotosPanel } from "./PhotosPanel";
import { StudioPanel } from "./StudioPanel";

type SaveState = "saved" | "saving" | "unsaved" | "error";

type Props = {
  storeId: string;
  slug: string;
  initialDraft: StoreBlueprint;
  initiallyPublished: boolean;
  aiProvider: string;
  initialStudio: StudioResult | null;
  seller: SellerProfile | null;
};

/** Split-screen editor: settings in 3 collapsible tabs, live preview beside them. */
export function Editor({ storeId, slug, initialDraft, initiallyPublished, aiProvider, initialStudio, seller }: Props) {
  const [bp, setBp] = useState(initialDraft);
  const [save, setSave] = useState<SaveState>("saved");
  const [device, setDevice] = useState<"mobile" | "desktop">("mobile");
  const [published, setPublished] = useState(initiallyPublished);
  const [publishing, setPublishing] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [open, setOpen] = useState<"content" | "offers" | "growth" | null>("content");
  const [saveError, setSaveError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  const latest = useRef(bp);
  const ui = bp.locale; // editor UI follows the store language
  const d = t(ui).editor;

  const persist = useCallback(async () => {
    setSave("saving");
    const res = await fetch(`/api/stores/${storeId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ draft: latest.current }),
    }).catch(() => null);
    if (res?.ok) {
      setSave("saved");
      setSaveError(null);
    } else {
      setSave("error");
      const body = await res?.json().catch(() => null);
      setSaveError(body?.message ?? "Save failed");
    }
  }, [storeId]);

  const update = useCallback(
    (fn: (prev: StoreBlueprint) => StoreBlueprint) => {
      setBp((prev) => {
        const next = fn(prev);
        latest.current = next;
        return next;
      });
      setSave("unsaved");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        inflight.current = persist();
      }, 600);
    },
    [persist],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  /** Save pending edits now (e.g. before the server processes a just-added photo). */
  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      inflight.current = persist();
    }
    await inflight.current;
  }, [persist]);

  async function publish() {
    await flush();
    setPublishing(true);
    const res = await fetch(`/api/stores/${storeId}/publish`, { method: "POST" }).catch(() => null);
    setPublishing(false);
    if (res?.ok) setPublished(true);
  }

  async function regenerate() {
    setRegenerating(true);
    const res = await fetch(`/api/stores/${storeId}/regenerate`, { method: "POST" }).catch(() => null);
    if (res?.ok) {
      const { draft } = await res.json();
      latest.current = draft;
      setBp(draft);
      setSave("saved");
    }
    setRegenerating(false);
  }

  const set = <K extends keyof StoreBlueprint>(key: K, value: StoreBlueprint[K]) => update((p) => ({ ...p, [key]: value }));
  const setProduct = (patch: Partial<StoreBlueprint["product"]>) => update((p) => ({ ...p, product: { ...p.product, ...patch } }));
  const setCopy = (patch: Partial<StoreBlueprint["copy"]>) => update((p) => ({ ...p, copy: { ...p.copy, ...patch } }));

  const saveLabel = { saved: d.saved, saving: d.saving, unsaved: d.unsaved, error: saveError ?? "Error" }[save];

  return (
    <div dir={dirOf(ui)} lang={ui} className="flex h-dvh flex-col bg-zinc-100">
      <header className="flex items-center justify-between gap-3 border-b border-zinc-200 bg-white px-4 py-2">
        <div className="flex items-center gap-3">
          <Link href="/dashboard" className="text-sm text-zinc-500 hover:text-zinc-900">← {d.back}</Link>
          <span className="max-w-48 truncate font-semibold">{bp.product.name}</span>
          <span className={`text-xs ${save === "error" ? "text-red-600" : "text-zinc-500"}`} data-testid="save-state">{saveLabel}</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden rounded-lg bg-zinc-100 p-0.5 text-sm sm:flex">
            {(["mobile", "desktop"] as const).map((dv) => (
              <button key={dv} type="button" onClick={() => setDevice(dv)} className={`rounded-md px-3 py-1 ${device === dv ? "bg-white shadow" : "text-zinc-500"}`}>
                {dv === "mobile" ? d.mobile : d.desktop}
              </button>
            ))}
          </div>
          {published && (
            <a href={`/s/${slug}`} target="_blank" rel="noreferrer" className="text-sm font-medium text-teal-700 hover:underline" data-testid="live-link">
              {d.viewLive}
            </a>
          )}
          <button type="button" onClick={publish} disabled={publishing} data-testid="publish" className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
            {publishing ? "…" : d.publish}
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Settings */}
        <aside className="w-full shrink-0 overflow-y-auto border-e border-zinc-200 bg-white lg:w-[400px]">
          <Panel title={d.tabContent} open={open === "content"} onToggle={() => setOpen(open === "content" ? null : "content")}>
            <Field label={d.layoutMode}>
              <Segmented
                value={bp.layoutMode}
                options={[
                  ["landing_page", t(ui).create.landing],
                  ["product_only", t(ui).create.productOnly],
                ]}
                onChange={(v) => update((p) => switchLayout(p, v as StoreBlueprint["layoutMode"]))}
              />
            </Field>
            <Field label={d.storeLanguage}>
              <Segmented value={bp.locale} options={[["ar", "العربية"], ["en", "English"]]} onChange={(v) => set("locale", v as StoreBlueprint["locale"])} />
            </Field>

            <button type="button" onClick={regenerate} disabled={regenerating} className="w-full rounded-lg border border-teal-700 px-3 py-2 text-sm font-semibold text-teal-700 disabled:opacity-60">
              {regenerating ? d.regenerating : d.regenerate}
              <span className="ms-2 text-xs font-normal text-zinc-500">({aiProvider})</span>
            </button>

            <StudioPanel key={bp.locale} storeId={storeId} bp={bp} initial={initialStudio} apply={update} />

            <PhotosPanel storeId={storeId} bp={bp} update={update} flush={flush} />

            <Field label={d.productName}><Text value={bp.product.name} onChange={(v) => setProduct({ name: v })} max={120} /></Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label={d.price}><Num value={bp.product.price} onChange={(v) => setProduct({ price: v ?? 0 })} /></Field>
              <Field label={d.compareAt}><Num value={bp.product.compareAtPrice} onChange={(v) => setProduct({ compareAtPrice: v })} /></Field>
              <Field label={d.currency}>
                <select className={inputCls} value={bp.product.currency} onChange={(e) => setProduct({ currency: e.target.value as Currency })}>
                  {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </Field>
            </div>
            <ListEditor
              label={d.variants}
              hint={d.variantsHint}
              items={bp.product.variants}
              max={12}
              addLabel={d.add}
              removeLabel={d.remove}
              blank={{ id: nextVariantId(bp.product.variants), label: "" }}
              onChange={(variants) => setProduct({ variants })}
              render={(v, change) => (
                <div className="grid grid-cols-[1fr_6rem] gap-2" data-testid="variant-row">
                  <Labelled label={d.variantName}><Text value={v.label} onChange={(label) => change({ ...v, label })} max={60} /></Labelled>
                  <Labelled label={d.variantPrice}><Num value={v.price} onChange={(price) => change({ ...v, price })} /></Labelled>
                </div>
              )}
            />
            <Field label={d.headline}><Text value={bp.copy.heroHeadline} onChange={(v) => setCopy({ heroHeadline: v })} max={140} /></Field>
            <Field label={d.subheadline}><Area value={bp.copy.heroSubheadline} onChange={(v) => setCopy({ heroSubheadline: v })} max={280} /></Field>
            <Field label={d.cta}><Text value={bp.copy.ctaLabel} onChange={(v) => setCopy({ ctaLabel: v })} max={40} /></Field>
            <Field label={d.announcement}><Text value={bp.copy.announcement} onChange={(v) => setCopy({ announcement: v })} max={140} /></Field>
            <Field label={d.tagline}><Text value={bp.product.tagline} onChange={(v) => setProduct({ tagline: v })} max={160} /></Field>
            <Field label={d.summary}><Area value={bp.product.summary} onChange={(v) => setProduct({ summary: v })} max={600} /></Field>
            <Field label={d.deliveryLine}><Text value={bp.copy.deliveryLine} onChange={(v) => setCopy({ deliveryLine: v })} max={200} /></Field>

            <Field label={d.sections}>
              <div className="grid grid-cols-2 gap-1">
                {(Object.keys(bp.sections) as (keyof Sections)[]).map((k) => (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={bp.sections[k]}
                      onChange={(e) =>
                        update((p) => ({
                          ...p,
                          sections: { ...p.sections, [k]: e.target.checked },
                          ...(k === "comparison" ? { comparison: { ...p.comparison, enabled: e.target.checked } } : {}),
                        }))
                      }
                    />
                    {d.sectionNames[k]}
                  </label>
                ))}
              </div>
            </Field>

            <Field label={d.bundles}>
              <div className="flex flex-col gap-2">
                {bp.bundles.tiers.map((tier, i) => (
                  <div key={tier.id} className="grid grid-cols-[1fr_4rem_4rem] gap-2">
                    <Text value={tier.label} onChange={(v) => update((p) => ({ ...p, bundles: { ...p.bundles, tiers: p.bundles.tiers.map((x, j) => (j === i ? { ...x, label: v } : x)) } }))} max={60} />
                    <Num value={tier.qty} onChange={(v) => update((p) => ({ ...p, bundles: { ...p.bundles, tiers: p.bundles.tiers.map((x, j) => (j === i ? { ...x, qty: Math.max(1, Math.round(v ?? 1)) } : x)) } }))} />
                    <Num value={tier.discountPct} suffix="%" onChange={(v) => update((p) => ({ ...p, bundles: { ...p.bundles, tiers: p.bundles.tiers.map((x, j) => (j === i ? { ...x, discountPct: Math.min(90, Math.max(0, v ?? 0)) } : x)) } }))} />
                  </div>
                ))}
              </div>
            </Field>

            <ListEditor
              label={d.benefits}
              items={bp.copy.benefits}
              max={6}
              addLabel={d.add}
              removeLabel={d.remove}
              blank={{ title: "", body: "", icon: "spark" as const }}
              onChange={(benefits) => setCopy({ benefits })}
              render={(b, change) => (
                <>
                  <Text value={b.title} onChange={(v) => change({ ...b, title: v })} max={80} />
                  <Area value={b.body} onChange={(v) => change({ ...b, body: v })} max={280} />
                </>
              )}
            />

            <ListEditor
              label={d.faqs}
              items={bp.faqs}
              max={12}
              addLabel={d.add}
              removeLabel={d.remove}
              blank={{ q: "", a: "" }}
              onChange={(faqs) => set("faqs", faqs)}
              render={(f, change) => (
                <>
                  <Text value={f.q} onChange={(v) => change({ ...f, q: v })} max={200} />
                  <Area value={f.a} onChange={(v) => change({ ...f, a: v })} max={800} />
                </>
              )}
            />

            <ListEditor
              label={d.reviews}
              hint={d.reviewsHint}
              items={bp.reviews}
              max={30}
              addLabel={d.add}
              removeLabel={d.remove}
              blank={{ name: "", city: "", rating: 5, text: "" }}
              onChange={(reviews) => set("reviews", reviews)}
              render={(rv, change) => (
                <>
                  <div className="grid grid-cols-[1fr_1fr_3.5rem] gap-2">
                    <Text value={rv.name} onChange={(v) => change({ ...rv, name: v })} max={60} />
                    <Text value={rv.city} onChange={(v) => change({ ...rv, city: v })} max={60} />
                    <Num value={rv.rating} onChange={(v) => change({ ...rv, rating: Math.min(5, Math.max(1, Math.round(v ?? 5))) })} />
                  </div>
                  <Area value={rv.text} onChange={(v) => change({ ...rv, text: v })} max={500} />
                </>
              )}
            />

            <BrandKitBar bp={bp} update={update} />

            <Field label={d.theme}>
              <div className="flex gap-4 text-sm">
                <label className="flex items-center gap-2">{d.primary}<input type="color" value={bp.theme.primary} onChange={(e) => update((p) => ({ ...p, theme: { ...p.theme, primary: e.target.value } }))} /></label>
                <label className="flex items-center gap-2">{d.accent}<input type="color" value={bp.theme.accent} onChange={(e) => update((p) => ({ ...p, theme: { ...p.theme, accent: e.target.value } }))} /></label>
              </div>
            </Field>
          </Panel>

          <Panel title={d.tabOffers} open={open === "offers"} onToggle={() => setOpen(open === "offers" ? null : "offers")}>
            <Field label={d.codShield}>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  data-testid="otp-toggle"
                  checked={bp.checkout.codOtp.enabled}
                  onChange={(e) => update((p) => ({ ...p, checkout: { ...p.checkout, codOtp: { ...p.checkout.codOtp, enabled: e.target.checked } } }))}
                  className="mt-1"
                />
                <span>
                  {d.otpToggle}
                  <span className="block text-xs text-zinc-500">{d.otpHint}</span>
                </span>
              </label>
              {bp.checkout.codOtp.enabled && (
                <Segmented
                  value={bp.checkout.codOtp.channel}
                  options={[["sms", "SMS"], ["whatsapp", "WhatsApp"]]}
                  onChange={(v) => update((p) => ({ ...p, checkout: { ...p.checkout, codOtp: { ...p.checkout.codOtp, channel: v as "sms" | "whatsapp" } } }))}
                />
              )}
              <p className="text-xs text-zinc-500">{d.riskHint}</p>
              <Link href="/dashboard" className="text-sm font-semibold text-teal-700 hover:underline">{d.openDashboard}</Link>
            </Field>
            <OffersPanel bp={bp} update={update} />
          </Panel>
          <Panel title={d.tabGrowth} open={open === "growth"} onToggle={() => setOpen(open === "growth" ? null : "growth")}>
            <GrowthPanel storeId={storeId} bp={bp} update={update} flush={flush} />
            <PlatformPanel storeId={storeId} slug={slug} bp={bp} />
          </Panel>
        </aside>

        {/* Live preview */}
        <section className="flex min-h-[60vh] flex-1 items-start justify-center overflow-auto p-4">
          <div
            className={`overflow-y-auto overflow-x-hidden bg-white shadow-xl transition-all ${device === "mobile" ? "h-[780px] w-[390px] rounded-[2rem] border-8 border-zinc-900" : "h-full w-full rounded-xl"}`}
            data-testid="preview"
          >
            <StoreView bp={bp} slug={slug} mode="preview" seller={seller} />
          </div>
        </section>
      </div>
    </div>
  );
}

const inputCls = "w-full rounded-lg border border-zinc-300 px-2.5 py-2 text-sm outline-none focus:border-teal-700";

function Panel({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="border-b border-zinc-200">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center justify-between px-4 py-3 text-start font-semibold">
        {title}
        <span className={`transition ${open ? "rotate-180" : ""}`}>⌄</span>
      </button>
      {open && <div className="flex flex-col gap-4 px-4 pb-6">{children}</div>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-zinc-500">{label}</span>
      {children}
    </div>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-zinc-500">
      {label}
      {children}
    </label>
  );
}

function Text({ value, onChange, max }: { value: string; onChange: (v: string) => void; max: number }) {
  return <input className={inputCls} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />;
}

function Area({ value, onChange, max }: { value: string; onChange: (v: string) => void; max: number }) {
  return <textarea className={`${inputCls} min-h-16`} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />;
}

function Num({ value, onChange, suffix }: { value: number | undefined; onChange: (v: number | undefined) => void; suffix?: string }) {
  return (
    <div className="relative">
      <input
        className={inputCls}
        inputMode="decimal"
        dir="ltr"
        value={value ?? ""}
        onChange={(e) => {
          const raw = e.target.value.trim();
          if (raw === "") return onChange(undefined);
          const n = Number(raw);
          if (Number.isFinite(n) && n >= 0) onChange(n);
        }}
      />
      {suffix && <span className="pointer-events-none absolute end-2 top-2 text-xs text-zinc-400">{suffix}</span>}
    </div>
  );
}

function Segmented({ value, options, onChange }: { value: string; options: readonly (readonly [string, string])[]; onChange: (v: string) => void }) {
  return (
    <div className="flex gap-1 rounded-lg bg-zinc-100 p-1">
      {options.map(([v, label]) => (
        <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={value === v} className={`flex-1 rounded-md px-2 py-1.5 text-sm ${value === v ? "bg-white font-semibold shadow" : "text-zinc-500"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

function ListEditor<T>({
  label, hint, items, max, blank, addLabel, removeLabel, onChange, render,
}: {
  label: string;
  hint?: string;
  items: T[];
  max: number;
  blank: T;
  addLabel: string;
  removeLabel: string;
  onChange: (items: T[]) => void;
  render: (item: T, change: (next: T) => void) => ReactNode;
}) {
  return (
    <Field label={label}>
      {hint && <p className="text-xs text-zinc-500">{hint}</p>}
      <div className="flex flex-col gap-3">
        {items.map((item, i) => (
          <div key={i} className="flex flex-col gap-1.5 rounded-lg bg-zinc-50 p-2">
            {render(item, (next) => onChange(items.map((x, j) => (j === i ? next : x))))}
            <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} className="self-end text-xs text-red-600">
              {removeLabel}
            </button>
          </div>
        ))}
        {items.length < max && (
          <button type="button" onClick={() => onChange([...items, blank])} className="self-start text-sm font-semibold text-teal-700">
            + {addLabel}
          </button>
        )}
      </div>
    </Field>
  );
}
