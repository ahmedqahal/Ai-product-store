"use client";

import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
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

const PIXEL_EVENTS: Record<Step | "order", { meta: string; tiktok: string; snap: string; ga4: string }> = {
  view: { meta: "ViewContent", tiktok: "ViewContent", snap: "VIEW_CONTENT", ga4: "view_item" },
  cta: { meta: "InitiateCheckout", tiktok: "InitiateCheckout", snap: "START_CHECKOUT", ga4: "begin_checkout" },
  checkout: { meta: "AddPaymentInfo", tiktok: "AddPaymentInfo", snap: "ADD_BILLING", ga4: "add_shipping_info" },
  order: { meta: "Purchase", tiktok: "PlaceAnOrder", snap: "PURCHASE", ga4: "purchase" },
};

export function firePixels(step: Step | "order", value?: { amount: number; currency: string; orderId?: string }) {
  const w = window as Win;
  const e = PIXEL_EVENTS[step];
  const v = value ? { value: value.amount, currency: value.currency } : undefined;
  w.fbq?.("track", e.meta, v, value?.orderId ? { eventID: value.orderId } : undefined);
  w.ttq?.track?.(e.tiktok, v);
  w.snaptr?.("track", e.snap, value ? { price: value.amount, currency: value.currency, transaction_id: value.orderId } : undefined);
  w.gtag?.("event", e.ga4, value ? { ...v, transaction_id: value.orderId } : undefined);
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
  useEffect(() => {
    if (!live) return;
    loadPixels(pixels);
    ctx.step("view", { amount: bp.product.price, currency: bp.product.currency });
  }, [live, pixels, ctx, bp.product.price, bp.product.currency]);

  return <TrackingContext.Provider value={ctx}>{children}</TrackingContext.Provider>;
}

/** On the receipt: load the store's pixels and fire the order event once per order. */
export function PurchasePixel({ pixels, orderId, amount, currency }: { pixels: StoreBlueprint["growth"]["pixels"]; orderId: string; amount: number; currency: string }) {
  useEffect(() => {
    const key = `op_px_${orderId}`;
    if (localStorage.getItem(key)) return;
    loadPixels(pixels);
    firePixels("order", { amount, currency, orderId });
    localStorage.setItem(key, "1");
  }, [pixels, orderId, amount, currency]);
  return null;
}
