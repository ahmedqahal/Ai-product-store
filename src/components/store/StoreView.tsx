"use client";

import { readableOn } from "@/lib/blueprint/color";
import { useMemo, useState, type CSSProperties } from "react";
import type { StoreBlueprint } from "@/lib/blueprint/schema";
import { dirOf, t } from "@/lib/i18n/dict";
import { findVariant, priceOf, shopVariants } from "@/lib/blueprint/variants";
import type { SellerProfile } from "@/lib/seller/schema";
import { computeTotals, formatAmount, formatMoney } from "@/lib/money";
import { HERO_SIZES, photoProps, THUMB_SIZES } from "@/lib/media/sizes";
import { BeforeAfter } from "@/components/media/BeforeAfter";
import { CheckoutSheet } from "./CheckoutSheet";
import { TrackingProvider, useTracking, type TrackingInfo } from "./tracking";
import { Icon } from "./icons";
import { SellerFooter } from "./SellerFooter";
import { VariantPicker } from "./VariantPicker";
import { Countdown, ExitOffer, FreeShippingBar, LowStock, RecentOrderToast, WhatsAppButton } from "./offers";

export type StoreMode = "live" | "preview";

const radius = { none: "rounded-none", md: "rounded-lg", xl: "rounded-2xl" } as const;

/**
 * Renders a blueprint as a storefront. Used by the published page and the
 * editor preview, so what the merchant sees is exactly what shoppers get.
 * Layout uses container queries (@container), not viewport breakpoints, so
 * the editor's mobile/desktop preview frames lay out like real devices.
 */
export function StoreView({ bp, slug, mode, seller, tracking }: { bp: StoreBlueprint; slug: string; mode: StoreMode; seller: SellerProfile | null; tracking?: TrackingInfo }) {
  return (
    <TrackingProvider bp={bp} slug={slug} live={mode === "live"} info={tracking}>
      <StoreBody bp={bp} slug={slug} mode={mode} seller={seller} />
    </TrackingProvider>
  );
}

