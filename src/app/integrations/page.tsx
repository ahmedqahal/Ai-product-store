import { connection } from "next/server";
import { Suspense } from "react";
import { IntegrationsView } from "@/components/integrations/IntegrationsView";
import { requireMerchant } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { PLATFORMS } from "@/lib/db/schema";
import { appCredentials } from "@/lib/integrations";
import { listIntegrations, publicIntegration } from "@/lib/integrations/repo";

async function Loader({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const merchant = await requireMerchant("/integrations");
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.slice(0, 60) : null);
  return (
    <IntegrationsView
      platforms={PLATFORMS.map((p) => ({ platform: p, mode: appCredentials(p) ? "live" : "sandbox" }))}
      initial={listIntegrations(getDb(), merchant.id).map(publicIntegration)}
      connected={one(sp.connected)}
      error={one(sp.error)}
    />
  );
}

export default function IntegrationsPage(props: PageProps<"/integrations">) {
  return (
    <Suspense fallback={<div className="min-h-dvh animate-pulse bg-zinc-50" />}>
      <Loader searchParams={props.searchParams} />
    </Suspense>
  );
}
