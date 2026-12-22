"use client";

import { useState } from "react";
import type { ProductImage, StoreBlueprint } from "@/lib/blueprint/schema";
import { dirOf } from "@/lib/i18n/dict";
import { BeforeAfter } from "@/components/media/BeforeAfter";

const SCENES = ["studio_white", "soft_gray", "warm_sand", "brand"] as const;
type Scene = (typeof SCENES)[number];
const MAX_IMAGES = 8;

const L = {
  en: {
    photos: "Product photos",
    hint: "The first photo is the main one. Enhancing and scenes make new copies; your originals are kept.",
    add: "+ Add photo",
    uploading: "Uploading…",
    enhance: "Enhance",
    enhancing: "Enhancing…",
    reEnhance: "Enhance again",
    showEnhanced: "Show the enhanced photo in the store",
    original: "Original",
    enhanced: "Enhanced",
    scene: "Studio scene",
    makeScene: "Create scene",
    making: "Creating…",
    scenes: { studio_white: "White studio", soft_gray: "Soft grey", warm_sand: "Warm sand", brand: "Brand colour" } as Record<Scene, string>,
    sceneAdded: (cut: boolean) => (cut ? "Scene added to your photos (product cut out)." : "Scene added to your photos (busy background, shown as a card)."),
    makeMain: "Make main",
    remove: "Remove",
    full: "8 photos is the limit.",
    failed: "That didn't work. Try again in a moment.",
    rateLimited: "Too many photo jobs this hour. Try again later.",
    beforeAfter: "Before / after slider",
    beforeAfterHint: "Two photos of the same thing, shown with a drag slider. Turn on the Comparison section to show it.",
    mode: { vs: "Comparison table", before_after: "Before / after photos" },
    before: "Before",
    after: "After",
    upload: "Upload",
  },
  ar: {
    photos: "صور المنتج",
    hint: "الصورة الأولى هي الرئيسية. التحسين والمشاهد تصنع نسخًا جديدة، وتبقى صورك الأصلية.",
    add: "+ أضف صورة",
    uploading: "جارٍ الرفع…",
    enhance: "حسّن الصورة",
    enhancing: "جارٍ التحسين…",
    reEnhance: "حسّن مرة أخرى",
    showEnhanced: "اعرض الصورة المحسّنة في المتجر",
    original: "الأصلية",
    enhanced: "المحسّنة",
    scene: "مشهد استوديو",
    makeScene: "أنشئ المشهد",
    making: "جارٍ الإنشاء…",
    scenes: { studio_white: "استوديو أبيض", soft_gray: "رمادي ناعم", warm_sand: "رملي دافئ", brand: "لون العلامة" } as Record<Scene, string>,
    sceneAdded: (cut: boolean) => (cut ? "أُضيف المشهد إلى صورك (مع قصّ المنتج)." : "أُضيف المشهد إلى صورك (الخلفية مزدحمة، فظهرت كبطاقة)."),
    makeMain: "اجعلها الرئيسية",
    remove: "حذف",
    full: "الحد الأقصى 8 صور.",
    failed: "لم ينجح ذلك. حاول بعد قليل.",
    rateLimited: "طلبات صور كثيرة هذه الساعة. حاول لاحقًا.",
    beforeAfter: "شريط قبل / بعد",
    beforeAfterHint: "صورتان لنفس الشيء تُعرضان بشريط سحب. فعّل قسم المقارنة لإظهاره.",
    mode: { vs: "جدول مقارنة", before_after: "صور قبل / بعد" },
    before: "قبل",
    after: "بعد",
    upload: "رفع",
  },
};

async function uploadFile(file: File): Promise<string | null> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch("/api/uploads", { method: "POST", body: fd }).catch(() => null);
  if (!res?.ok) return null;
  return (await res.json()).url as string;
}

