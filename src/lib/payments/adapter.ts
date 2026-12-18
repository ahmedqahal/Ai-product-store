import type { PaymentMethod } from "@/lib/blueprint/schema";
import type { OrderRow } from "@/lib/db/schema";

/**
 * Unified payment interface. Phase 1 ships `cod`. Moyasar, Tap and Stripe
 * implement the same interface in Phase 3, each with a sandbox mode and
 * verified, idempotent webhooks.
 */
export type PaymentStart =
  | { kind: "confirmed"; redirectTo: string } // e.g. COD: nothing to pay now
  | { kind: "redirect"; url: string; providerRef: string } // hosted checkout
  | { kind: "unavailable"; reason: string };

export type WebhookResult =
  | { ok: true; orderId: string; paymentStatus: OrderRow["paymentStatus"]; eventId: string }
  | { ok: false; reason: "bad_signature" | "unknown_event" | "not_configured" };

export interface PaymentAdapter {
  readonly method: PaymentMethod;
  /** True when live credentials are present; false means sandbox/mock. */
  readonly live: boolean;
  isAvailable(): boolean;
  start(order: OrderRow, ctx: { baseUrl: string }): Promise<PaymentStart>;
  /** Verify signature and map the provider event. Never trust the body before verifying. */
  handleWebhook?(rawBody: string, headers: Headers): Promise<WebhookResult>;
}

export class CodAdapter implements PaymentAdapter {
  readonly method = "cod" as const;
  readonly live = true;
  isAvailable() {
    return true;
  }
  async start(order: OrderRow): Promise<PaymentStart> {
    return { kind: "confirmed", redirectTo: `/order/${order.id}` };
  }
}

class NotYetAdapter implements PaymentAdapter {
  readonly live = false;
  constructor(readonly method: Exclude<PaymentMethod, "cod">) {}
  isAvailable() {
    return false;
  }
  async start(): Promise<PaymentStart> {
    // TODO(Phase 3): implement the provider API call. Mock/demo mode until keys are set.
    return { kind: "unavailable", reason: `${this.method} arrives in Phase 3` };
  }
}

export function getPaymentAdapter(method: PaymentMethod): PaymentAdapter {
  switch (method) {
    case "cod":
      return new CodAdapter();
    default:
      return new NotYetAdapter(method);
  }
}
