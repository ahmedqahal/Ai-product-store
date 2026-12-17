import type { GenerateInput } from "@/lib/ai/types";
import { mockCopy } from "@/lib/ai/mock";
import { buildBlueprint } from "@/lib/blueprint/build";

export const input = (over: Partial<GenerateInput> = {}): GenerateInput => ({
  locale: "ar",
  layoutMode: "landing_page",
  themePreset: "clean",
  enhancePhotos: false,
  product: { name: "مروحة رقبة", description: "مروحة بدون شفرات. بطارية ٨ ساعات.", price: 149, currency: "SAR" },
  imageUrls: [],
  ...over,
});

export const blueprint = (over: Partial<GenerateInput> = {}) => {
  const i = input(over);
  return buildBlueprint(i, mockCopy({ input: i, images: [] }), []);
};