function StoreBody({ bp, slug, mode, seller }: { bp: StoreBlueprint; slug: string; mode: StoreMode; seller: SellerProfile | null }) {
  const track = useTracking();
  const d = t(bp.locale);
  const s = bp.sections;
  const r = radius[bp.theme.radius];
  const tiers = bp.bundles.enabled && s.bundles ? bp.bundles.tiers : [];
  const [tierId, setTierId] = useState<string | null>(
    tiers.length ? (bp.bundles.defaultTierId && tiers.some((x) => x.id === bp.bundles.defaultTierId) ? bp.bundles.defaultTierId : tiers[0].id) : null,
  );
  const [qty, setQty] = useState(1);
  const variants = shopVariants(bp);
  // Nothing is picked for the shopper: a wrong colour or size comes back as a refused parcel.
  const [pickedVariant, setVariantId] = useState<string | null>(null);
  const variant = findVariant(bp, pickedVariant);
  const variantId = variant?.id ?? null;
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [imgIdx, setImgIdx] = useState(0);
  // Exit-intent offer accepted this visit: applied (and re-checked) on the server.
  const [offer, setOffer] = useState<"exit" | null>(null);

  const activeTier = tiers.find((x) => x.id === tierId) ?? null;
  const totals = useMemo(() => computeTotals(bp, { variantId, tierId: activeTier?.id, qty, offer }), [bp, variantId, activeTier, qty, offer]);
  const cta = bp.copy.ctaLabel || (bp.layoutMode === "product_only" ? d.store.buyNow : d.store.orderNow);
  const images = bp.product.images;
  const current = images[Math.min(imgIdx, images.length - 1)];
  const shown = (img: (typeof images)[number]) => (img.useEnhanced && img.enhancedUrl ? img.enhancedUrl : img.url);
  const cmp = bp.comparison;
  const beforeAfter = cmp.mode === "before_after" && cmp.beforeImage && cmp.afterImage;
  const style = { "--brand": bp.theme.primary, "--accent": bp.theme.accent } as CSSProperties;

  const openCheckout = () => {
    track.step("cta");
    setCheckoutOpen(true);
  };

  return (
    <div dir={dirOf(bp.locale)} lang={bp.locale} style={style} className="@container relative min-h-full bg-white text-zinc-900">
      {s.announcement && bp.copy.announcement && (
        <div className="bg-brand px-4 py-2 text-center text-sm font-medium text-white">{bp.copy.announcement}</div>
      )}

      {bp.theme.logoUrl && (
        <header className="flex justify-center px-4 pt-4" data-testid="store-logo">
          {/* eslint-disable-next-line @next/next/no-img-element -- our own /media files */}
          <img src={bp.theme.logoUrl} alt={bp.product.name} className="h-10 w-auto max-w-48 object-contain" />
        </header>
      )}

      {/* Hero: gallery + buy box */}
      <section className="mx-auto grid max-w-6xl gap-6 px-4 pb-8 pt-4 @3xl:grid-cols-2 @3xl:gap-10 @3xl:pt-10">
        <div>
          <div className={`aspect-square overflow-hidden bg-zinc-100 ${r}`}>
            {current ? (
              // eslint-disable-next-line @next/next/no-img-element -- merchant images can be any host
              <img {...photoProps(shown(current), HERO_SIZES)} fetchPriority="high" alt={current.alt || bp.product.name} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full items-center justify-center text-zinc-400">
                <Icon name="spark" width={48} height={48} />
              </div>
            )}
          </div>
          {images.length > 1 && (
            <div className="mt-3 flex gap-2">
              {images.map((img, i) => (
                <button
                  key={img.url + i}
                  type="button"
                  onClick={() => setImgIdx(i)}
                  className={`size-16 overflow-hidden border-2 ${r} ${i === imgIdx ? "border-brand" : "border-transparent"}`}
                  aria-label={`${bp.product.name} ${i + 1}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img {...photoProps(shown(img), THUMB_SIZES)} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4">
          <h1 className="text-2xl font-bold leading-tight @3xl:text-4xl">{bp.copy.heroHeadline || bp.product.name}</h1>
          {bp.copy.heroSubheadline && <p className="text-base text-zinc-600 @3xl:text-lg">{bp.copy.heroSubheadline}</p>}

          <Countdown bp={bp} />

          <div className="flex items-baseline gap-3">
            <span className="text-2xl font-bold text-brand" data-testid="price">
              {formatAmount(priceOf(bp, variantId), bp.product.currency, bp.locale)}
            </span>
            {bp.product.compareAtPrice !== undefined && bp.product.compareAtPrice > bp.product.price && variant?.price === undefined && (
              <span className="text-lg text-zinc-400 line-through">
                {formatAmount(bp.product.compareAtPrice, bp.product.currency, bp.locale)}
              </span>
            )}
          </div>

          {variants.length > 0 && <VariantPicker bp={bp} value={variantId} onChange={setVariantId} />}

          {tiers.length > 0 ? (
            <fieldset className="flex flex-col gap-2" data-testid="tiers">
              {tiers.map((tier) => {
                const tt = computeTotals(bp, { variantId, tierId: tier.id });
                const selected = tier.id === tierId;
                return (
                  <label
                    key={tier.id}
                    className={`relative flex cursor-pointer items-center justify-between gap-3 border-2 px-4 py-3 ${r} ${selected ? "border-brand bg-brand/5" : "border-zinc-200"}`}
                  >
                    <span className="flex items-center gap-3">
                      <input type="radio" name="tier" className="accent-brand" checked={selected} onChange={() => setTierId(tier.id)} />
                      <span className="font-semibold">{tier.label}</span>
                      {tier.discountPct > 0 && (
                        <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-zinc-800">{d.store.save(tier.discountPct)}</span>
                      )}
                    </span>
                    <span className="text-end font-bold">{formatMoney(tt.subtotal - tt.discount, tt.currency, bp.locale)}</span>
                    {tier.badge && (
                      <span className="absolute -top-2.5 end-3 rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold" style={{ color: readableOn(bp.theme.accent) }}>{tier.badge}</span>
                    )}
                  </label>
                );
              })}
            </fieldset>
          ) : bp.offers.quantitySelector.enabled ? (
            <div className="flex items-center gap-3">
              <span className="text-sm text-zinc-600">{d.store.qty}</span>
              <div className={`flex items-center border border-zinc-300 ${r}`}>
                <button type="button" className="p-2" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="-">
                  <Icon name="minus" />
                </button>
                <span className="w-8 text-center font-semibold">{qty}</span>
                <button type="button" className="p-2" onClick={() => setQty((q) => Math.min(bp.offers.quantitySelector.max, q + 1))} aria-label="+">
                  <Icon name="plus" />
                </button>
              </div>
            </div>
          ) : null}

          <LowStock bp={bp} />

          <button
            type="button"
            onClick={openCheckout}
            data-testid="buy"
            className={`w-full bg-brand px-6 py-4 text-lg font-bold text-white shadow-lg transition hover:brightness-110 active:scale-[0.99] ${r}`}
          >
            {cta} · {formatMoney(totals.subtotal - totals.discount, totals.currency, bp.locale)}
          </button>

          <WhatsAppButton bp={bp} variant={variant?.label} qty={totals.qty} total={totals.subtotal - totals.discount} />
          <FreeShippingBar bp={bp} gap={totals.freeShippingGap} goods={totals.subtotal - totals.discount} />
          {offer && <p className="text-sm font-semibold text-green-700">✓ {d.store.exitApplied}</p>}

          {(bp.copy.deliveryLine || (bp.offers.trustBadges.enabled && bp.offers.trustBadges.items.length > 0)) && (
            <div className="flex flex-col gap-2 text-sm text-zinc-600">
              {bp.copy.deliveryLine && <p>{bp.copy.deliveryLine}</p>}
              {bp.offers.trustBadges.enabled && (
                <ul className="flex flex-wrap gap-x-4 gap-y-1">
                  {bp.offers.trustBadges.items.map((b) => (
                    <li key={b} className="flex items-center gap-1">
                      <Icon name="check" width={16} height={16} className="text-brand" />
                      {d.store.trust[b]}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {bp.product.summary && bp.layoutMode === "product_only" && <p className="text-zinc-700">{bp.product.summary}</p>}
        </div>
      </section>

      {s.problemSolution && (bp.copy.problem || bp.copy.solution) && (
        <section className="bg-zinc-50 px-4 py-10">
          <div className="mx-auto grid max-w-4xl gap-6 @2xl:grid-cols-2">
            {bp.copy.problem && (
              <div>
                <h2 className="mb-2 text-xl font-bold">{bp.copy.problem.title}</h2>
                <p className="text-zinc-600">{bp.copy.problem.body}</p>
              </div>
            )}
            {bp.copy.solution && (
              <div>
                <h2 className="mb-2 text-xl font-bold text-brand">{bp.copy.solution.title}</h2>
                <p className="text-zinc-700">{bp.copy.solution.body}</p>
              </div>
            )}
          </div>
        </section>
      )}

      {s.benefits && bp.copy.benefits.length > 0 && (
        <section className="px-4 py-10">
          <h2 className="mb-6 text-center text-2xl font-bold">{d.store.benefits}</h2>
          <div className="mx-auto grid max-w-5xl gap-4 @xl:grid-cols-2 @4xl:grid-cols-4">
            {bp.copy.benefits.map((b, i) => (
              <div key={i} className={`border border-zinc-200 p-5 ${r}`}>
                <Icon name={b.icon} className="mb-3 text-brand" width={28} height={28} />
                <h3 className="mb-1 font-semibold">{b.title}</h3>
                <p className="text-sm text-zinc-600">{b.body}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {s.howItWorks && bp.copy.howItWorks.length > 0 && (
        <section className="bg-zinc-50 px-4 py-10">
          <h2 className="mb-6 text-center text-2xl font-bold">{d.store.howItWorks}</h2>
          <ol className="mx-auto grid max-w-4xl gap-4 @2xl:grid-cols-3">
            {bp.copy.howItWorks.map((step, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand font-bold text-white">{i + 1}</span>
                <div>
                  <h3 className="font-semibold">{step.title}</h3>
                  <p className="text-sm text-zinc-600">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {s.comparison && cmp.enabled && beforeAfter && (
        <section className="px-4 py-10">
          <h2 className="mb-6 text-center text-2xl font-bold">{d.store.beforeAfter}</h2>
          <BeforeAfter
            before={cmp.beforeImage!}
            after={cmp.afterImage!}
            beforeLabel={d.store.before}
            afterLabel={d.store.after}
            dir={dirOf(bp.locale)}
            alt={bp.product.name}
            className={`mx-auto aspect-square max-w-xl ${r}`}
            testId="store-before-after"
          />
        </section>
      )}

      {s.comparison && cmp.enabled && !beforeAfter && cmp.rows.length > 0 && (
        <section className="px-4 py-10">
          <div className={`mx-auto max-w-2xl overflow-hidden border border-zinc-200 ${r}`}>
            <div className="grid grid-cols-2 bg-zinc-100 text-sm font-semibold">
              <div className="p-3 text-zinc-500">{bp.comparison.leftLabel}</div>
              <div className="bg-brand p-3 text-white">{bp.comparison.rightLabel}</div>
            </div>
            {bp.comparison.rows.map((row, i) => (
              <div key={i} className="grid grid-cols-2 border-t border-zinc-200 text-sm">
                <div className="p-3 text-zinc-500">{row.left}</div>
                <div className="p-3 font-medium">{row.right}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {s.reviews && bp.reviews.length > 0 && (
        <section className="px-4 py-10">
          <h2 className="mb-6 text-center text-2xl font-bold">{d.store.reviews}</h2>
          <div className="mx-auto grid max-w-5xl gap-4 @2xl:grid-cols-3">
            {bp.reviews.map((rv, i) => (
              <figure key={i} className={`border border-zinc-200 p-5 ${r}`}>
                <div className="mb-2 flex text-accent" aria-label={`${rv.rating}/5`}>
                  {Array.from({ length: rv.rating }).map((_, k) => (
                    <Icon key={k} name="star" width={16} height={16} fill="currentColor" />
                  ))}
                </div>
                <blockquote className="text-sm text-zinc-700">{rv.text}</blockquote>
                <figcaption className="mt-3 text-xs text-zinc-500">
                  {rv.name}
                  {rv.city ? ` · ${rv.city}` : ""}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      {s.faqs && bp.faqs.length > 0 && (
        <section className="bg-zinc-50 px-4 py-10">
          <h2 className="mb-6 text-center text-2xl font-bold">{d.store.faqs}</h2>
          <div className="mx-auto flex max-w-2xl flex-col gap-2">
            {bp.faqs.map((f, i) => (
              <details key={i} className={`group bg-white p-4 ${r}`}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold">
                  {f.q}
                  <Icon name="chevron" className="shrink-0 transition group-open:rotate-180" />
                </summary>
                <p className="mt-2 text-zinc-600">{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      )}

      {bp.copy.guaranteeLine && (
        <p className="px-4 py-6 text-center text-sm text-zinc-500">{bp.copy.guaranteeLine}</p>
      )}

      <SellerFooter bp={bp} slug={slug} mode={mode} seller={seller} />

      {/* Mobile sticky Purchasing Button */}
      <div className="sticky bottom-0 z-20 border-t border-zinc-200 bg-white/95 p-3 backdrop-blur @3xl:hidden">
        <button type="button" onClick={openCheckout} className={`w-full bg-brand px-6 py-3.5 text-base font-bold text-white ${r}`}>
          {cta} · {formatMoney(totals.subtotal - totals.discount, totals.currency, bp.locale)}
        </button>
      </div>

      {checkoutOpen && (
        <CheckoutSheet bp={bp} slug={slug} mode={mode} seller={seller} variantId={variantId} onVariant={setVariantId} tierId={activeTier?.id ?? null} qty={qty} offer={offer} onClose={() => setCheckoutOpen(false)} />
      )}

      <RecentOrderToast bp={bp} slug={slug} mode={mode} />
      <ExitOffer
        bp={bp}
        slug={slug}
        mode={mode}
        onAccept={() => {
          setOffer("exit");
          track.step("cta");
          setCheckoutOpen(true);
        }}
      />
    </div>
  );
}
