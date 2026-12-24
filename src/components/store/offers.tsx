"use client";

import { useEffect, useState } from "react";
import type { Currency, Locale, StoreBlueprint } from "@/lib/blueprint/schema";
import { t } from "@/lib/i18n/dict";
import { formatMoney } from "@/lib/money";
import { Icon } from "./icons";
import type { StoreMode } from "./StoreView";

type Calendar = StoreBlueprint["offers"]["calendar"];

/** "Ends 12 March" in Gregorian, Hijri (Umm al-Qura) or both. Latin digits for prices and dates. */
export function formatEventDate(date: Date, locale: Locale, calendar: Calendar): string {
  const base = locale === "ar" ? "ar-SA" : "en-GB";
  const fmt = (cal: "gregory" | "islamic-umalqura") =>
    new Intl.DateTimeFormat(`${base}-u-ca-${cal}-nu-latn`, { day: "numeric", month: "long", ...(cal === "islamic-umalqura" ? { year: "numeric" } : {}) }).format(date);
  if (calendar === "hijri") return fmt("islamic-umalqura");
  if (calendar === "both") return `${fmt("gregory")} · ${fmt("islamic-umalqura")}`;
  return fmt("gregory");
}

/** Time left until `end`, or null once it has passed. */
export function timeLeft(end: Date, now: Date): { d: number; h: number; m: number; s: number } | null {
  const ms = end.getTime() - now.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const sec = Math.floor(ms / 1000);
  return { d: Math.floor(sec / 86400), h: Math.floor((sec % 86400) / 3600), m: Math.floor((sec % 3600) / 60), s: sec % 60 };
}

/**
 * Real countdown to the merchant's end time. Renders nothing before mount
 * (so server and client HTML match) and nothing once the offer has ended:
 * it never restarts.
 */
export function Countdown({ bp }: { bp: StoreBlueprint }) {
  const d = t(bp.locale).store;
  const { countdown, calendar, eventPreset } = bp.offers;
  const end = countdown.endsAt ? new Date(countdown.endsAt) : null;
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  if (!countdown.enabled || !end || !now) return null;
  const left = timeLeft(end, now);
  if (!left) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const event = d.event[eventPreset];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-accent/15 px-3 py-2 text-sm" data-testid="countdown">
      {event && <span className="font-bold">{event}</span>}
      <span className="flex items-center gap-1.5">
        <Icon name="clock" width={16} height={16} />
        {d.endsIn}
        {left.d > 0 && <span className="font-bold">{d.days(left.d)}</span>}
        <span dir="ltr" className="font-mono font-bold tabular-nums">
          {pad(left.h)}:{pad(left.m)}:{pad(left.s)}
        </span>
      </span>
      <span className="text-xs text-zinc-600">{d.endsOn(formatEventDate(end, bp.locale, calendar))}</span>
    </div>
  );
}

export function LowStock({ bp }: { bp: StoreBlueprint }) {
  if (!bp.offers.lowStock.enabled) return null;
  return (
    <p className="flex items-center gap-2 text-sm font-semibold text-red-700" data-testid="low-stock">
      <span className="size-2 animate-pulse rounded-full bg-red-600" />
      {t(bp.locale).store.lowStock(bp.offers.lowStock.count)}
    </p>
  );
}

