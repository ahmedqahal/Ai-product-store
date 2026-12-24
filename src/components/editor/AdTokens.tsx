"use client";

import { useState } from "react";
import type { Locale } from "@/lib/blueprint/schema";

export type AdStatus = { platform: "meta" | "tiktok" | "snap"; on: boolean; lastOkAt: string | null; lastError: string | null };

const L = {
  en: {
    title: "Send orders from the server too", names: { meta: "Meta", tiktok: "TikTok", snap: "Snap" },
    hint: "Ad blockers hide some orders from the pixel. With an access token, each order is also sent from the server and counted once. It includes the order value and the shopper's phone number, hashed.",
    needPixel: "Add the pixel ID above first.", ph: "Access token", save: "Save", remove: "Remove", wait: "On. Waiting for the first order.", ok: (t: string) => `On. Last order sent ${t}.`, err: "Last try failed", failed: "Not saved. Try again.",
  },
  ar: {
    title: "أرسل الطلبات من الخادم أيضًا", names: { meta: "ميتا", tiktok: "تيك توك", snap: "سناب" },
    hint: "تحجب أدوات منع الإعلانات بعض الطلبات عن البكسل. مع رمز الوصول يُرسل كل طلب من الخادم أيضًا ويُحسب مرة واحدة. يتضمن قيمة الطلب ورقم جوال المتسوق بصيغة مشفّرة (Hash).",
    needPixel: "أضف معرّف البكسل أعلاه أولًا.", ph: "رمز الوصول (Access token)", save: "حفظ", remove: "حذف", wait: "مفعّل. بانتظار أول طلب.", ok: (t: string) => `مفعّل. آخر طلب أُرسل ${t}.`, err: "فشلت آخر محاولة", failed: "لم يُحفظ. حاول مرة أخرى.",
  },
};

/** One access token per ad platform. Write-only: the server never sends a saved token back. */
export function AdTokens({ locale, status, pixels, busy, act }: { locale: Locale; status: AdStatus[]; pixels: Partial<Record<AdStatus["platform"], string>>; busy: boolean; act: (body: object) => Promise<Response | null> }) {
  const d = L[locale];
  const [text, setText] = useState<Partial<Record<AdStatus["platform"], string>>>({});
  const [failed, setFailed] = useState<string | null>(null);
  async function run(platform: AdStatus["platform"], token: string | null) {
    const res = await act({ action: "ad_token", platform, token });
    setFailed(res?.ok ? null : platform);
    if (res?.ok) setText((t) => ({ ...t, [platform]: "" }));
  }
  return (
    <details className="rounded-lg border border-zinc-200 p-3 text-sm" data-testid="ad-tokens">
      <summary className="cursor-pointer font-medium">{d.title}</summary>
      <p className="mt-2 text-xs text-zinc-500">{d.hint}</p>
      <ul className="mt-3 flex flex-col gap-4">
        {status.map((s) => (
          <li key={s.platform} className="flex flex-col gap-1">
            <span className="font-medium">{d.names[s.platform]}</span>
            {!pixels[s.platform] ? (
              <span className="text-xs text-zinc-500">{d.needPixel}</span>
            ) : s.on ? (
              <div className="flex items-start justify-between gap-2 text-xs">
                <span className={s.lastError ? "text-red-600" : "text-emerald-700"} data-testid={`ad-status-${s.platform}`}>
                  {s.lastError ? <>{d.err}: <bdi dir="ltr">{s.lastError}</bdi></> : s.lastOkAt ? d.ok(new Date(s.lastOkAt).toLocaleString(locale === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { dateStyle: "medium", timeStyle: "short" })) : d.wait}
                </span>
                <button type="button" disabled={busy} onClick={() => run(s.platform, null)} className="text-red-600">{d.remove}</button>
              </div>
            ) : (
              <div className="flex gap-2">
                <input type="password" autoComplete="off" dir="ltr" aria-label={`${d.names[s.platform]}: ${d.ph}`} placeholder={d.ph} value={text[s.platform] ?? ""} onChange={(e) => setText((t) => ({ ...t, [s.platform]: e.target.value }))} className="min-w-0 flex-1 rounded-lg border border-zinc-300 px-2.5 py-2 text-sm outline-none focus:border-teal-700" data-testid={`ad-token-${s.platform}`} />
                <button type="button" disabled={busy || (text[s.platform] ?? "").trim().length < 10} onClick={() => run(s.platform, text[s.platform]!.trim())} className="rounded-lg bg-zinc-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" data-testid={`ad-save-${s.platform}`}>{d.save}</button>
              </div>
            )}
            {failed === s.platform && <span className="text-xs text-red-600">{d.failed}</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}
