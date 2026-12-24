import { connection } from "next/server";
import { Suspense } from "react";
import { SellerForm } from "@/components/business/SellerForm";
import { requireMerchant } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { getSeller } from "@/lib/seller/repo";
import { SellerProfile } from "@/lib/seller/schema";

async function BusinessLoader() {
  await connection();
  const merchant = await requireMerchant("/business");
  return <SellerForm initial={getSeller(getDb(), merchant.id) ?? SellerProfile.parse({})} />;
}

export default function BusinessPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh animate-pulse bg-zinc-50" />}>
      <BusinessLoader />
    </Suspense>
  );
}
