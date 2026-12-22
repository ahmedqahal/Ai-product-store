"use client";

import type { ReactNode } from "react";
import { EVENT_PRESETS, TRUST_BADGES, type StoreBlueprint } from "@/lib/blueprint/schema";
import { t } from "@/lib/i18n/dict";

type Update = (fn: (prev: StoreBlueprint) => StoreBlueprint) => void;
type Offers = StoreBlueprint["offers"];

const inputCls = "w-full rounded-lg border border-zinc-300 px-2.5 py-2 text-sm outline-none focus:border-teal-600";

/** ISO time -> value for <input type="datetime-local"> in the merchant's local time. */
function toLocalInput(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const off = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
}

/** Offers, Shipping & COD tab: everything here is off until the merchant turns it on. */
export function OffersPanel({ bp, update }: { bp: StoreBlueprint; update: Update }) {
  const d = t(bp.locale).editor.offers;
  const store = t(bp.locale).store;
  const o = bp.offers;
  const setOffer = <K extends keyof Offers>(key: K, patch: Partial<Offers[K]>) =>
    update((p) => ({ ...p, offers: { ...p.offers, [key]: { ...(p.offers[key] as object), ...patch } } }));
  const setShipping = (patch: Partial<StoreBlueprint["shipping"]>) => update((p) => ({ ...p, shipping: { ...p.shipping, ...patch } }));

  return (
    <div className="flex flex-col gap-5">
      <Group title={d.shipping}>
        <div className="grid grid-cols-2 gap-2">
          <Labeled label={d.flatFee}><Num value={bp.shipping.flatFee} onChange={(v) => setShipping({ flatFee: v ?? 0 })} testId="ship-flat" /></Labeled>
          <Labeled label={d.freeAbove}><Num value={bp.shipping.freeAbove} onChange={(v) => setShipping({ freeAbove: v || undefined })} testId="ship-free-above" /></Labeled>
        </div>
        <p className="text-xs font-medium text-zinc-600">{d.cities}</p>
        <p className="text-xs text-zinc-500">{d.citiesHint}</p>
        {bp.shipping.cities.map((c, i) => (
          <div key={i} className="grid grid-cols-[1fr_5rem_auto] items-center gap-2">
            <input className={inputCls} aria-label={d.city} value={c.city} maxLength={60} onChange={(e) => setShipping({ cities: bp.shipping.cities.map((x, j) => (j === i ? { ...x, city: e.target.value } : x)) })} />
            <Num value={c.fee} onChange={(v) => setShipping({ cities: bp.shipping.cities.map((x, j) => (j === i ? { ...x, fee: v ?? bp.shipping.flatFee } : x)) })} label={d.fee} />
            <button type="button" className="text-xs text-red-600" onClick={() => setShipping({ cities: bp.shipping.cities.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        {bp.shipping.cities.length < 100 && (
          <button type="button" className="self-start text-sm font-semibold text-teal-700" onClick={() => setShipping({ cities: [...bp.shipping.cities, { city: "", fee: bp.shipping.flatFee }] })}>
            + {d.city}
          </button>
        )}
        <Toggle label={d.freeShipBar} hint={d.freeShipBarHint} checked={o.freeShippingBar.enabled} onChange={(v) => setOffer("freeShippingBar", { enabled: v })} testId="toggle-free-ship-bar" />
        {bp.product.currency === "SAR" && (
          <Labeled label={d.nationalAddress}>
            <select
              className={inputCls}
              data-testid="national-address-mode"
              value={bp.checkout.nationalAddress}
              onChange={(e) => update((p) => ({ ...p, checkout: { ...p.checkout, nationalAddress: e.target.value as StoreBlueprint["checkout"]["nationalAddress"] } }))}
            >
              {(["off", "optional", "required"] as const).map((k) => <option key={k} value={k}>{d.nationalAddressModes[k]}</option>)}
            </select>
            <span className="text-xs text-zinc-500">{d.nationalAddressHint}</span>
          </Labeled>
        )}
      </Group>

      <Group title={d.urgency}>
        <Toggle label={d.countdown} hint={d.countdownHint} checked={o.countdown.enabled} onChange={(v) => setOffer("countdown", { enabled: v })} testId="toggle-countdown" />
        {o.countdown.enabled && (
          <Labeled label={d.endsAt}>
            <input
              type="datetime-local"
              dir="ltr"
              className={inputCls}
              data-testid="countdown-ends"
              value={toLocalInput(o.countdown.endsAt)}
              onChange={(e) => setOffer("countdown", { endsAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })}
            />
          </Labeled>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Labeled label={d.eventPreset}>
            <select className={inputCls} value={o.eventPreset} onChange={(e) => update((p) => ({ ...p, offers: { ...p.offers, eventPreset: e.target.value as Offers["eventPreset"] } }))}>
              {EVENT_PRESETS.map((k) => <option key={k} value={k}>{d.presets[k]}</option>)}
            </select>
          </Labeled>
          <Labeled label={d.calendar}>
            <select className={inputCls} value={o.calendar} onChange={(e) => update((p) => ({ ...p, offers: { ...p.offers, calendar: e.target.value as Offers["calendar"] } }))}>
              {(["gregorian", "hijri", "both"] as const).map((k) => <option key={k} value={k}>{d.calendars[k]}</option>)}
            </select>
          </Labeled>
        </div>
        <Toggle label={d.lowStock} hint={d.lowStockHint} checked={o.lowStock.enabled} onChange={(v) => setOffer("lowStock", { enabled: v })} testId="toggle-low-stock" />
        {o.lowStock.enabled && (
          <Labeled label={d.units}><Num value={o.lowStock.count} onChange={(v) => setOffer("lowStock", { count: Math.min(999, Math.max(1, Math.round(v ?? 1))) })} /></Labeled>
        )}
      </Group>

      <Group title={d.trust}>
        <p className="text-xs text-zinc-500">{d.trustHint}</p>
        <div className="grid grid-cols-2 gap-1">
          {TRUST_BADGES.map((b) => (
            <label key={b} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={o.trustBadges.items.includes(b)}
                onChange={(e) =>
                  setOffer("trustBadges", {
                    enabled: true,
                    items: e.target.checked ? [...o.trustBadges.items, b] : o.trustBadges.items.filter((x) => x !== b),
                  })
                }
              />
              {store.trust[b]}
            </label>
          ))}
        </div>
        <Toggle label={d.proof} hint={d.proofHint} checked={o.recentOrderToast.enabled} onChange={(v) => setOffer("recentOrderToast", { enabled: v })} />
      </Group>

      <Group title={d.exit}>
        <Toggle label={d.exit} hint={d.exitHint} checked={o.exitIntent.enabled} onChange={(v) => setOffer("exitIntent", { enabled: v })} testId="toggle-exit" />
        {o.exitIntent.enabled && (
          <div className="grid grid-cols-2 items-end gap-2">
            <Labeled label={d.exitPct}><Num value={o.exitIntent.discountPct} suffix="%" onChange={(v) => setOffer("exitIntent", { discountPct: Math.min(50, Math.max(0, v ?? 0)) })} /></Labeled>
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" checked={o.exitIntent.freeShipping} onChange={(e) => setOffer("exitIntent", { freeShipping: e.target.checked })} />
              {d.exitFree}
            </label>
          </div>
        )}
      </Group>

      <Group title={d.bump}>
        <Toggle label={d.bump} checked={o.orderBump.enabled} onChange={(v) => setOffer("orderBump", { enabled: v })} testId="toggle-bump" />
        {o.orderBump.enabled && (
          <div className="grid grid-cols-[1fr_6rem] gap-2">
            <Labeled label={d.bumpLabel}><input className={inputCls} data-testid="bump-label" value={o.orderBump.label} maxLength={80} onChange={(e) => setOffer("orderBump", { label: e.target.value })} /></Labeled>
            <Labeled label={d.bumpPrice}><Num value={o.orderBump.price} onChange={(v) => setOffer("orderBump", { price: v ?? 0 })} testId="bump-price" /></Labeled>
          </div>
        )}
        <Toggle label={d.qty} checked={o.quantitySelector.enabled} onChange={(v) => setOffer("quantitySelector", { enabled: v })} />
        {o.quantitySelector.enabled && (
          <Labeled label={d.qtyMax}><Num value={o.quantitySelector.max} onChange={(v) => setOffer("quantitySelector", { max: Math.min(50, Math.max(1, Math.round(v ?? 1))) })} /></Labeled>
        )}
        <Toggle label={d.gift} checked={o.gift.enabled} onChange={(v) => setOffer("gift", { enabled: v })} testId="toggle-gift" />
      </Group>

      <Group title={d.whatsapp}>
        <Toggle label={d.whatsapp} checked={bp.checkout.whatsapp.enabled} onChange={(v) => update((p) => ({ ...p, checkout: { ...p.checkout, whatsapp: { ...p.checkout.whatsapp, enabled: v } } }))} testId="toggle-whatsapp" />
        {bp.checkout.whatsapp.enabled && (
          <Labeled label={d.whatsappNumber}>
            <input
              className={inputCls}
              dir="ltr"
              inputMode="tel"
              placeholder="9665XXXXXXXX"
              data-testid="whatsapp-number"
              value={bp.checkout.whatsapp.number}
              maxLength={20}
              onChange={(e) => update((p) => ({ ...p, checkout: { ...p.checkout, whatsapp: { ...p.checkout.whatsapp, number: e.target.value } } }))}
            />
          </Labeled>
        )}
      </Group>

      <Group title={d.upsell}>
        <Toggle label={d.upsell} hint={d.upsellHint} checked={o.postPurchase.enabled} onChange={(v) => setOffer("postPurchase", { enabled: v })} testId="toggle-upsell" />
        {o.postPurchase.enabled && (
          <Labeled label={d.upsellPct}><Num value={o.postPurchase.discountPct} suffix="%" onChange={(v) => setOffer("postPurchase", { discountPct: Math.min(50, Math.max(0, v ?? 0)) })} /></Labeled>
        )}
      </Group>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2 border-t border-zinc-200 pt-3">
      <legend className="pe-2 text-xs font-bold uppercase tracking-wide text-zinc-500">{title}</legend>
      {children}
    </fieldset>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600">
      {label}
      {children}
    </label>
  );
}

function Toggle({ label, hint, checked, onChange, testId }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; testId?: string }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
      <span>
        {label}
        {hint && <span className="block text-xs text-zinc-500">{hint}</span>}
      </span>
    </label>
  );
}

function Num({ value, onChange, suffix, label, testId }: { value: number | undefined; onChange: (v: number | undefined) => void; suffix?: string; label?: string; testId?: string }) {
  return (
    <div className="relative">
      <input
        className={inputCls}
        inputMode="decimal"
        dir="ltr"
        aria-label={label}
        data-testid={testId}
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
