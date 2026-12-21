import { connection } from "next/server";
import { Suspense } from "react";
import { BrandKitForm } from "@/components/brand/BrandKitForm";
import { requireMerchant } from "@/lib/auth/session";
import { getBrandKit } from "@/lib/brand/repo";
import { BrandKit } from "@/lib/brand/schema";
import { getDb } from "@/lib/db/client";

async function BrandLoader() {
  await connection();
  const merchant = await requireMerchant("/brand");
  const kit = getBrandKit(getDb(), merchant.id) ?? BrandKit.parse({});
  return <BrandKitForm initial={kit} />;
}

export default function BrandPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh animate-pulse bg-zinc-50" />}>
      <BrandLoader />
    </Suspense>
  );
}
