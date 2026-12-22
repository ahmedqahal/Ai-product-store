import "server-only";
import { getOtpSender } from "@/lib/cod-shield/otp";
import { demoCodesEnabled } from "./demo-codes";

/**
 * Phone sign-in is offered only when a code can actually reach the merchant:
 * a live OTP sender is configured, or demo codes are on (dev and e2e).
 * Otherwise the sign-in page shows email only.
 */
export function phoneSignInAvailable(): boolean {
  return !getOtpSender().demo || demoCodesEnabled();
}
