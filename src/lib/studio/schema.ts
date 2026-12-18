import { z } from "zod";

/** Ad-Hook & Listing Studio contracts. */

export const HOOK_ANGLES = ["pain_point", "curiosity_demo", "comparison", "objection", "seasonal_offer"] as const;
export const HookAngle = z.enum(HOOK_ANGLES);
export type HookAngle = z.infer<typeof HookAngle>;

/** msa = Modern Standard Arabic, gulf = Saudi/Gulf dialect, en = English. */
export const STUDIO_TONES = ["msa", "gulf", "en"] as const;
export const StudioTone = z.enum(STUDIO_TONES);
export type StudioTone = z.infer<typeof StudioTone>;

export const StudioRequest = z.object({
  storeId: z.string().min(1).max(40),
  tone: StudioTone.optional(),
});
export type StudioRequest = z.infer<typeof StudioRequest>;

export const BEAT_LABELS = ["hook", "problem_demo", "proof", "cta"] as const;

/**
 * What the model is asked to return. Loose on purpose (structured-output
 * engines support few constraints); `normalizeStudio` enforces shape/limits.
 */
export const AiStudio = z.object({
  hooks: z.array(z.object({ angle: HookAngle, text: z.string(), onScreenText: z.string() })),
  scripts: z.array(
    z.object({
      title: z.string(),
      angle: HookAngle,
      beats: z.array(
        z.object({
          label: z.enum(BEAT_LABELS),
          seconds: z.number(),
          voiceover: z.string(),
          shot: z.string(),
          caption: z.string(),
        }),
      ),
    }),
  ),
  listing: z.object({
    headline: z.string(),
    subheadline: z.string(),
    bullets: z.array(z.string()),
    description: z.string(),
  }),
  faqs: z.array(z.object({ q: z.string(), a: z.string() })),
});
export type AiStudio = z.infer<typeof AiStudio>;

const s = (max: number) => z.string().trim().min(1).max(max);

export const Hook = z.object({ angle: HookAngle, text: s(220), onScreenText: s(90) });
export type Hook = z.infer<typeof Hook>;

export const ScriptBeat = z.object({
  label: z.enum(BEAT_LABELS),
  seconds: z.number().int().min(1).max(15),
  voiceover: s(300),
  shot: s(200),
  caption: s(90),
});

export const UgcScript = z.object({
  title: s(100),
  angle: HookAngle,
  totalSeconds: z.number().int().min(10).max(45),
  beats: z.array(ScriptBeat).length(4),
});
export type UgcScript = z.infer<typeof UgcScript>;

export const StudioResult = z.object({
  tone: StudioTone,
  locale: z.enum(["ar", "en"]),
  hooks: z.array(Hook).length(5),
  scripts: z.array(UgcScript).min(1).max(3),
  listing: z.object({
    headline: s(140),
    subheadline: s(280),
    bullets: z.array(s(140)).min(3).max(6),
    description: s(900),
  }),
  faqs: z.array(z.object({ q: s(200), a: s(800) })).min(3).max(8),
  provider: z.string().max(20),
  status: z.enum(["valid", "repaired", "fallback"]),
  generatedAt: z.string(),
});
export type StudioResult = z.infer<typeof StudioResult>;
