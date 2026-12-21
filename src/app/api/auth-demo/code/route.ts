import { connection } from "next/server";
import { demoCodesEnabled, takeDemoCode } from "@/lib/auth/demo-codes";
import { clientIp, limited } from "@/lib/guard/rate-limit";
import { json, problem } from "@/lib/http/json";

/** Demo mode only: the last sign-in code sent to a phone, so it can be shown on screen. */
export async function GET(req: Request) {
  await connection(); // never prerender: the answer changes per request
  if (!demoCodesEnabled()) return problem(404, "not_found");
  const rl = limited("storefront", `demo:${clientIp(req.headers)}`);
  if (rl) return rl;
  const phone = new URL(req.url).searchParams.get("phone") ?? "";
  const code = takeDemoCode(phone);
  return code ? json({ code }) : problem(404, "not_found");
}
