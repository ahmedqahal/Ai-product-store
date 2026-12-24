import { notFound } from "next/navigation";
import { connection } from "next/server";
import Link from "next/link";
import { Suspense } from "react";
import { getDb } from "@/lib/db/client";
import { getStore } from "@/lib/stores/repo";
import { getOrder, upsellAvailable, upsellOffer } from "@/lib/orders/service";
import { Upsell } from "@/components/store/Upsell";
import { SellerFooter } from "@/components/store/SellerFooter";
import { getSeller } from "@/lib/seller/repo";
import { PurchasePixel } from "@/components/store/tracking";
import { fromMinor } from "@/lib/money";
import { dirOf, t } from "@/lib/i18n/dict";
import { formatMoney } from "@/lib/money";
import type { Currency } from "@/lib/blueprint/schema";

async function Receipt({ params }: { params: PageProps<"/order/[orderId]">["params"] }) {
  await connection();
  const { orderId } = await params;
  const db = getDb();
  const order = getOrder(db, orderId);
  if (!order) notFound();
  const store = getStore(db, order.storeId);
  const bp = store?.published ?? store?.draft;
  if (!bp || !store) notFound();
  const d = t(bp.locale);
  const cur = order.currency as Currency;
  const fmt = (m: number) => formatMoney(m, cur, bp.locale);
  const tier = bp.bundles.tiers.find((x) => x.id === order.tierId);
  const live = store.published;
  const canUpsell = Boolean(live) && upsellAvailable(order, live!);
  const up = live ? upsellOffer(live, order.unitPrice) : null;

  return (
    <main dir={dirOf(bp.locale)} lang={bp.locale} style={{ ["--brand" as string]: bp.theme.primary }} className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 px-4 py-10">
      {live && <PurchasePixel growth={live.growth} slug={store.slug} orderId={order.id} amount={fromMinor(order.total, cur)} currency={order.currency} />}
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex size-14 items-center justify-center rounded-full bg-brand text-2xl text-white">✓</div>
        <h1 className="text-2xl font-bold">{d.order.thanks}</h1>
        <p className="text-zinc-600">{d.order.progress[order.status]}</p>
      </div>

      <dl className="grid grid-cols-2 gap-y-3 rounded-2xl border border-zinc-200 p-5 text-sm">
        <dt className="text-zinc-500">{d.order.number}</dt>
        <dd className="text-end font-mono font-semibold" data-testid="order-id">{order.id}</dd>
        <dt className="text-zinc-500">{d.order.payment}</dt>
        <dd className="text-end">{d.order.cod}{order.status === "cancelled" || order.status === "returned" ? "" : ` · ${order.paymentStatus === "paid" ? d.order.paid : d.order.unpaid}`}</dd>
        {order.trackingNumber && (
          <>
            <dt className="text-zinc-500">{d.order.tracking}</dt>
            <dd className="text-end font-mono" dir="ltr">{order.trackingNumber}</dd>
          </>
        )}
        <dt className="text-zinc-500">{d.order.items}</dt>
        <dd className="text-end">{bp.product.name}{order.variantLabel ? ` · ${order.variantLabel}` : ""} × {order.qty}{tier ? ` (${tier.label})` : ""}</dd>
        <dt className="text-zinc-500">{d.store.subtotal}</dt>
        <dd className="text-end">{fmt(order.subtotal)}</dd>
        {order.discount > 0 && (
          <>
            <dt className="text-zinc-500">{d.store.discount}</dt>
            <dd className="text-end text-green-700">-{fmt(order.discount)}</dd>
          </>
        )}
        {order.bump > 0 && (
          <>
            <dt className="text-zinc-500">{d.store.addOn}: {order.bumpLabel}</dt>
            <dd className="text-end">{fmt(order.bump)}</dd>
          </>
        )}
        <dt className="text-zinc-500">{d.store.shipping}</dt>
        <dd className="text-end">{order.shipping === 0 ? d.store.free : fmt(order.shipping)}</dd>
        <dt className="border-t border-zinc-200 pt-3 font-bold">{d.store.total}</dt>
        <dd className="border-t border-zinc-200 pt-3 text-end font-bold" data-testid="receipt-total">{fmt(order.total)}</dd>
        <dt className="text-zinc-500">{d.order.shipTo}</dt>
        <dd className="text-end">{order.city}</dd>
        {order.isGift && (
          <>
            <dt className="text-zinc-500">{d.order.gift}</dt>
            <dd className="text-end">{order.giftNote || "✓"}</dd>
          </>
        )}
      </dl>

      {(canUpsell || order.upsellQty > 0) && up && (
        <Upsell orderId={order.id} locale={bp.locale} currency={cur} pct={up.pct} price={up.price} added={order.upsellQty > 0} />
      )}

      <Link href={`/s/${store.slug}`} className="text-center font-semibold text-brand underline-offset-4 hover:underline">
        {d.order.backToStore}
      </Link>
      {live && <SellerFooter bp={live} slug={store.slug} mode="live" seller={getSeller(db, store.merchantId)} />}
    </main>
  );
}

export default function OrderPage({ params }: PageProps<"/order/[orderId]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh animate-pulse bg-zinc-50" />}>
      <Receipt params={params} />
    </Suspense>
  );
}
