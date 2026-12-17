"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CURRENCIES, type Currency, type LayoutMode, type Locale, type ThemePreset } from "@/lib/blueprint/schema";
import { dirOf, t } from "@/lib/i18n/dict";

type Source = "describe" | "photos" | "url";

/** /create: three inputs and one button. Everything else lives in the editor. */
export function CreateForm() {
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>("ar");
  const [source, setSource] = useState<Source>("describe");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<Currency>("SAR");
  const [url, setUrl] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [enhance, setEnhance] = useState(false);
  const [layout, setLayout] = useState<LayoutMode>("landing_page");
  const [preset, setPreset] = useState<ThemePreset>("clean");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const d = t(locale).create;

  async function upload(files: FileList | null) {
    if (!files) return;
    setUploading(true);
    setError(null);
    const room = 3 - images.length;
    for (const file of Array.from(files).slice(0, room)) {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      if (res.ok) {
        const { url: u } = await res.json();
        setImages((prev) => [...prev, u].slice(0, 3));
      } else {
        setError(d.photosHint);
      }
    }
    setUploading(false);
  }

  async function generate() {
    if (!name.trim() && !description.trim() && !url.trim() && images.length === 0) {
      setError(d.needInput);
      return;
    }
    setBusy(true);
    setError(null);
    const priceNum = price.trim() ? Number(price.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))) : undefined;
    const res = await fetch("/api/stores", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        locale,
        layoutMode: layout,
        themePreset: preset,
        enhancePhotos: enhance,
        product: {
          name: name.trim(),
          description: description.trim(),
          price: Number.isFinite(priceNum) ? priceNum : undefined,
          currency,
          url: url.trim() || undefined,
        },
        imageUrls: images,
      }),
    }).catch(() => null);
    if (res?.ok) {
      const { storeId } = await res.json();
      router.push(`/editor/${storeId}`);
      return;
    }
    const body = await res?.json().catch(() => null);
    setError(body?.error === "need_input" ? d.needInput : d.errorGeneric);
    setBusy(false);
  }

  const tab = (s: Source, label: string) => (
    <button
      type="button"
      onClick={() => setSource(s)}
      className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium ${source === s ? "bg-white shadow" : "text-zinc-500"}`}
      aria-pressed={source === s}
    >
      {label}
    </button>
  );

  const input = "w-full rounded-xl border border-zinc-300 px-3 py-3 text-base outline-none focus:border-teal-700";

  return (
    <main dir={dirOf(locale)} lang={locale} className="mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-4 py-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold leading-tight">{d.title}</h1>
        <p className="text-zinc-600">{d.subtitle}</p>
      </header>

      {/* 1. Language */}
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-zinc-500">1 · {d.language}</h2>
        <div className="grid grid-cols-2 gap-2" role="radiogroup">
          {(["ar", "en"] as const).map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={locale === l}
              onClick={() => setLocale(l)}
              lang={l}
              className={`rounded-xl border-2 px-4 py-3 text-lg font-semibold ${locale === l ? "border-teal-700 bg-teal-50" : "border-zinc-200"}`}
            >
              {l === "ar" ? "العربية" : "English"}
            </button>
          ))}
        </div>
      </section>

      {/* 2. Source */}
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-zinc-500">2 · {d.source}</h2>
        <div className="flex gap-1 rounded-xl bg-zinc-100 p-1">
          {tab("describe", d.sourceDescribe)}
          {tab("photos", d.sourcePhotos)}
          {tab("url", d.sourceUrl)}
        </div>

        <input className={input} placeholder={d.namePh} aria-label={d.name} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />

        {source === "describe" && (
          <textarea className={`${input} min-h-28`} placeholder={d.descriptionPh} aria-label={d.description} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={8000} />
        )}

        {source === "photos" && (
          <div className="flex flex-col gap-2">
            <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-zinc-300 p-6 text-center">
              <span className="font-medium">{d.photos}</span>
              <span className="text-xs text-zinc-500">{d.photosHint}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(e) => upload(e.target.files)} disabled={uploading || images.length >= 3} />
            </label>
            {images.length > 0 && (
              <div className="flex gap-2">
                {images.map((src) => (
                  <div key={src} className="relative size-20 overflow-hidden rounded-lg">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt="" className="h-full w-full object-cover" />
                    <button type="button" onClick={() => setImages((p) => p.filter((x) => x !== src))} className="absolute end-1 top-1 rounded-full bg-black/60 px-1.5 text-xs text-white" aria-label="remove">
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={enhance} onChange={(e) => setEnhance(e.target.checked)} className="mt-1" />
              <span>
                {d.enhance}
                <span className="block text-xs text-zinc-500">{d.enhanceHint}</span>
              </span>
            </label>
            <textarea className={`${input} min-h-20`} placeholder={d.descriptionPh} aria-label={d.description} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={8000} />
          </div>
        )}

        {source === "url" && (
          <input className={input} type="url" dir="ltr" placeholder={d.urlPh} aria-label={d.url} value={url} onChange={(e) => setUrl(e.target.value)} />
        )}

        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input className={input} inputMode="decimal" placeholder={d.price} aria-label={d.price} value={price} onChange={(e) => setPrice(e.target.value)} dir="ltr" />
          <select className={input} aria-label={d.currency} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <p className="text-xs text-zinc-500">{d.sourcePlatform}: {d.platformSoon}</p>
      </section>

      {/* 3. Layout + preset */}
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold text-zinc-500">3 · {d.layout}</h2>
        <div className="grid grid-cols-2 gap-2" role="radiogroup">
          {([
            ["landing_page", d.landing, d.landingHint],
            ["product_only", d.productOnly, d.productOnlyHint],
          ] as const).map(([value, label, hint]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={layout === value}
              onClick={() => setLayout(value)}
              className={`flex flex-col items-start gap-1 rounded-xl border-2 p-3 text-start ${layout === value ? "border-teal-700 bg-teal-50" : "border-zinc-200"}`}
            >
              <span className="font-semibold">{label}</span>
              <span className="text-xs text-zinc-500">{hint}</span>
            </button>
          ))}
        </div>
        <select className={input} aria-label={d.preset} value={preset} onChange={(e) => setPreset(e.target.value as ThemePreset)}>
          <option value="clean">{d.presetCodClean}</option>
          <option value="bold">{d.presetCodBold}</option>
          <option value="warm">{d.presetCodWarm}</option>
        </select>
      </section>

      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}

      <button
        type="button"
        onClick={generate}
        disabled={busy || uploading}
        data-testid="generate"
        className="w-full rounded-2xl bg-teal-700 px-6 py-4 text-lg font-bold text-white shadow-lg disabled:opacity-60"
      >
        {busy ? d.generating : d.generate}
      </button>
    </main>
  );
}
