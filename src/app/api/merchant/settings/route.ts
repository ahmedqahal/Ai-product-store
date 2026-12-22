import { z } from "zod";
import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { json, readJson } from "@/lib/http/json";
import { setOrderEmails } from "@/lib/notify/order-alerts";

const Body = z.object({ orderEmails: z.boolean() });

/** Turn new-order emails on or off. They only ever go to the merchant's own sign-in address. */
export async function PUT(req: Request) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const body = await readJson(req, Body, 500);
  if (!body.ok) return body.res;
  setOrderEmails(getDb(), auth.merchant.id, body.data.orderEmails);
  return json({ orderEmails: body.data.orderEmails });
}
