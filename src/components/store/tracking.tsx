"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { StoreBlueprint } from "@/lib/blueprint/schema";

/**
 * Storefront tracking: our own anonymous funnel (view -> opened checkout ->
 * pressed "place order" -> order) plus the merchant's ad pixels. Live store
 * only; the editor preview never tracks or loads pixels. Pixels with no ID
 * are not loaded at all (no-op).
 */

export type TrackingInfo = { visitorId: string | null; abTestId: string | null };
type Step = "view" | "cta" | "checkout";
type Ctx = {
  step: (s: Step, value?: { amount: number; currency: string }) => void;
  attribution: () => { visitorId: string | null; abTestId: string | null; utmSource: string | null; utmCampaign: string | null };
};

const noop: Ctx = { step: () => {}, attribution: () => ({ visitorId: null, abTestId: null, utmSource: null, utmCampaign: null }) };
const TrackingContext = createContext<Ctx>(noop);
export const useTracking = () => useContext(TrackingContext);

type Win = Window & {
  fbq?: ((...a: unknown[]) => void) & { queue?: unknown[]; callMethod?: (...a: unknown[]) => void; loaded?: boolean; version?: string; push?: unknown };
  _fbq?: unknown;
  ttq?: Record<string, unknown> & { track?: (...a: unknown[]) => void; page?: () => void };
  snaptr?: ((...a: unknown[]) => void) & { queue?: unknown[]; handleRequest?: (...a: unknown[]) => void };
  dataLayer?: unknown[];
  gtag?: (...a: unknown[]) => void;
};