/** Photos: upload, enhance with original-vs-enhanced compare, studio scenes, before/after. */
export function PhotosPanel({
  storeId,
  bp,
  update,
  flush,
}: {
  storeId: string;
  bp: StoreBlueprint;
  update: (fn: (p: StoreBlueprint) => StoreBlueprint) => void;
  /** Save pending edits now, so the server sees the photo we're about to process. */
  flush: () => Promise<void>;
}) {
  const ui = bp.locale;
  const d = L[ui];
  const dir = dirOf(ui);
  const images = bp.product.images;
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [scene, setScene] = useState<Scene>("studio_white");

  const setImages = (fn: (imgs: ProductImage[]) => ProductImage[]) =>
    update((p) => ({ ...p, product: { ...p.product, images: fn(p.product.images) } }));

  async function media(body: object): Promise<{ url: string; cutout?: boolean } | null> {
    await flush();
    const res = await fetch(`/api/stores/${storeId}/media`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (res?.ok) return res.json();
    setNote(res?.status === 429 ? d.rateLimited : d.failed);
    return null;
  }

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setBusy("upload");
    setNote(null);
    for (const file of Array.from(files).slice(0, MAX_IMAGES - images.length)) {
      const url = await uploadFile(file);
      if (url) setImages((imgs) => (imgs.length < MAX_IMAGES ? [...imgs, { url, alt: "", useEnhanced: false }] : imgs));
      else setNote(d.failed);
    }
    setBusy(null);
  }

  async function enhance(img: ProductImage) {
    setBusy(`enhance:${img.url}`);
    setNote(null);
    const out = await media({ action: "enhance", url: img.url });
    if (out) setImages((imgs) => imgs.map((x) => (x.url === img.url ? { ...x, enhancedUrl: out.url, useEnhanced: true } : x)));
    setBusy(null);
  }

  async function makeScene(img: ProductImage) {
    if (images.length >= MAX_IMAGES) return setNote(d.full);
    setBusy(`scene:${img.url}`);
    setNote(null);
    const source = img.useEnhanced && img.enhancedUrl ? img.enhancedUrl : img.url;
    const out = await media({ action: "scene", url: source, scene });
    if (out) {
      setImages((imgs) => (imgs.length < MAX_IMAGES ? [...imgs, { url: out.url, alt: img.alt, useEnhanced: false }] : imgs));
      setNote(d.sceneAdded(!!out.cutout));
    }
    setBusy(null);
  }

  const cmp = bp.comparison;
  const setCmp = (patch: Partial<StoreBlueprint["comparison"]>) => update((p) => ({ ...p, comparison: { ...p.comparison, ...patch } }));
  async function uploadSide(side: "beforeImage" | "afterImage", files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setBusy(side);
    const url = await uploadFile(file);
    if (url) setCmp({ [side]: url });
    else setNote(d.failed);
    setBusy(null);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2" data-testid="photos-panel">
        <span className="text-xs font-semibold text-zinc-500">{d.photos}</span>
        <p className="text-xs text-zinc-500">{d.hint}</p>

        <label className="flex items-center gap-2 text-sm">
          {d.scene}
          <select className="rounded-lg border border-zinc-300 px-2 py-1 text-sm" value={scene} onChange={(e) => setScene(e.target.value as Scene)} data-testid="scene-select">
            {SCENES.map((s) => <option key={s} value={s}>{d.scenes[s]}</option>)}
          </select>
        </label>

        {images.map((img, i) => (
          <div key={img.url} className="flex flex-col gap-2 rounded-lg bg-zinc-50 p-2" data-testid="photo-item">
            {img.enhancedUrl ? (
              <BeforeAfter before={img.url} after={img.enhancedUrl} beforeLabel={d.original} afterLabel={d.enhanced} dir={dir} className="aspect-square rounded-lg" testId="enhance-compare" />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- our own /media files
              <img src={img.url} alt="" className="aspect-square w-full rounded-lg object-cover" />
            )}
            {img.enhancedUrl && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={img.useEnhanced}
                  data-testid="use-enhanced"
                  onChange={(e) => setImages((imgs) => imgs.map((x) => (x.url === img.url ? { ...x, useEnhanced: e.target.checked } : x)))}
                />
                {d.showEnhanced}
              </label>
            )}
            <div className="flex flex-wrap gap-2 text-sm">
              <button type="button" disabled={!!busy} onClick={() => enhance(img)} className="rounded-lg border border-teal-700 px-2.5 py-1 font-semibold text-teal-700 disabled:opacity-50" data-testid="enhance">
                {busy === `enhance:${img.url}` ? d.enhancing : img.enhancedUrl ? d.reEnhance : d.enhance}
              </button>
              <button type="button" disabled={!!busy} onClick={() => makeScene(img)} className="rounded-lg border border-zinc-300 px-2.5 py-1 disabled:opacity-50" data-testid="make-scene">
                {busy === `scene:${img.url}` ? d.making : d.makeScene}
              </button>
              {i > 0 && (
                <button type="button" onClick={() => setImages((imgs) => [img, ...imgs.filter((x) => x.url !== img.url)])} className="px-1 text-zinc-600">
                  {d.makeMain}
                </button>
              )}
              <button type="button" onClick={() => setImages((imgs) => imgs.filter((x) => x.url !== img.url))} className="ms-auto px-1 text-red-600">
                {d.remove}
              </button>
            </div>
          </div>
        ))}

        {images.length < MAX_IMAGES && (
          <label className="cursor-pointer self-start text-sm font-semibold text-teal-700">
            {busy === "upload" ? d.uploading : d.add}
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={!!busy} onChange={(e) => add(e.target.files)} data-testid="add-photo" />
          </label>
        )}
        {note && <p className="text-xs text-zinc-600" role="status" data-testid="photos-note">{note}</p>}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-semibold text-zinc-500">{d.beforeAfter}</span>
        <p className="text-xs text-zinc-500">{d.beforeAfterHint}</p>
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1">
          {(["vs", "before_after"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={cmp.mode === m} onClick={() => setCmp({ mode: m })} className={`flex-1 rounded-md px-2 py-1.5 text-sm ${cmp.mode === m ? "bg-white font-semibold shadow" : "text-zinc-500"}`} data-testid={`cmp-mode-${m}`}>
              {d.mode[m]}
            </button>
          ))}
        </div>
        {cmp.mode === "before_after" && (
          <div className="grid grid-cols-2 gap-2">
            {(["beforeImage", "afterImage"] as const).map((side) => (
              <label key={side} className="flex cursor-pointer flex-col gap-1 text-sm">
                <span className="font-semibold">{side === "beforeImage" ? d.before : d.after}</span>
                {cmp[side] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={cmp[side]} alt="" className="aspect-square w-full rounded-lg object-cover" />
                ) : (
                  <span className="flex aspect-square items-center justify-center rounded-lg border border-dashed border-zinc-300 text-zinc-400">{busy === side ? "…" : d.upload}</span>
                )}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={!!busy} onChange={(e) => uploadSide(side, e.target.files)} data-testid={`upload-${side}`} />
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
