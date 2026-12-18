"use client";

import { useState } from "react";
import type { StoreBlueprint } from "@/lib/blueprint/schema";
import { t } from "@/lib/i18n/dict";
import type { StudioResult, StudioTone, UgcScript } from "@/lib/studio/schema";

type Props = {
  storeId: string;
  bp: StoreBlueprint;
  initial: StudioResult | null;
  /** Applies a change to the draft; the editor autosaves and re-renders the preview. */
  apply: (fn: (prev: StoreBlueprint) => StoreBlueprint) => void;
};

function scriptText(sc: UgcScript, d: ReturnType<typeof t>["editor"]): string {
  return [
    `${sc.title} (${sc.totalSeconds}s)`,
    ...sc.beats.map((b) => `[${d.beats[b.label]} · ${b.seconds}s]\n${b.voiceover}\n${d.shot}: ${b.shot}\n${d.caption}: ${b.caption}`),
  ].join("\n\n");
}

/** Ad-Hook & Listing Studio: generate, preview, copy, and apply to the storefront. */
export function StudioPanel({ storeId, bp, initial, apply }: Props) {
  const d = t(bp.locale).editor;
  const tones: StudioTone[] = bp.locale === "en" ? ["en"] : ["gulf", "msa"];
  const [tone, setTone] = useState<StudioTone>(initial?.tone && tones.includes(initial.tone) ? initial.tone : tones[0]);
  const [result, setResult] = useState<StudioResult | null>(initial?.locale === bp.locale ? initial : null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const note = (key: string) => {
    setFlash(key);
    setTimeout(() => setFlash((k) => (k === key ? null : k)), 1500);
  };

  async function generate() {
    setBusy(true);
    const res = await fetch("/api/studio/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ storeId, tone }),
    }).catch(() => null);
    if (res?.ok) {
      setResult(await res.json());
      setError(null);
    } else {
      setError(res?.status === 429 ? t(bp.locale).store.tooMany : t(bp.locale).create.errorGeneric);
    }
    setBusy(false);
  }

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* clipboard can be blocked (e.g. http); the text is still visible to select */
    }
    note(key);
  }

  const btn = "rounded-md border border-zinc-300 px-2 py-1 text-xs font-medium hover:bg-zinc-50";
  const primary = "rounded-md bg-teal-700 px-2 py-1 text-xs font-semibold text-white";

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-teal-700/30 bg-teal-50/40 p-3" data-testid="studio">
      <div>
        <p className="text-sm font-semibold">{d.studio}</p>
        <p className="text-xs text-zinc-500">{d.studioHint}</p>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-zinc-500">{d.studioTone}</span>
        <div className="flex gap-1 rounded-lg bg-white p-0.5 text-xs">
          {tones.map((tn) => (
            <button key={tn} type="button" aria-pressed={tone === tn} onClick={() => setTone(tn)} className={`rounded-md px-2 py-1 ${tone === tn ? "bg-teal-700 text-white" : "text-zinc-500"}`}>
              {d.tones[tn]}
            </button>
          ))}
        </div>
      </div>
      <button type="button" onClick={generate} disabled={busy} data-testid="studio-generate" className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">
        {busy ? d.studioGenerating : d.studioGenerate}
      </button>

      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}

      {result && (
        <div className="flex flex-col gap-4" lang={result.locale}>
          <p className="text-[11px] text-zinc-400">{result.provider} · {result.status}</p>

          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-zinc-500">{d.hooks}</h3>
            {result.hooks.map((h, i) => (
              <div key={h.angle} className="rounded-lg bg-white p-2" data-testid={`hook-${i}`}>
                <p className="text-[11px] font-semibold text-teal-700">{d.angles[h.angle]}</p>
                <p className="text-sm">{h.text}</p>
                <p className="mt-1 text-xs text-zinc-500">▢ {h.onScreenText}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" className={btn} onClick={() => copy(h.text, `h${i}`)}>{flash === `h${i}` ? d.copied : d.copy}</button>
                  <button
                    type="button"
                    className={primary}
                    data-testid={`use-hook-${i}`}
                    onClick={() => {
                      apply((p) => ({ ...p, copy: { ...p.copy, heroHeadline: h.onScreenText.slice(0, 140), heroSubheadline: h.text.slice(0, 280) } }));
                      note(`u${i}`);
                    }}
                  >
                    {flash === `u${i}` ? d.applied : d.useAsHeadline}
                  </button>
                </div>
              </div>
            ))}
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-zinc-500">{d.scripts}</h3>
            {result.scripts.map((sc, i) => (
              <details key={i} className="rounded-lg bg-white p-2">
                <summary className="cursor-pointer text-sm font-medium">
                  {sc.title} · {sc.totalSeconds}s <span className="text-xs text-zinc-400">({d.angles[sc.angle]})</span>
                </summary>
                <ol className="mt-2 flex flex-col gap-2">
                  {sc.beats.map((b) => (
                    <li key={b.label} className="border-s-2 border-teal-700/40 ps-2 text-xs">
                      <p className="font-semibold">{d.beats[b.label]} · {b.seconds}s</p>
                      <p className="text-sm">{b.voiceover}</p>
                      <p className="text-zinc-500">{d.shot}: {b.shot}</p>
                      <p className="text-zinc-500">{d.caption}: {b.caption}</p>
                    </li>
                  ))}
                </ol>
                <button type="button" className={`${btn} mt-2`} onClick={() => copy(scriptText(sc, d), `s${i}`)}>{flash === `s${i}` ? d.copied : d.copy}</button>
              </details>
            ))}
          </section>

          <section className="flex flex-col gap-2 rounded-lg bg-white p-2">
            <h3 className="text-xs font-semibold text-zinc-500">{d.listing}</h3>
            <p className="font-semibold">{result.listing.headline}</p>
            <p className="text-sm text-zinc-600">{result.listing.subheadline}</p>
            <ul className="list-inside list-disc text-sm">
              {result.listing.bullets.map((b) => <li key={b}>{b}</li>)}
            </ul>
            <p className="text-sm text-zinc-700">{result.listing.description}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={primary}
                data-testid="apply-listing"
                onClick={() => {
                  const L = result.listing;
                  apply((p) => ({
                    ...p,
                    product: { ...p.product, summary: L.description.slice(0, 600) },
                    copy: { ...p.copy, heroHeadline: L.headline.slice(0, 140), heroSubheadline: L.subheadline.slice(0, 280) },
                  }));
                  note("listing");
                }}
              >
                {flash === "listing" ? d.applied : d.applyListing}
              </button>
              <button type="button" className={btn} onClick={() => copy([result.listing.headline, result.listing.subheadline, ...result.listing.bullets.map((b) => `• ${b}`), result.listing.description].join("\n"), "lc")}>
                {flash === "lc" ? d.copied : d.copy}
              </button>
            </div>
          </section>

          <section className="flex flex-col gap-2 rounded-lg bg-white p-2">
            <h3 className="text-xs font-semibold text-zinc-500">{d.faqs}</h3>
            {result.faqs.map((f) => (
              <div key={f.q} className="text-sm">
                <p className="font-medium">{f.q}</p>
                <p className="text-zinc-600">{f.a}</p>
              </div>
            ))}
            <button
              type="button"
              className={`${primary} self-start`}
              data-testid="apply-faqs"
              onClick={() => {
                apply((p) => ({ ...p, faqs: result.faqs.slice(0, 12), sections: { ...p.sections, faqs: true } }));
                note("faqs");
              }}
            >
              {flash === "faqs" ? d.applied : d.applyFaqs}
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