function addScript(src: string) {
  const s = document.createElement("script");
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

/** Base loaders, following each platform's published pixel snippet. IDs are format-checked by the schema. */
function loadPixels(p: StoreBlueprint["growth"]["pixels"]) {
  const w = window as Win;
  if (p.meta && !w.fbq) {
    const fbq = function (...args: unknown[]) {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue!.push(args);
    } as NonNullable<Win["fbq"]>;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
    w.fbq = fbq;
    w._fbq = fbq;
    addScript("https://connect.facebook.net/en_US/fbevents.js");
    fbq("init", p.meta);
    fbq("track", "PageView");
  }
  if (p.tiktok && !w.ttq) {
    const methods = ["page", "track", "identify", "instances", "debug", "on", "off", "once", "ready", "alias", "group", "enableCookie", "disableCookie"];
    const ttq: Record<string, unknown> & unknown[] = Object.assign([] as unknown[], {}) as Record<string, unknown> & unknown[];
    for (const m of methods) ttq[m] = (...args: unknown[]) => ttq.push([m, ...args]);
    (window as unknown as { TiktokAnalyticsObject: string }).TiktokAnalyticsObject = "ttq";
    // Same bookkeeping as TikTok's ttq.load(id) in the official snippet.
    const src = "https://analytics.tiktok.com/i18n/pixel/events.js";
    ttq.methods = methods;
    ttq._i = { [p.tiktok]: Object.assign([], { _u: src }) };
    ttq._t = { [p.tiktok]: Date.now() };
    ttq._o = { [p.tiktok]: {} };
    w.ttq = ttq as Win["ttq"];
    addScript(`${src}?sdkid=${encodeURIComponent(p.tiktok)}&lib=ttq`);
    (ttq.page as () => void)();
  }
  if (p.snap && !w.snaptr) {
    const snaptr = function (...args: unknown[]) {
      if (snaptr.handleRequest) snaptr.handleRequest(...args);
      else snaptr.queue!.push(args);
    } as NonNullable<Win["snaptr"]>;
    snaptr.queue = [];
    w.snaptr = snaptr;
    addScript("https://sc-static.net/scevent.min.js");
    snaptr("init", p.snap);
    snaptr("track", "PAGE_VIEW");
  }
  if (p.ga4 && !w.gtag) {
    w.dataLayer = w.dataLayer ?? [];
    w.gtag = function (...args: unknown[]) {
      // gtag.js reads the `arguments` object itself, so push that, not the array.
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer!.push(arguments);
      void args;
    };
    addScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(p.ga4)}`);
    w.gtag("js", new Date());
    w.gtag("config", p.ga4);
  }
}

/** Pixel consent, remembered per store in this browser. */
const consentKey = (slug: string) => `op_consent:${slug}`;
type Consent = "granted" | "denied" | null;
function readConsent(slug: string): Consent {
  try {
    const v = localStorage.getItem(consentKey(slug));
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    return null;
  }
}
const anyPixel = (p: StoreBlueprint["growth"]["pixels"]) => Boolean(p.meta || p.tiktok || p.snap || p.ga4);

/** Pixels may load when the store doesn't ask, or the shopper said yes. */
export function pixelsAllowed(growth: StoreBlueprint["growth"], slug: string): boolean {
  return !growth.consent.required || readConsent(slug) === "granted";
}

const CONSENT_TEXT = {
  ar: { body: "نستخدم أدوات قياس الإعلانات (مثل ميتا وتيك توك) لتحسين إعلاناتنا. هل توافق؟", yes: "موافق", no: "لا، شكراً" },
  en: { body: "We use ad measurement tools (like Meta and TikTok) to improve our ads. Is that OK?", yes: "Accept", no: "No thanks" },
};

function ConsentBanner({ locale, onAnswer }: { locale: StoreBlueprint["locale"]; onAnswer: (yes: boolean) => void }) {
  const t = CONSENT_TEXT[locale];
  return (
    <div role="dialog" aria-live="polite" data-testid="consent-banner" className="fixed inset-x-0 top-0 z-50 flex flex-wrap items-center justify-center gap-3 bg-zinc-900/95 px-4 py-3 text-sm text-white">
      <p className="max-w-xl">{t.body}</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => onAnswer(true)} className="rounded-lg bg-white px-3 py-1.5 font-semibold text-zinc-900" data-testid="consent-yes">{t.yes}</button>
        <button type="button" onClick={() => onAnswer(false)} className="rounded-lg border border-white/40 px-3 py-1.5" data-testid="consent-no">{t.no}</button>
      </div>
    </div>
  );
}

const PIXEL_EVENTS: Record<Step | "order", { meta: string; tiktok: string; snap: string; ga4: string }> = {
  view: { meta: "ViewContent", tiktok: "ViewContent", snap: "VIEW_CONTENT", ga4: "view_item" },
  cta: { meta: "InitiateCheckout", tiktok: "InitiateCheckout", snap: "START_CHECKOUT", ga4: "begin_checkout" },
  checkout: { meta: "AddPaymentInfo", tiktok: "AddPaymentInfo", snap: "ADD_BILLING", ga4: "add_shipping_info" },
  order: { meta: "Purchase", tiktok: "Purchase", snap: "PURCHASE", ga4: "purchase" },
};

export function firePixels(step: Step | "order", value?: { amount: number; currency: string; orderId?: string }) {
  const w = window as Win;
  const e = PIXEL_EVENTS[step];
  const v = value ? { value: value.amount, currency: value.currency } : undefined;
  w.fbq?.("track", e.meta, v, value?.orderId ? { eventID: value.orderId } : undefined);
  // The order id lets each platform match this with the event our server sends (lib/growth/ad-events.ts).
  w.ttq?.track?.(e.tiktok, v, value?.orderId ? { event_id: value.orderId } : undefined);
  w.snaptr?.("track", e.snap, value ? { price: value.amount, currency: value.currency, transaction_id: value.orderId, client_dedup_id: value.orderId } : undefined);
  w.gtag?.("event", e.ga4, value ? { ...v, transaction_id: value.orderId } : undefined);
}

/**
 * What the ad platforms need to match an order to an ad: their own cookies and
 * the click id in this page's address. Null unless ad pixels are allowed.
 */
export function adContext(growth: StoreBlueprint["growth"], slug: string) {
  const p = growth.pixels;
  if (!(p.meta || p.tiktok || p.snap) || !pixelsAllowed(growth, slug)) return null;
  const jar = Object.fromEntries(document.cookie.split("; ").map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)]));
  const q = new URLSearchParams(window.location.search);
  const fbclid = q.get("fbclid");
  return {
    page: window.location.origin + window.location.pathname,
    fbp: jar._fbp ?? null,
    fbc: jar._fbc ?? (fbclid ? `fb.1.${Date.now()}.${fbclid}` : null),
    ttp: jar._ttp ?? null,
    ttclid: q.get("ttclid"),
    scid: jar._scid ?? null,
    scClickId: q.get("ScCid"),
  };
}

function utm() {
  const key = "op_utm";
  const q = new URLSearchParams(window.location.search);
  const fresh = { utmSource: q.get("utm_source"), utmCampaign: q.get("utm_campaign") };
  if (fresh.utmSource) {
    sessionStorage.setItem(key, JSON.stringify(fresh));
    return fresh;
  }
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null") ?? { utmSource: null, utmCampaign: null };
  } catch {
    return { utmSource: null, utmCampaign: null };
  }
}

export function TrackingProvider({ bp, slug, live, info, children }: { bp: StoreBlueprint; slug: string; live: boolean; info?: TrackingInfo; children: ReactNode }) {
  const sent = useRef(new Set<Step>());
  const ctx = useMemo<Ctx>(() => {
    if (!live || !info) return noop;
    const attribution = () => ({ visitorId: info.visitorId, abTestId: info.abTestId, ...utm() });
    return {
      attribution,
      step: (s, value) => {
        if (!sent.current.has(s)) {
          sent.current.add(s);
          const a = attribution();
          if (a.visitorId) {
            const body = JSON.stringify({ type: s, visitorId: a.visitorId, abTestId: a.abTestId, utmSource: a.utmSource });
            const url = `/api/storefront/${encodeURIComponent(slug)}/events`;
            if (!navigator.sendBeacon?.(url, new Blob([body], { type: "application/json" }))) {
              fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {});
            }
          }
        }
        firePixels(s, value);
      },
    };
  }, [live, info, slug]);

  const pixels = bp.growth.pixels;
  const growth = bp.growth;
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    if (!live) return;
    const t = setTimeout(() => {
      if (pixelsAllowed(growth, slug)) loadPixels(pixels);
      else if (anyPixel(pixels) && readConsent(slug) === null) setAsk(true);
      ctx.step("view", { amount: bp.product.price, currency: bp.product.currency });
    }, 0);
    return () => clearTimeout(t);
  }, [live, pixels, growth, slug, ctx, bp.product.price, bp.product.currency]);

  const answer = useCallback(
    (yes: boolean) => {
      try {
        localStorage.setItem(consentKey(slug), yes ? "granted" : "denied");
      } catch {
        /* private mode: ask again next visit */
      }
      setAsk(false);
      if (yes) {
        loadPixels(pixels);
        firePixels("view", { amount: bp.product.price, currency: bp.product.currency });
      }
    },
    [slug, pixels, bp.product.price, bp.product.currency],
  );

  return (
    <TrackingContext.Provider value={ctx}>
      {ask && <ConsentBanner locale={bp.locale} onAnswer={answer} />}
      {children}
    </TrackingContext.Provider>
  );
}

/** On the receipt: load the store's pixels and fire the order event once per order. */
export function PurchasePixel({ growth, slug, orderId, amount, currency }: { growth: StoreBlueprint["growth"]; slug: string; orderId: string; amount: number; currency: string }) {
  const pixels = growth.pixels;
  useEffect(() => {
    const key = `op_px_${orderId}`;
    if (localStorage.getItem(key) || !pixelsAllowed(growth, slug)) return;
    loadPixels(pixels);
    firePixels("order", { amount, currency, orderId });
    localStorage.setItem(key, "1");
  }, [growth, slug, pixels, orderId, amount, currency]);
  return null;
}
