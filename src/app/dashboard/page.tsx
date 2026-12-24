import { connection } from "next/server";
import { Suspense } from "react";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { requireMerchant } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { emailConfigured } from "@/lib/notify/email";
import { orderEmailsOn } from "@/lib/notify/order-alerts";
import { deliveryStats } from "@/lib/orders/delivery-stats";
import { listRecentOrders } from "@/lib/orders/service";
import { getSeller } from "@/lib/seller/repo";
import { missingSellerDetails } from "@/lib/seller/schema";
import { listStores } from "@/lib/stores/repo";

async function DashboardLoader() {
  await connection();
  const merchant = await requireMerchant("/dashboard");
  const db = getDb();
  const stores = listStores(db, merchant.id).map((s) => ({
    id: s.id,
    slug: s.slug,
    name: (s.published ?? s.draft).product.name,
    locale: s.draft.locale,
    layoutMode: s.draft.layoutMode,
    published: Boolean(s.publishedAt),
  }));
  const linked = new Set(listStores(db, merchant.id).filter((s) => s.platformLink?.syncOrders).map((s) => s.id));
  const orders = listRecentOrders(db, merchant.id).map((o) => ({
    id: o.id,
    storeId: o.storeId,
    createdAt: o.createdAt.toISOString(),
    customerName: o.customerName,
    phone: o.phone,
    city: o.city,
    address: o.address,
    nationalAddress: o.nationalAddress,
    variantLabel: o.variantLabel,
    qty: o.qty,
    total: o.total,
    currency: o.currency,
    status: o.status,
    riskScore: o.riskScore,
    riskLevel: o.riskLevel,
    flags: o.flags,
    confirmationStatus: o.confirmationStatus,
    trackingNumber: o.trackingNumber,
    syncStatus: o.syncStatus,
    syncError: o.syncError,
    linked: linked.has(o.storeId),
  }));
  return (
    <Dashboard
      stores={stores}
      orders={orders}
      stats={deliveryStats(db, merchant.id)}
      missingDetails={missingSellerDetails(getSeller(db, merchant.id))}
      alerts={{ email: merchant.email, available: emailConfigured() && Boolean(merchant.email), on: orderEmailsOn(db, merchant.id) }}
      merchant={{ name: merchant.name, contact: merchant.phoneNumber ?? merchant.email }}
    />
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh animate-pulse bg-zinc-50" />}>
      <DashboardLoader />
    </Suspense>
  );
}
