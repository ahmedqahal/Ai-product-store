import { merchantOr401 } from "@/lib/auth/session";
import { getBrandKit, saveBrandKit } from "@/lib/brand/repo";
import { BrandKit } from "@/lib/brand/schema";
import { getDb } from "@/lib/db/client";
import { json, readJson } from "@/lib/http/json";

/** The signed-in merchant's brand kit (null until they save one). */
export async function GET(req: Request) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  return json({ kit: getBrandKit(getDb(), auth.merchant.id) });
}

export async function PUT(req: Request) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const body = await readJson(req, BrandKit);
  if (!body.ok) return body.res;
  return json({ kit: saveBrandKit(getDb(), auth.merchant.id, body.data) });
}
