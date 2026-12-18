import { z } from "zod";
import { Currency, LayoutMode, Locale, ThemePreset } from "@/lib/blueprint/schema";

/** Validated input to store generation (from /create or a later import). */
export const GenerateInput = z.object({
  locale: Locale,
  layoutMode: LayoutMode,
  themePreset: ThemePreset.default("clean"),
  enhancePhotos: z.boolean().default(false),
  product: z.object({
    name: z.string().trim().max(120).default(""),
    description: z.string().trim().max(8000).default(""),
    price: z.number().nonnegative().max(1_000_000).optional(),
    currency: Currency.default("SAR"),
    url: z.string().url().max(2048).optional(),
  }),
  /** Public URLs of uploaded or imported images. */
  imageUrls: z.array(z.string().max(2048)).max(3).default([]),
});
export type GenerateInput = z.infer<typeof GenerateInput>;

/**
 * What the AI is asked to write. Deliberately loose (no length limits):
 * structured-output engines support few constraints, so limits are enforced
 * afterwards by `repairCopy`, which trims instead of rejecting.
 */
export const AiCopy = z.object({
  productName: z.string(),
  tagline: z.string(),
  summary: z.string(),
  announcement: z.string(),
  heroHeadline: z.string(),
  heroSubheadline: z.string(),
  ctaLabel: z.string(),
  problem: z.object({ title: z.string(), body: z.string() }),
  solution: z.object({ title: z.string(), body: z.string() }),
  benefits: z.array(
    z.object({
      title: z.string(),
      body: z.string(),
      icon: z.enum(["spark", "shield", "truck", "clock", "heart", "star", "leaf", "bolt"]),
    }),
  ),
  howItWorks: z.array(z.object({ title: z.string(), body: z.string() })),
  faqs: z.array(z.object({ q: z.string(), a: z.string() })),
  comparison: z.object({
    leftLabel: z.string(),
    rightLabel: z.string(),
    rows: z.array(z.object({ left: z.string(), right: z.string() })),
  }),
  deliveryLine: z.string(),
  guaranteeLine: z.string(),
});
export type AiCopy = z.infer<typeof AiCopy>;

export type ImageInput = { mediaType: "image/jpeg" | "image/png" | "image/webp"; base64: string };

export type CopyRequest = {
  input: GenerateInput;
  /** Facts pulled from a product URL, if any (already budgeted). */
  importedFacts?: string;
  images: ImageInput[];
};

export type CopyResult = {
  copy: unknown; // raw, validated/repaired by the caller
  provider: string;
  model?: string;
};

/** Swappable text/vision model. Image generation & enhancement get their own adapters in Phase 4. */
export type StudioAiRequest = { system: string; prompt: string };

export interface AiProvider {
  readonly name: string;
  generateCopy(req: CopyRequest): Promise<CopyResult>;
  /** Ad-Hook & Listing Studio. Returns raw output; validated/repaired by the caller. Mock-only providers may omit it. */
  generateStudio?(req: StudioAiRequest): Promise<unknown>;
}
