"use client";

import Link from "next/link";
import { useState } from "react";
import type { Locale } from "@/lib/blueprint/schema";
import { dirOf } from "@/lib/i18n/dict";
import { returnPoints } from "@/lib/seller/policies";
import { SellerProfile } from "@/lib/seller/schema";

const L = {
  en: {
    title: "Business details", back: "← Dashboard",
    intro: "Shown at the bottom of every store you publish, and on its policy page. Saudi law asks online sellers to show their name, address, contact details and commercial registration number.",
    name: "Business or seller name", cr: "Commercial registration number", vat: "VAT number (if registered)", address: "Business address", phone: "Customer service phone", email: "Customer service email",
    returns: "Return policy", returnsOn: "Publish my return policy", days: "Days to return, counted from delivery", daysHint: "Saudi law gives buyers at least 7 days for an unused product, with some exceptions.",
    pays: "Who pays for return shipping?", customer: "The buyer", seller: "I do", note: "Anything to add (one point per line)", notePh: "e.g. Opened hygiene products can't be returned",
    preview: "Shoppers will read:", public: "Everything on this page is public.", save: "Save", saving: "Saving…", saved: "Saved. Your published stores show it now.", failed: "Couldn't save. Try again.", bad: "Check this field.",
  },
  ar: {
    title: "بيانات النشاط", back: "→ لوحة التحكم",
    intro: "تظهر أسفل كل متجر تنشره وفي صفحة سياساته. يطلب النظام السعودي من البائع الإلكتروني إظهار اسمه وعنوانه وبيانات التواصل ورقم السجل التجاري.",
    name: "اسم النشاط أو البائع", cr: "رقم السجل التجاري", vat: "الرقم الضريبي (إن وجد)", address: "عنوان النشاط", phone: "هاتف خدمة العملاء", email: "بريد خدمة العملاء",
    returns: "سياسة الاسترجاع", returnsOn: "انشر سياسة الاسترجاع", days: "عدد أيام الإرجاع من تاريخ الاستلام", daysHint: "يمنح النظام السعودي المشتري 7 أيام على الأقل للمنتج غير المستخدم، مع بعض الاستثناءات.",
    pays: "من يدفع شحن الإرجاع؟", customer: "المشتري", seller: "أنا", note: "إضافات أخرى (كل نقطة في سطر)", notePh: "مثال: لا تُسترجع منتجات العناية بعد فتحها",
    preview: "سيقرأ المتسوقون:", public: "كل ما في هذه الصفحة يظهر للعامة.", save: "حفظ", saving: "جارٍ الحفظ…", saved: "تم الحفظ. تظهر الآن في متاجرك المنشورة.", failed: "تعذّر الحفظ. حاول مرة أخرى.", bad: "راجع هذا الحقل.",
  },
};

const input = "w-full rounded-lg border px-2.5 py-2 text-base outline-none focus:border-teal-700";
type TextKey = "name" | "crNumber" | "vatNumber" | "address" | "phone" | "email";

export function SellerForm({ initial }: { initial: SellerProfile }) {
  const [lang, setLang] = useState<Locale>("ar");
  const [p, setP] = useState(initial);
  const [days, setDays] = useState(String(initial.returns.days));
  const [bad, setBad] = useState<Set<string>>(new Set());
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const d = L[lang];
  const set = (patch: Partial<SellerProfile>) => {
    setP((v) => ({ ...v, ...patch }));
    setState("idle");
  };
  const setReturns = (patch: Partial<SellerProfile["returns"]>) => set({ returns: { ...p.returns, ...patch } });

  async function save() {
    const parsed = SellerProfile.safeParse({ ...p, returns: { ...p.returns, days: Number(days) } });
    if (!parsed.success) {
      setBad(new Set(parsed.error.issues.map((i) => i.path.join("."))));
      return setState("idle");
    }
    setBad(new Set());
    setState("saving");
    const res = await fetch("/api/merchant/seller", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(parsed.data) }).catch(() => null);
    if (res?.ok) setP((await res.json()).seller);
    setState(res?.ok ? "saved" : "failed");
  }

  const field = (key: TextKey, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <input {...props} value={p[key]} onChange={(e) => set({ [key]: e.target.value })} aria-invalid={bad.has(key)} className={`${input} font-normal text-start ${bad.has(key) ? "border-red-500" : "border-zinc-300"}`} data-testid={`seller-${key}`} />
      {bad.has(key) && <span className="text-xs text-red-600">{d.bad}</span>}
    </label>
  );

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

      <section className="flex flex-col gap-4">
        {field("name", d.name, { maxLength: 120 })}
        {field("crNumber", d.cr, { dir: "ltr", inputMode: "numeric", maxLength: 24 })}
        {field("vatNumber", d.vat, { dir: "ltr", inputMode: "numeric", maxLength: 24 })}
        {field("address", d.address, { maxLength: 240 })}
        {field("phone", d.phone, { dir: "ltr", type: "tel", maxLength: 21 })}
        {field("email", d.email, { dir: "ltr", type: "email", maxLength: 200 })}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">{d.returns}</h2>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={p.returns.enabled} onChange={(e) => setReturns({ enabled: e.target.checked })} data-testid="returns-toggle" />
          {d.returnsOn}
        </label>
        {p.returns.enabled && (
          <>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {d.days}
              <input type="number" min={7} max={90} value={days} onChange={(e) => { setDays(e.target.value); setState("idle"); }} aria-invalid={bad.has("returns.days")} className={`${input} max-w-28 font-normal ${bad.has("returns.days") ? "border-red-500" : "border-zinc-300"}`} data-testid="returns-days" />
              <span className="text-xs font-normal text-zinc-500">{d.daysHint}</span>
            </label>
            <fieldset className="flex flex-col gap-1 text-sm">
              <legend className="mb-1 font-medium">{d.pays}</legend>
              {(["customer", "seller"] as const).map((who) => (
                <label key={who} className="flex items-center gap-2">
                  <input type="radio" name="pays" checked={p.returns.shippingPaidBy === who} onChange={() => setReturns({ shippingPaidBy: who })} />
                  {d[who]}
                </label>
              ))}
            </fieldset>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {d.note}
              <textarea rows={3} maxLength={800} placeholder={d.notePh} value={p.returns.note} onChange={(e) => setReturns({ note: e.target.value })} className={`${input} border-zinc-300 font-normal`} />
            </label>
            <div className="rounded-xl bg-zinc-50 p-4 text-sm" data-testid="returns-preview">
              <p className="mb-2 font-medium">{d.preview}</p>
              <ul className="flex list-disc flex-col gap-1 ps-5 text-zinc-700">
                {returnPoints(lang, { ...p, returns: { ...p.returns, days: Number(days) || 7 } }, true).map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </div>
          </>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={state === "saving"} className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60" data-testid="seller-save">
          {state === "saving" ? d.saving : d.save}
        </button>
        <span className={`text-sm ${state === "failed" ? "text-red-600" : "text-zinc-600"}`} role="status" data-testid="seller-state">
          {state === "saved" ? d.saved : state === "failed" ? d.failed : d.public}
        </span>
      </div>
    </main>
  );
}
