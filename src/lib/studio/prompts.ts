import type { StoreBlueprint } from "@/lib/blueprint/schema";
import { budgetPrompt } from "@/lib/ai/budget";
import type { StudioTone } from "./schema";

/** Byte-stable system prompt (prompt-cacheable). */
export const STUDIO_SYSTEM_PROMPT = `You write short-form ad creative and product listing copy for a single-product store selling to shoppers in the Gulf and the wider Arab world, and globally.

Return:
- hooks: exactly 5, one per angle in this order: pain_point, curiosity_demo, comparison, objection, seasonal_offer. Each hook is what is said in the first 2-3 seconds (under 25 words) plus onScreenText (under 8 words).
- scripts: 3 scripts of 20 to 30 seconds total, angles pain_point, comparison, objection. Each has exactly 4 beats in order: hook (2-4s), problem_demo (8-12s), proof (6-10s), cta (3-6s). Each beat has voiceover, shot (camera direction a phone creator can film), and caption (on-screen text, under 8 words).
- listing: headline (under 10 words), subheadline (under 25 words), 3 to 6 bullets, description (2 to 4 sentences).
- faqs: 4 to 6 questions a buyer asks before paying cash on delivery.

Rules:
- Language and tone: "msa" = natural Modern Standard Arabic; "gulf" = Saudi/Gulf colloquial Arabic as creators actually speak on TikTok and Snapchat; "en" = plain, direct English. In Arabic, write numbers with Western digits (0-9), matching the prices on the page.
- Use only facts given. Never invent statistics, ratings, reviews, testimonials, certifications, medical or safety claims, delivery times or return windows.
- "proof" beats show the product working on camera (a demo, a before/after the viewer can see), not claims or numbers.
- seasonal_offer may only mention a discount that appears in the facts. If none, make it about gifting or the season without a discount.
- Mention cash on delivery only if the facts say it is available.`;

export function buildStudioPrompt(bp: StoreBlueprint, tone: StudioTone): string {
  const best = bp.bundles.enabled ? [...bp.bundles.tiers].sort((a, b) => b.discountPct - a.discountPct)[0] : undefined;
  const pinned = {
    Tone: tone,
    "Product name": bp.product.name,
    Price: `${bp.product.price} ${bp.product.currency}`,
    "Best bundle offer": best && best.discountPct > 0 ? `buy ${best.qty}, save ${best.discountPct}%` : "none",
    "Cash on delivery": bp.checkout.paymentMethods.includes("cod") ? "available" : "not available",
  };
  const details = [
    bp.product.tagline,
    bp.product.summary,
    bp.copy.heroSubheadline,
    ...bp.copy.benefits.map((b) => `${b.title}: ${b.body}`),
    ...bp.faqs.map((f) => `Q: ${f.q} A: ${f.a}`),
  ]
    .filter(Boolean)
    .join("\n");
  return `Write the ad hooks, scripts, listing and FAQs for this product.\n\n${budgetPrompt(pinned, details, 2500)}`;
}
