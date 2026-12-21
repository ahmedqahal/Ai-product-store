import { z } from "zod";
import { Faq, type StoreBlueprint } from "@/lib/blueprint/schema";

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Expected #RRGGBB");
const text = (max: number) => z.string().trim().max(max);

/**
 * A merchant's brand kit: set once, applied to any store, and used as the
 * starting point for new ones. Text blocks are the merchant's own words
 * (delivery promise, guarantee, standard FAQs); empty blocks change nothing.
 */
export const BrandKit = z.object({
  logoUrl: z.string().max(2048).regex(/^\/media\/[a-z0-9]{16}\.(jpg|png|webp)$/).optional(),
  primary: hexColor.default("#0F766E"),
  accent: hexColor.default("#F59E0B"),
  radius: z.enum(["none", "md", "xl"]).default("xl"),
  blocks: z
    .object({
      announcement: text(140).default(""),
      deliveryLine: text(200).default(""),
      guaranteeLine: text(200).default(""),
      whatsappNumber: z.string().trim().regex(/^\+?[0-9 ]{0,20}$/).default(""),
      faqs: z.array(Faq).max(12).default([]),
    })
    .prefault({}),
  applyToNewStores: z.boolean().default(true),
});
export type BrandKit = z.infer<typeof BrandKit>;
export type BrandKitInput = z.input<typeof BrandKit>;

/**
 * Apply a kit to a store draft. Look (colours, corners, logo) is replaced;
 * a text block replaces the store's text only when the block is filled in;
 * kit FAQs are added after the store's own, skipping questions it already has.
 */
export function applyBrandKit(bp: StoreBlueprint, kit: BrandKit): StoreBlueprint {
  const b = kit.blocks;
  const known = new Set(bp.faqs.map((f) => f.q.trim()));
  const faqs = [...bp.faqs, ...b.faqs.filter((f) => f.q.trim() && !known.has(f.q.trim()))].slice(0, 12);
  return {
    ...bp,
    theme: { ...bp.theme, primary: kit.primary, accent: kit.accent, radius: kit.radius, logoUrl: kit.logoUrl },
    copy: {
      ...bp.copy,
      announcement: b.announcement || bp.copy.announcement,
      deliveryLine: b.deliveryLine || bp.copy.deliveryLine,
      guaranteeLine: b.guaranteeLine || bp.copy.guaranteeLine,
    },
    faqs,
    checkout: b.whatsappNumber ? { ...bp.checkout, whatsapp: { ...bp.checkout.whatsapp, number: b.whatsappNumber } } : bp.checkout,
  };
}

/** A kit seeded from an existing store, so "save as brand kit" is one click. */
export function kitFromStore(bp: StoreBlueprint): BrandKit {
  return BrandKit.parse({
    logoUrl: bp.theme.logoUrl,
    primary: bp.theme.primary,
    accent: bp.theme.accent,
    radius: bp.theme.radius,
    blocks: {
      announcement: bp.copy.announcement,
      deliveryLine: bp.copy.deliveryLine,
      guaranteeLine: bp.copy.guaranteeLine,
      whatsappNumber: bp.checkout.whatsapp.number,
      faqs: bp.faqs,
    },
  });
}
