import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { problem } from "@/lib/http/json";
import { getAuth } from "./auth";

export type Merchant = { id: string; name: string; email: string; phoneNumber: string | null };

function toMerchant(u: { id: string; name: string; email: string; phoneNumber?: string | null }): Merchant {
  return { id: u.id, name: u.name, email: u.email.endsWith("@phone.invalid") ? "" : u.email, phoneNumber: u.phoneNumber ?? null };
}

/** The signed-in merchant for a request, or null. Always checks the session in the DB. */
export async function getMerchant(h?: Headers): Promise<Merchant | null> {
  const s = await getAuth().api.getSession({ headers: h ?? (await headers()) });
  return s ? toMerchant(s.user) : null;
}

/** For pages: the merchant, or a redirect to sign-in that comes back here. */
export async function requireMerchant(next: string): Promise<Merchant> {
  const m = await getMerchant();
  if (!m) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  return m;
}

/** For route handlers: the merchant, or a ready 401 response. */
export async function merchantOr401(req: Request): Promise<{ merchant: Merchant } | { res: Response }> {
  const m = await getMerchant(req.headers);
  return m ? { merchant: m } : { res: problem(401, "unauthorized") };
}
