"use client";

import { useState } from "react";
import Link from "next/link";
import type { Locale } from "@/lib/blueprint/schema";
import type { BrandKit } from "@/lib/brand/schema";
import { dirOf } from "@/lib/i18n/dict";

const L = {
  en: {
    title: "Brand kit",
    intro: "Set your look and standard text once. Apply it to any store from the editor; new stores can start from it.",
    back: "← Dashboard",
    logo: "Logo",
    logoHint: "PNG with a transparent background looks best. Shown at the top of your stores.",
    upload: "Upload logo",
    removeLogo: "Remove logo",
    colors: "Colours",
    primary: "Main",
    accent: "Accent",
    corners: "Corners",
    radius: { none: "Square", md: "Soft", xl: "Round" },
    blocks: "Saved text blocks",
    blocksHint: "Your own words. Empty blocks leave a store's text as it is.",
    announcement: "Announcement bar",
    delivery: "Delivery promise",
    guarantee: "Guarantee / returns line",
    whatsapp: "WhatsApp number (with country code)",
    faqs: "Standard FAQs (added after each store's own)",
    q: "Question",
    a: "Answer",
    addFaq: "+ Add FAQ",
    remove: "Remove",
    newStores: "Start new stores from this kit",
    save: "Save brand kit",
    saving: "Saving…",
    saved: "Saved.",
    failed: "Couldn't save. Check the fields and try again.",
  },
  ar: {
    title: "هوية العلامة",
    intro: "حدّد مظهرك ونصوصك الثابتة مرة واحدة. طبّقها على أي متجر من المحرر، وتبدأ المتاجر الجديدة منها.",
    back: "→ لوحة التحكم",
    logo: "الشعار",
    logoHint: "يفضّل PNG بخلفية شفافة. يظهر أعلى متاجرك.",
    upload: "ارفع الشعار",
    removeLogo: "احذف الشعار",
    colors: "الألوان",
    primary: "الأساسي",
    accent: "الثانوي",
    corners: "الزوايا",
    radius: { none: "حادة", md: "ناعمة", xl: "دائرية" },
    blocks: "نصوص محفوظة",
    blocksHint: "بكلماتك أنت. الحقول الفارغة لا تغيّر نصوص المتجر.",
    announcement: "شريط الإعلان",
    delivery: "وعد التوصيل",
    guarantee: "سطر الضمان / الاستبدال",
    whatsapp: "رقم واتساب (مع رمز الدولة)",
    faqs: "أسئلة شائعة ثابتة (تُضاف بعد أسئلة كل متجر)",
    q: "السؤال",
    a: "الجواب",
    addFaq: "+ أضف سؤالًا",
    remove: "حذف",
    newStores: "ابدأ المتاجر الجديدة من هذه الهوية",
    save: "احفظ هوية العلامة",
    saving: "جارٍ الحفظ…",
    saved: "تم الحفظ.",
    failed: "تعذّر الحفظ. راجع الحقول وحاول مرة أخرى.",
  },
};

const input = "w-full rounded-lg border border-zinc-300 px-2.5 py-2 text-sm outline-none focus:border-teal-700";

