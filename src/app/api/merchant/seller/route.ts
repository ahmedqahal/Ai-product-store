import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { json, readJson } from "@/lib/http/json";
import { saveSeller } from "@/lib/seller/repo";
import { SellerProfile } from "@/lib/seller/schema";

/** Save the signed-in merchant's business details. Live on every published store at once. */
export async function PUT(req: Request) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const body = await readJson(req, SellerProfile, 8_000);
  if (!body.ok) return body.res;
  return json({ seller: saveSeller(getDb(), auth.merchant.id, body.data) });
}
