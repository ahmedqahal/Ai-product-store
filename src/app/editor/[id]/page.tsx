import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Editor } from "@/components/editor/Editor";
import { getDb } from "@/lib/db/client";
import { requireMerchant } from "@/lib/auth/session";
import { getSeller } from "@/lib/seller/repo";
import { getOwnedStore } from "@/lib/stores/repo";

async function EditorLoader({ params }: { params: PageProps<"/editor/[id]">["params"] }) {
  await connection();
  const { id } = await params;
  const merchant = await requireMerchant(`/editor/${id}`);
  const store = getOwnedStore(getDb(), id, merchant.id);
  if (!store) notFound();
  return (
    <Editor
      storeId={store.id}
      slug={store.slug}
      initialDraft={store.draft}
      initiallyPublished={Boolean(store.publishedAt)}
      aiProvider={store.aiProvider ?? "mock"}
      initialStudio={store.studio ?? null}
      seller={getSeller(getDb(), merchant.id)}
    />
  );
}

export default function EditorPage({ params }: PageProps<"/editor/[id]">) {
  return (
    <Suspense fallback={<div className="h-dvh animate-pulse bg-zinc-100" />}>
      <EditorLoader params={params} />
    </Suspense>
  );
}
