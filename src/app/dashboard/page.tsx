import { connection } from "next/server";
import { Suspense } from "react";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { getDb } from "@/lib/db/client";
import { listRecentOrders } from "@/lib/orders/service";
import { listStores } from "@/lib/stores/repo";

async function DashboardLoader() {
  await connection();
  const db = getDb();
  const stores = listStores(db).map((s) => ({
    id: s.id,
    slug: s.slug,
    name: (s.published ?? s.draft).product.name,
    locale: s.draft.locale,
    layoutMode: s.draft.layoutMode,
    published: Boolean(s.publishedAt),
  }));
  const orders = listRecentOrders(db).map((o) => ({
    id: o.id,
    storeId: o.storeId,
    createdAt: o.createdAt.toISOString(),
    customerName: o.customerName,
    phone: o.phone,
    city: o.city,
    address: o.address,
    qty: o.qty,
    total: o.total,
    currency: o.currency,
    status: o.status,
    riskScore: o.riskScore,
    riskLevel: o.riskLevel,
    flags: o.flags,
    confirmationStatus: o.confirmationStatus,
  }));
  return <Dashboard stores={stores} orders={orders} />;
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh animate-pulse bg-zinc-50" />}>
      <DashboardLoader />
    </Suspense>
  );
}
