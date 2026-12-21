import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { PLATFORMS } from "@/lib/db/schema";
import { json } from "@/lib/http/json";
import { appCredentials } from "@/lib/integrations";
import { listIntegrations, publicIntegration } from "@/lib/integrations/repo";

/** The merchant's connections, and whether each platform runs live or in sandbox on this server. */
export async function GET(req: Request) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  return json({
    platforms: PLATFORMS.map((p) => ({ platform: p, mode: appCredentials(p) ? "live" : "sandbox" })),
    integrations: listIntegrations(getDb(), auth.merchant.id).map(publicIntegration),
  });
}
