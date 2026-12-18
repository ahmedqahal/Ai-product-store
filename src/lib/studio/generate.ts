import { getAiProvider } from "@/lib/ai";
import type { StoreBlueprint } from "@/lib/blueprint/schema";
import { mockStudio } from "./mock";
import { STUDIO_SYSTEM_PROMPT, buildStudioPrompt } from "./prompts";
import { AiStudio, BEAT_LABELS, HOOK_ANGLES, StudioResult, type StudioTone } from "./schema";

const clip = (s: string, max: number) => {
  const v = (s ?? "").trim();
  return v.length > max ? v.slice(0, max - 1).trimEnd() + "…" : v;
};

function extractJson(text: string): unknown {
  const body = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? text;
  const a = body.indexOf("{");
  const b = body.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(body.slice(a, b + 1));
  } catch {
    return null;
  }
}

/**
 * Validate → repair → fallback. Missing hook angles, malformed scripts or
 * short lists are filled from the deterministic generator so the merchant
 * always gets 5 hooks, complete 4-beat scripts, a listing and FAQs.
 */
export function normalizeStudio(
  raw: unknown,
  bp: StoreBlueprint,
  tone: StudioTone,
  provider: string,
): StudioResult {
  const base = mockStudio(bp, tone);
  const parsed = AiStudio.safeParse(typeof raw === "string" ? extractJson(raw) : raw);
  let status: StudioResult["status"] = parsed.success ? "valid" : "fallback";
  const ai = parsed.success ? parsed.data : base;

  const hooks = HOOK_ANGLES.map((angle) => {
    const h = ai.hooks.find((x) => x.angle === angle && x.text.trim() && x.onScreenText.trim());
    if (!h) status = status === "valid" ? "repaired" : status;
    const use = h ?? base.hooks.find((x) => x.angle === angle)!;
    return { angle, text: clip(use.text, 220), onScreenText: clip(use.onScreenText, 90) };
  });

  const scripts = ai.scripts
    .map((sc) => {
      const beats = BEAT_LABELS.map((label) => sc.beats.find((b) => b.label === label));
      if (beats.some((b) => !b || !b.voiceover.trim() || !b.shot.trim() || !b.caption.trim())) return null;
      const fixed = beats.map((b) => ({
        label: b!.label,
        seconds: Math.min(15, Math.max(1, Math.round(b!.seconds))),
        voiceover: clip(b!.voiceover, 300),
        shot: clip(b!.shot, 200),
        caption: clip(b!.caption, 90),
      }));
      const total = fixed.reduce((n, b) => n + b.seconds, 0);
      return { title: clip(sc.title || sc.angle, 100), angle: sc.angle, totalSeconds: Math.min(45, Math.max(10, total)), beats: fixed };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .slice(0, 3);
  if (scripts.length === 0) {
    status = status === "valid" ? "repaired" : status;
    for (const sc of base.scripts) {
      const beats = sc.beats.map((b) => ({ ...b, seconds: Math.round(b.seconds) }));
      scripts.push({ title: sc.title, angle: sc.angle, totalSeconds: beats.reduce((n, b) => n + b.seconds, 0), beats });
    }
  }

  let bullets = ai.listing.bullets.map((b) => clip(b, 140)).filter(Boolean).slice(0, 6);
  if (bullets.length < 3) bullets = base.listing.bullets.slice(0, 6);
  let faqs = ai.faqs.filter((f) => f.q.trim() && f.a.trim()).map((f) => ({ q: clip(f.q, 200), a: clip(f.a, 800) })).slice(0, 8);
  if (faqs.length < 3) faqs = base.faqs;

  const candidate = {
    tone,
    locale: tone === "en" ? "en" : "ar",
    hooks,
    scripts,
    listing: {
      headline: clip(ai.listing.headline || base.listing.headline, 140),
      subheadline: clip(ai.listing.subheadline || base.listing.subheadline, 280),
      bullets,
      description: clip(ai.listing.description || base.listing.description, 900),
    },
    faqs,
    provider,
    status,
    generatedAt: new Date().toISOString(),
  };
  const out = StudioResult.safeParse(candidate);
  if (out.success) return out.data;
  // Last resort: pure deterministic output.
  return StudioResult.parse({ ...normalizeMock(base, tone), status: "fallback" });
}

function normalizeMock(base: AiStudio, tone: StudioTone): Omit<StudioResult, "status"> {
  return {
    tone,
    locale: tone === "en" ? "en" : "ar",
    hooks: base.hooks,
    scripts: base.scripts.map((s) => ({ ...s, totalSeconds: s.beats.reduce((n, b) => n + b.seconds, 0) })),
    listing: base.listing,
    faqs: base.faqs,
    provider: "mock",
    generatedAt: new Date().toISOString(),
  };
}

export function defaultTone(bp: StoreBlueprint): StudioTone {
  return bp.locale === "en" ? "en" : "gulf";
}

export async function generateStudio(bp: StoreBlueprint, toneIn?: StudioTone): Promise<StudioResult> {
  // Tone must match the store language; an English store can't get Arabic hooks by accident.
  const tone: StudioTone = bp.locale === "en" ? "en" : toneIn && toneIn !== "en" ? toneIn : defaultTone(bp);
  const provider = getAiProvider();
  if (provider.generateStudio) {
    try {
      const raw = await provider.generateStudio({ system: STUDIO_SYSTEM_PROMPT, prompt: buildStudioPrompt(bp, tone) });
      return normalizeStudio(raw, bp, tone, provider.name);
    } catch (e) {
      console.error("[studio] provider failed, using mock:", e instanceof Error ? e.message : e);
      return { ...normalizeStudio(mockStudio(bp, tone), bp, tone, "mock"), status: "fallback" };
    }
  }
  return normalizeStudio(mockStudio(bp, tone), bp, tone, "mock");
}
