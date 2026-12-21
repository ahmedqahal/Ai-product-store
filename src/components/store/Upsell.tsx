"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Currency, Locale } from "@/lib/blueprint/schema";
import { t } from "@/lib/i18n/dict";
import { formatMoney } from "@/lib/money";

/** Receipt upsell: one tap adds one more unit to the pending COD order. */
export function Upsell({
  orderId, locale, currency, pct, price, added = false,
}: { orderId: string; locale: Locale; currency: Currency; pct: number; price: number; added?: boolean }) {
  const d = t(locale).order;
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">(added ? "done" : "idle");
  if (state === "done") return <p className="rounded-2xl bg-green-50 p-4 text-center font-semibold text-green-800" data-testid="upsell-done">{d.upsellAdded}</p>;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border-2 border-brand/40 bg-brand/5 p-5 text-center" data-testid="upsell">
      <p className="text-lg font-bold">{d.upsellTitle(pct)}</p>
      <p className="text-sm text-zinc-600">{d.upsellHint}</p>
      <button
        type="button"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/upsell`, { method: "POST" }).catch(() => null);
          if (res?.ok) {
            setState("done");
            router.refresh();
          } else setState("error");
        }}
        className="rounded-xl bg-brand px-6 py-3 font-bold text-white disabled:opacity-60"
      >
        {d.upsellCta(formatMoney(price, currency, locale))}
      </button>
      {state === "error" && <p className="text-sm text-red-600">{t(locale).create.errorGeneric}</p>}
    </div>
  );
}