export function BrandKitForm({ initial }: { initial: BrandKit }) {
  const [lang, setLang] = useState<Locale>("ar");
  const [kit, setKit] = useState(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [uploading, setUploading] = useState(false);
  const d = L[lang];
  const set = (patch: Partial<BrandKit>) => {
    setKit((k) => ({ ...k, ...patch }));
    setState("idle");
  };
  const setBlocks = (patch: Partial<BrandKit["blocks"]>) => set({ blocks: { ...kit.blocks, ...patch } });

  async function uploadLogo(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setUploading(true);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/uploads", { method: "POST", body: fd }).catch(() => null);
    if (res?.ok) set({ logoUrl: (await res.json()).url });
    setUploading(false);
  }

  async function save() {
    setState("saving");
    const res = await fetch("/api/brand-kit", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(kit) }).catch(() => null);
    setState(res?.ok ? "saved" : "failed");
  }

  return (
    <main dir={dirOf(lang)} lang={lang} className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-4 py-8">
      <header className="flex items-center justify-between gap-3">
        <div>
          <Link href="/dashboard" className="text-sm text-zinc-500 hover:text-zinc-900">{d.back}</Link>
          <h1 className="text-2xl font-bold">{d.title}</h1>
        </div>
        <button type="button" onClick={() => setLang(lang === "ar" ? "en" : "ar")} className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm">
          {lang === "ar" ? "English" : "العربية"}
        </button>
      </header>
      <p className="text-sm text-zinc-600">{d.intro}</p>

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{d.logo}</h2>
        <p className="text-xs text-zinc-500">{d.logoHint}</p>
        <div className="flex items-center gap-3">
          {kit.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- our own /media files
            <img src={kit.logoUrl} alt="" className="h-12 w-auto max-w-40 rounded border border-zinc-200 object-contain p-1" data-testid="kit-logo" />
          )}
          <label className="cursor-pointer rounded-lg border border-zinc-300 px-3 py-1.5 text-sm">
            {uploading ? "…" : d.upload}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => uploadLogo(e.target.files)} data-testid="kit-logo-input" />
          </label>
          {kit.logoUrl && <button type="button" onClick={() => set({ logoUrl: undefined })} className="text-sm text-red-600">{d.removeLogo}</button>}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{d.colors}</h2>
        <div className="flex gap-6 text-sm">
          <label className="flex items-center gap-2">{d.primary}<input type="color" value={kit.primary} onChange={(e) => set({ primary: e.target.value })} data-testid="kit-primary" /></label>
          <label className="flex items-center gap-2">{d.accent}<input type="color" value={kit.accent} onChange={(e) => set({ accent: e.target.value })} /></label>
        </div>
        <h2 className="mt-2 font-semibold">{d.corners}</h2>
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1">
          {(["none", "md", "xl"] as const).map((r) => (
            <button key={r} type="button" aria-pressed={kit.radius === r} onClick={() => set({ radius: r })} className={`flex-1 rounded-md px-2 py-1.5 text-sm ${kit.radius === r ? "bg-white font-semibold shadow" : "text-zinc-500"}`}>
              {d.radius[r]}
            </button>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">{d.blocks}</h2>
        <p className="text-xs text-zinc-500">{d.blocksHint}</p>
        <label className="flex flex-col gap-1 text-sm">{d.announcement}<input className={input} maxLength={140} value={kit.blocks.announcement} onChange={(e) => setBlocks({ announcement: e.target.value })} data-testid="kit-announcement" /></label>
        <label className="flex flex-col gap-1 text-sm">{d.delivery}<input className={input} maxLength={200} value={kit.blocks.deliveryLine} onChange={(e) => setBlocks({ deliveryLine: e.target.value })} data-testid="kit-delivery" /></label>
        <label className="flex flex-col gap-1 text-sm">{d.guarantee}<input className={input} maxLength={200} value={kit.blocks.guaranteeLine} onChange={(e) => setBlocks({ guaranteeLine: e.target.value })} /></label>
        <label className="flex flex-col gap-1 text-sm">{d.whatsapp}<input className={input} dir="ltr" maxLength={20} value={kit.blocks.whatsappNumber} onChange={(e) => setBlocks({ whatsappNumber: e.target.value })} /></label>
        <div className="flex flex-col gap-2 text-sm">
          {d.faqs}
          {kit.blocks.faqs.map((f, i) => (
            <div key={i} className="flex flex-col gap-1.5 rounded-lg bg-zinc-50 p-2">
              <input className={input} placeholder={d.q} maxLength={200} value={f.q} onChange={(e) => setBlocks({ faqs: kit.blocks.faqs.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)) })} />
              <textarea className={`${input} min-h-16`} placeholder={d.a} maxLength={800} value={f.a} onChange={(e) => setBlocks({ faqs: kit.blocks.faqs.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) })} />
              <button type="button" onClick={() => setBlocks({ faqs: kit.blocks.faqs.filter((_, j) => j !== i) })} className="self-end text-xs text-red-600">{d.remove}</button>
            </div>
          ))}
          {kit.blocks.faqs.length < 12 && (
            <button type="button" onClick={() => setBlocks({ faqs: [...kit.blocks.faqs, { q: "", a: "" }] })} className="self-start font-semibold text-teal-700">{d.addFaq}</button>
          )}
        </div>
      </section>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={kit.applyToNewStores} onChange={(e) => set({ applyToNewStores: e.target.checked })} />
        {d.newStores}
      </label>

      <div className="flex items-center gap-3">
        <button type="button" onClick={save} disabled={state === "saving"} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-60" data-testid="kit-save">
          {state === "saving" ? d.saving : d.save}
        </button>
        {state === "saved" && <span className="text-sm text-emerald-700" data-testid="kit-saved">{d.saved}</span>}
        {state === "failed" && <span className="text-sm text-red-600">{d.failed}</span>}
      </div>
    </main>
  );
}
