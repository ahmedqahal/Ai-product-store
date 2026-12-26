import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/lib/db/client";
import { dirOf } from "@/lib/i18n/dict";
import { adStatus } from "@/lib/growth/ad-events";
import { getIntegration } from "@/lib/integrations/repo";
import { policySections, SELLER_TEXT } from "@/lib/seller/policies";
import { getSeller } from "@/lib/seller/repo";
import { getStoreBySlug } from "@/lib/stores/repo";

export async function generateMetadata({ params }: PageProps<"/s/[slug]/policies">): Promise<Metadata> {
  await connection();
  const { slug } = await params;
  const bp = getStoreBySlug(getDb(), slug)?.published;
  return bp ? { title: `${SELLER_TEXT[bp.locale].title} · ${bp.product.name}` } : { title: "Store not found" };
}

/** Seller details, returns and privacy for one published store. */
async function Policies({ params }: { params: PageProps<"/s/[slug]/policies">["params"] }) {
  await connection();
  const { slug } = await params;
  const db = getDb();
  const store = getStoreBySlug(db, slug);
  const bp = store?.published;
  if (!store || !bp) notFound();
  const x = SELLER_TEXT[bp.locale];
  const link = store.platformLink;
  const serverAds = adStatus(db, store.merchantId, bp).filter((a) => a.on).map((a) => a.platform);
  const sections = policySections(bp, getSeller(db, store.merchantId), { syncPlatform: link?.syncOrders ? getIntegration(db, link.integrationId)?.platform : null, serverAds });
  return (
    <main dir={dirOf(bp.locale)} lang={bp.locale} style={{ ["--brand" as string]: bp.theme.primary }} className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-8 px-4 py-10 text-zinc-800">
      <h1 className="text-2xl font-bold">{x.title}</h1>
      {sections.map((s) => (
        <section key={s.id} id={s.id} className="scroll-mt-6" data-testid={`policy-${s.id}`}>
          <h2 className="mb-3 text-lg font-semibold">{s.title}</h2>
          {s.rows && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              {s.rows.map((r) => (
                <div key={r.label} className="contents">
                  <dt className="text-zinc-500">{r.label}</dt>
                  <dd>
                    <bdi dir={r.ltr ? "ltr" : "auto"}>{r.href ? <a href={r.href} className="underline underline-offset-2">{r.value}</a> : r.value}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {s.points.length > 0 && (
            <ul className="flex list-disc flex-col gap-2 ps-5 leading-relaxed">
              {s.points.map((p, i) => <li key={i}>{p}</li>)}
            </ul>
          )}
        </section>
      ))}
      <Link href={`/s/${store.slug}`} className="font-semibold text-brand underline-offset-4 hover:underline">{x.back}</Link>
    </main>
  );
}

export default function PoliciesPage({ params }: PageProps<"/s/[slug]/policies">) {
  return (
    <Suspense fallback={<div className="min-h-dvh animate-pulse bg-zinc-50" />}>
      <Policies params={params} />
    </Suspense>
  );
}
