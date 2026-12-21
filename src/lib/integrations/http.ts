import { problem } from "@/lib/http/json";
import { PlatformError } from "./types";

/** A platform failure as our API error: 409 asks the merchant to reconnect, 502 is the platform's fault. */
export function platformProblem(e: unknown) {
  if (e instanceof PlatformError) {
    if (e.status === 401) return problem(409, "reconnect_required");
    return problem(502, "platform_error", { message: e.message });
  }
  throw e;
}
