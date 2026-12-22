import { mockCopy } from "@/lib/ai/mock";
import { AiCopy, type CopyRequest, type GenerateInput } from "@/lib/ai/types";
import type { BundleTier, Locale, StoreBlueprint, ThemePreset } from "./schema";
import { StoreBlueprint as StoreBlueprintSchema } from "./schema";
import { t } from "@/lib/i18n/dict";

export const THEMES: Record<ThemePreset, { primary: string; accent: string }> = {
  clean: { primary: "#0F766E", accent: "#F59E0B" },
  bold: { primary: "#111827", accent: "#DC2626" },
  warm: { primary: "#9A3412", accent: "#CA8A04" },
};

export function defaultTiers(locale: Locale): BundleTier[] {
  const ar = locale === "ar";
  return [
    { id: "t1", qty: 1, discountPct: 0, label: ar ? "قطعة واحدة" : "Buy 1" },
    { id: "t2", qty: 2, discountPct: 15, label: ar ? "قطعتان" : "Buy 2" },
    // "Best value" is a fact (lowest price per piece); "most popular" would need sales.
    { id: "t3", qty: 3, discountPct: 25, label: ar ? "3 قطع" : "Buy 3", badge: ar ? "أفضل قيمة" : "Best value" },
  ];
}

/** Strip code fences / prose around a JSON object. */
function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Overlay well-typed fields from `partial` onto `base` (one level deep for objects). */
function overlay<T extends Record<string, unknown>>(base: T, partial: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(partial)) {
    if (!(k in base) || v === null || v === undefined) continue;
    const b = base[k];
    if (typeof b === "string" && typeof v === "string" && v.trim()) out[k] = v;
    else if (Array.isArray(b) && Array.isArray(v) && v.length) out[k] = v;
    else if (isObj(b) && isObj(v)) out[k] = { ...b, ...v };
  }
  return out as T;
}

export type RepairOutcome = { copy: AiCopy; status: "valid" | "repaired" | "fallback" };

/**
 * Validate AI copy. Valid output passes through; partially broken output is
 * merged over the deterministic template field-by-field; anything unusable
 * falls back to the template entirely. Never throws.
 */
export function repairCopy(raw: unknown, req: CopyRequest): RepairOutcome {
  const value = typeof raw === "string" ? extractJson(raw) : raw;
  const direct = AiCopy.safeParse(value);
  if (direct.success) return { copy: direct.data, status: "valid" };

  const template = mockCopy(req);
  if (isObj(value)) {
    const merged = AiCopy.safeParse(overlay(template, value));
    if (merged.success) {
      // Drop malformed array items rather than the whole array.
      return { copy: merged.data, status: "repaired" };
    }
  }
  return { copy: template, status: "fallback" };
}

const clip = (s: string | undefined, max: number) => {
  const v = (s ?? "").trim();
  return v.length > max ? v.slice(0, max - 1).trimEnd() + "…" : v;
};

/** Assemble a full, schema-valid blueprint from validated input + copy. */
export function buildBlueprint(input: GenerateInput, copy: AiCopy, imageUrls: string[]): StoreBlueprint {
  const locale = input.locale;
  const productOnly = input.layoutMode === "product_only";
  const benefits = copy.benefits
    .filter((b) => b.title && b.body)
    .slice(0, 5)
    .map((b) => ({ title: clip(b.title, 80), body: clip(b.body, 280), icon: b.icon }));

  const candidate = {
    locale,
    layoutMode: input.layoutMode,
    theme: { preset: input.themePreset, ...THEMES[input.themePreset] },
    product: {
      name: clip(copy.productName || input.product.name || "Product", 120),
      tagline: clip(copy.tagline, 160),
      summary: clip(copy.summary, 600),
      price: input.product.price ?? 0,
      currency: input.product.currency,
      images: imageUrls.slice(0, 3).map((url) => ({ url, alt: clip(copy.productName, 200) })),
    },
    copy: {
      announcement: clip(copy.announcement, 140),
      heroHeadline: clip(copy.heroHeadline || copy.productName || "Product", 140),
      heroSubheadline: clip(copy.heroSubheadline, 280),
      // product_only uses the fixed "Buy Now" Purchasing Button; landing pages take the AI label.
      ctaLabel: productOnly ? t(locale).store.buyNow : clip(copy.ctaLabel, 40),
      problem: { title: clip(copy.problem.title, 120), body: clip(copy.problem.body, 600) },
      solution: { title: clip(copy.solution.title, 120), body: clip(copy.solution.body, 600) },
      benefits,
      howItWorks: copy.howItWorks.slice(0, 4).map((s) => ({ title: clip(s.title, 120), body: clip(s.body, 600) })),
      deliveryLine: clip(copy.deliveryLine, 200),
      guaranteeLine: clip(copy.guaranteeLine, 200),
    },
    bundles: { enabled: true, tiers: defaultTiers(locale), defaultTierId: "t1" },
    reviews: [],
    faqs: copy.faqs.filter((f) => f.q && f.a).slice(0, 6).map((f) => ({ q: clip(f.q, 200), a: clip(f.a, 800) })),
    comparison: {
      enabled: false,
      mode: "vs" as const,
      leftLabel: clip(copy.comparison.leftLabel, 60),
      rightLabel: clip(copy.comparison.rightLabel, 60),
      rows: copy.comparison.rows.slice(0, 6).map((r) => ({ left: clip(r.left, 120), right: clip(r.right, 120) })),
    },
    sections: {
      announcement: true,
      problemSolution: !productOnly,
      benefits: !productOnly,
      howItWorks: !productOnly,
      comparison: false,
      bundles: true,
      reviews: !productOnly,
      faqs: !productOnly,
    },
  };

  return StoreBlueprintSchema.parse(candidate);
}

/** Apply a layout switch with sensible section defaults for the new mode. */
export function switchLayout(bp: StoreBlueprint, mode: StoreBlueprint["layoutMode"]): StoreBlueprint {
  if (bp.layoutMode === mode) return bp;
  const story = mode === "landing_page";
  return {
    ...bp,
    layoutMode: mode,
    copy: {
      ...bp.copy,
      // Swap only the default labels; keep a label the merchant wrote themselves.
      ctaLabel:
        bp.copy.ctaLabel === t(bp.locale).store.buyNow || bp.copy.ctaLabel === t(bp.locale).store.orderNow || !bp.copy.ctaLabel
          ? story ? t(bp.locale).store.orderNow : t(bp.locale).store.buyNow
          : bp.copy.ctaLabel,
    },
    sections: {
      ...bp.sections,
      problemSolution: story,
      benefits: story,
      howItWorks: story,
      reviews: story,
      faqs: story,
    },
  };
}
