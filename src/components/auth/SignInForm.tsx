"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { Locale } from "@/lib/blueprint/schema";
import { authClient, safeNext } from "@/lib/auth/client";
import { dirOf } from "@/lib/i18n/dict";
import { normalizePhone } from "@/lib/orders/phone";

const L = {
  en: {
    title: "Sign in to your stores",
    sub: "New here? The same steps create your account.",
    phoneTab: "Phone",
    emailTab: "Email",
    phone: "Mobile number",
    phoneHint: "05XXXXXXXX",
    sendCode: "Send code",
    code: "6-digit code",
    verify: "Sign in",
    resend: "Change number",
    demo: "Demo mode, no SMS sent. Your code:",
    name: "Your name",
    email: "Email",
    password: "Password (8+ characters)",
    signIn: "Sign in",
    signUp: "Create account",
    toSignUp: "No account yet? Create one",
    toSignIn: "Have an account? Sign in",
    errPhone: "Enter a valid mobile number.",
    errCode: "Wrong or expired code.",
    errSend: "Couldn't send the code. Try again in a few minutes.",
    errEmail: "Email or password is wrong.",
    errGeneric: "Something went wrong. Try again.",
    lang: "العربية",
  },
  ar: {
    title: "سجّل الدخول إلى متاجرك",
    sub: "جديد؟ نفس الخطوات تنشئ حسابك.",
    phoneTab: "الجوال",
    emailTab: "البريد",
    phone: "رقم الجوال",
    phoneHint: "05XXXXXXXX",
    sendCode: "أرسل الرمز",
    code: "الرمز المكوّن من 6 أرقام",
    verify: "دخول",
    resend: "تغيير الرقم",
    demo: "وضع تجريبي، لم تُرسل رسالة. رمزك:",
    name: "اسمك",
    email: "البريد الإلكتروني",
    password: "كلمة المرور (8 أحرف أو أكثر)",
    signIn: "دخول",
    signUp: "إنشاء حساب",
    toSignUp: "ليس لديك حساب؟ أنشئ حساباً",
    toSignIn: "لديك حساب؟ سجّل الدخول",
    errPhone: "أدخل رقم جوال صحيحاً.",
    errCode: "الرمز غير صحيح أو منتهي.",
    errSend: "تعذّر إرسال الرمز. حاول بعد دقائق.",
    errEmail: "البريد أو كلمة المرور غير صحيحة.",
    errGeneric: "حدث خطأ. حاول مرة أخرى.",
    lang: "English",
  },
};

const input = "w-full rounded-lg border border-zinc-300 px-3 py-2.5 text-base outline-none focus:border-teal-600";
const primary = "w-full rounded-lg bg-teal-700 px-4 py-2.5 font-semibold text-white disabled:opacity-60";

export function SignInForm({ phoneEnabled = true }: { phoneEnabled?: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [lang, setLang] = useState<Locale>("ar");
  const d = L[lang];
  const [tab, setTab] = useState<"phone" | "email">(phoneEnabled ? "phone" : "email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // phone
  const [phoneRaw, setPhoneRaw] = useState("");
  const [e164, setE164] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [demoCode, setDemoCode] = useState<string | null>(null);

  // email
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const done = () => {
    router.replace(next);
    router.refresh();
  };

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const p = normalizePhone(phoneRaw);
    if (!p.ok) return setError(d.errPhone);
    setBusy(true);
    const { error: err } = await authClient.phoneNumber.sendOtp({ phoneNumber: p.e164 });
    if (err) {
      setBusy(false);
      return setError(d.errSend);
    }
    setE164(p.e164);
    const demo = await fetch(`/api/auth-demo/code?phone=${encodeURIComponent(p.e164)}`).catch(() => null);
    setDemoCode(demo?.ok ? ((await demo.json()) as { code: string }).code : null);
    setBusy(false);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!e164) return;
    setError(null);
    setBusy(true);
    const digits = code.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/\D/g, "");
    const { error: err } = await authClient.phoneNumber.verify({ phoneNumber: e164, code: digits });
    setBusy(false);
    if (err) return setError(d.errCode);
    done();
  }

  async function emailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { error: err } =
      mode === "signIn"
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: name || email.split("@")[0] });
    setBusy(false);
    if (err) return setError(mode === "signIn" ? d.errEmail : (err.message ?? d.errGeneric));
    done();
  }

  return (
    <main dir={dirOf(lang)} lang={lang} className="flex min-h-dvh items-center justify-center bg-zinc-50 px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">{d.title}</h1>
            <p className="mt-1 text-sm text-zinc-600">{d.sub}</p>
          </div>
          <button type="button" onClick={() => setLang(lang === "ar" ? "en" : "ar")} className="shrink-0 rounded-lg border border-zinc-300 px-2.5 py-1 text-sm">
            {d.lang}
          </button>
        </div>

        {phoneEnabled && (
        <div role="tablist" className="mb-5 grid grid-cols-2 rounded-lg bg-zinc-100 p-1 text-sm">
          {(["phone", "email"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => {
                setTab(t);
                setError(null);
              }}
              className={`rounded-md py-1.5 font-medium ${tab === t ? "bg-white shadow-sm" : "text-zinc-600"}`}
            >
              {t === "phone" ? d.phoneTab : d.emailTab}
            </button>
          ))}
        </div>
        )}

        {tab === "phone" && !e164 && (
          <form onSubmit={sendCode} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {d.phone}
              <input className={input} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" value={phoneRaw} onChange={(e) => setPhoneRaw(e.target.value)} placeholder={d.phoneHint} required />
            </label>
            <button className={primary} disabled={busy}>{d.sendCode}</button>
          </form>
        )}

        {tab === "phone" && e164 && (
          <form onSubmit={verify} className="flex flex-col gap-3">
            <p className="text-sm text-zinc-600" dir="ltr">{e164}</p>
            {demoCode && (
              <p data-testid="signin-demo-code" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {d.demo} <strong dir="ltr">{demoCode}</strong>
              </p>
            )}
            <label className="flex flex-col gap-1 text-sm font-medium">
              {d.code}
              <input className={input} inputMode="numeric" autoComplete="one-time-code" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} aria-label={d.code} required />
            </label>
            <button className={primary} disabled={busy}>{d.verify}</button>
            <button type="button" className="text-sm text-teal-700" onClick={() => { setE164(null); setCode(""); setDemoCode(null); }}>
              {d.resend}
            </button>
          </form>
        )}

        {tab === "email" && (
          <form onSubmit={emailSubmit} className="flex flex-col gap-3">
            {mode === "signUp" && (
              <label className="flex flex-col gap-1 text-sm font-medium">
                {d.name}
                <input className={input} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required />
              </label>
            )}
            <label className="flex flex-col gap-1 text-sm font-medium">
              {d.email}
              <input className={input} type="email" autoComplete="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {d.password}
              <input className={input} type="password" minLength={8} autoComplete={mode === "signIn" ? "current-password" : "new-password"} dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
            <button className={primary} disabled={busy}>{mode === "signIn" ? d.signIn : d.signUp}</button>
            <button type="button" className="text-sm text-teal-700" onClick={() => { setMode(mode === "signIn" ? "signUp" : "signIn"); setError(null); }}>
              {mode === "signIn" ? d.toSignUp : d.toSignIn}
            </button>
          </form>
        )}

        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      </div>
    </main>
  );
}
