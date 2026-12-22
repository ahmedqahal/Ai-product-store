"use client";

import { useId } from "react";
import type { StoreBlueprint } from "@/lib/blueprint/schema";
import { shopVariants } from "@/lib/blueprint/variants";
import { t } from "@/lib/i18n/dict";
import { formatAmount } from "@/lib/money";

/** Colour / size choice. Shows each choice's price when they aren't all the same. */
export function VariantPicker({ bp, value, onChange, error }: { bp: StoreBlueprint; value: string | null; onChange: (id: string) => void; error?: string }) {
  const d = t(bp.locale).store;
  const group = useId();
  const variants = shopVariants(bp);
  const price = (v: (typeof variants)[number]) => v.price ?? bp.product.price;
  const pricesDiffer = variants.some((v) => price(v) !== price(variants[0]));
  return (
    <fieldset data-testid="variants" aria-invalid={Boolean(error)}>
      <legend className="mb-2 text-sm font-medium">{d.chooseOption}</legend>
      <div className="flex flex-wrap gap-2">
        {variants.map((v) => (
          <label
            key={v.id}
            className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border-2 px-4 py-2 text-sm font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand ${v.id === value ? "border-brand bg-brand/5" : error ? "border-red-500" : "border-zinc-200"}`}
          >
            <input type="radio" name={group} className="sr-only" checked={v.id === value} onChange={() => onChange(v.id)} />
            <span dir="auto">{v.label}</span>
            {pricesDiffer && <span className="font-normal text-zinc-600">{formatAmount(price(v), bp.product.currency, bp.locale)}</span>}
          </label>
        ))}
      </div>
      {error && <p className="mt-1 text-xs text-red-600" role="alert">{error}</p>}
    </fieldset>
  );
}
