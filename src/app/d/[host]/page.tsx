import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/lib/db/client";
import { storeForHost } from "@/lib/growth/domains";
import { StorefrontFor } from "@/lib/growth/render";

/** A store served on its subdomain or verified custom domain (the proxy rewrites "/" here). */
export async function generateMetadata({ params }: PageProps<"/d/[host]">): Promise<Metadata> {
  await connection();
  const { host } = await params;
  const bp = storeForHost(getDb(), decodeURIComponent(host))?.published;
  return bp ? { title: bp.product.name, description: bp.product.tagline || bp.copy.heroSubheadline } : { title: "Store not found" };
}

async function DomainStore({ params }: { params: PageProps<"/d/[host]">["params"] }) {
  await connection();
  const { host } = await params;
  const db = getDb();
  const store = storeForHost(db, decodeURIComponent(host));
  if (!store) notFound();
  return <StorefrontFor db={db} base={store} />;
}

export default function DomainPage({ params }: PageProps<"/d/[host]">) {
  return (
    <Suspense fallback={<div className="min-h-dvh animate-pulse bg-zinc-50" />}>
      <DomainStore params={params} />
    </Suspense>
  );
}