/** Progress toward the free-shipping threshold, from the same totals the server uses. */
export function FreeShippingBar({ bp, gap, goods }: { bp: StoreBlueprint; gap: number | null; goods: number }) {
  if (!bp.offers.freeShippingBar.enabled || bp.shipping.freeAbove === undefined || bp.shipping.freeAbove <= 0) return null;
  const d = t(bp.locale).store;
  const cur = bp.product.currency as Currency;
  const target = goods + (gap ?? 0);
  const pct = gap === null ? 100 : Math.max(4, Math.min(100, Math.round((goods / target) * 100)));
  return (
    <div className="flex flex-col gap-1.5" data-testid="free-ship-bar">
      <p className="flex items-center gap-1.5 text-sm font-medium">
        <Icon name="truck" width={16} height={16} className="text-brand" />
        {gap === null ? d.freeShipDone : d.freeShipGap(formatMoney(gap, cur, bp.locale))}
      </p>
      <div className="h-2 overflow-hidden rounded-full bg-zinc-200">
        <div className="h-full rounded-full bg-brand transition-all" style={{ inlineSize: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Link to the merchant's WhatsApp with the order pre-filled. */
export function WhatsAppButton({ bp, variant, qty, total, className = "" }: { bp: StoreBlueprint; variant?: string; qty: number; total: number; className?: string }) {
  const wa = bp.checkout.whatsapp;
  const number = wa.number.replace(/\D/g, "");
  if (!wa.enabled || number.length < 8) return null;
  const d = t(bp.locale).store;
  const text = d.whatsappMsg(variant ? `${bp.product.name} (${variant})` : bp.product.name, qty, formatMoney(total, bp.product.currency, bp.locale));
  return (
    <a
      href={`https://wa.me/${number}?text=${encodeURIComponent(text)}`}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="whatsapp-order"
      className={`flex items-center justify-center gap-2 rounded-xl border-2 border-[#25D366] px-6 py-3 font-bold text-[#128C7E] ${className}`}
    >
      <svg viewBox="0 0 24 24" width={20} height={20} fill="currentColor" aria-hidden="true">
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.2Z" />
      </svg>
      {d.whatsappOrder}
    </a>
  );
}

/** Real recent orders only (city + time). Fetched once on the live store; nothing in preview. */
export function RecentOrderToast({ bp, slug, mode }: { bp: StoreBlueprint; slug: string; mode: StoreMode }) {
  const d = t(bp.locale).store;
  const [items, setItems] = useState<{ city: string; minutesAgo: number }[]>([]);
  const [idx, setIdx] = useState(-1);
  const enabled = bp.offers.recentOrderToast.enabled && mode === "live";

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    fetch(`/api/storefront/${encodeURIComponent(slug)}/recent-orders`)
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((data: { items: { city: string; minutesAgo: number }[] }) => alive && setItems(data.items ?? []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [enabled, slug]);

  useEffect(() => {
    if (!items.length) return;
    let i = 0;
    const show = () => {
      setIdx(i % items.length);
      i += 1;
      setTimeout(() => setIdx(-1), 5000);
    };
    const first = setTimeout(show, 6000);
    const loop = setInterval(show, 15000);
    return () => {
      clearTimeout(first);
      clearInterval(loop);
    };
  }, [items]);

  const item = idx >= 0 ? items[idx] : null;
  if (!enabled || !item) return null;
  const ago = item.minutesAgo < 60 ? d.agoMin(item.minutesAgo) : d.agoHour(Math.round(item.minutesAgo / 60));
  return (
    <div role="status" aria-live="polite" data-testid="order-toast" className="fixed bottom-24 start-3 z-30 flex max-w-[18rem] items-center gap-3 rounded-2xl bg-white p-3 text-sm shadow-xl ring-1 ring-zinc-200 @3xl:bottom-6">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand">
        <Icon name="check" width={18} height={18} />
      </span>
      <span>{d.toast(item.city, ago)}</span>
    </div>
  );
}

const EXIT_KEY = (slug: string) => `exit-offer:${slug}`;

/**
 * Exit-intent offer, at most once per visit. Desktop: pointer leaves through
 * the top of the window. Mobile (no hover): after scrolling past half the
 * page and spending 20 seconds. Never in the editor preview.
 */
export function ExitOffer({ bp, slug, mode, onAccept }: { bp: StoreBlueprint; slug: string; mode: StoreMode; onAccept: () => void }) {
  const d = t(bp.locale).store;
  const ex = bp.offers.exitIntent;
  const hasOffer = ex.enabled && (ex.discountPct > 0 || ex.freeShipping);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!hasOffer || mode !== "live") return;
    if (sessionStorage.getItem(EXIT_KEY(slug))) return;
    const fire = () => {
      if (sessionStorage.getItem(EXIT_KEY(slug))) return;
      sessionStorage.setItem(EXIT_KEY(slug), "shown");
      setOpen(true);
    };
    const onOut = (e: MouseEvent) => {
      if (!e.relatedTarget && e.clientY <= 0) fire();
    };
    const start = Date.now();
    const onScroll = () => {
      const depth = (window.scrollY + window.innerHeight) / document.documentElement.scrollHeight;
      if (depth > 0.5 && Date.now() - start > 20_000) fire();
    };
    const hover = window.matchMedia("(hover: hover)").matches;
    if (hover) document.addEventListener("mouseout", onOut);
    else window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      document.removeEventListener("mouseout", onOut);
      window.removeEventListener("scroll", onScroll);
    };
  }, [hasOffer, mode, slug]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 @3xl:items-center" role="dialog" aria-modal="true" aria-label={d.exitTitle} data-testid="exit-offer">
      <div className="w-full max-w-md rounded-t-3xl bg-white p-6 text-center shadow-2xl @3xl:rounded-3xl">
        <h2 className="text-xl font-bold">{d.exitTitle}</h2>
        <ul className="my-4 flex flex-col gap-1 text-lg font-semibold text-brand">
          {ex.discountPct > 0 && <li>{d.exitDiscount(ex.discountPct)}</li>}
          {ex.freeShipping && <li>{d.exitFreeShip}</li>}
        </ul>
        <button
          type="button"
          className="w-full rounded-xl bg-brand px-6 py-4 text-lg font-bold text-white"
          onClick={() => {
            setOpen(false);
            onAccept();
          }}
        >
          {d.exitCta}
        </button>
        <button type="button" className="mt-3 text-sm text-zinc-500" onClick={() => setOpen(false)}>
          {d.exitNo}
        </button>
      </div>
    </div>
  );
}
