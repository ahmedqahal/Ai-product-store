import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { StoreView } from "@/components/store/StoreView";
import { getDb } from "@/lib/db/client";
import { getStoreBySlug } from "@/lib/stores/repo";

export async function generateMetadata({ params }: PageProps<"/s/[slug]">): Promise<Metadata> {
  await connection();
  const { slug } = await params;
  const bp = getStoreBySlug(getDb(), slug)?.published;
  if (!bp) return { title: "Store not found" };
  const image = bp.product.images[0]?.url;
  return {
    title: bp.product.name,
    description: bp.product.tagline || bp.copy.heroSubheadline,
    openGraph: { title: bp.copy.heroHeadline, description: bp.copy.heroSubheadline, images: image ? [image] : undefined, locale: bp.locale === "ar" ? "ar_SA" : "en_US" },
  };
}

async function Storefront({ params }: { params: PageProps<"/s/[slug]">["params"] }) {
  await connection();
  const { slug } = await params;
  const store = getStoreBySlug(getDb(), slug);
  if (!store?.published) notFound();
  return <StoreView bp={store.published} slug={store.slug} mode="live" />;
}

export default function StorePage({ params }: PageProps<"/s/[slug]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh animate-pulse bg-zinc-50" />}>
      <Storefront params={params} />
    </Suspense>
  );
}
