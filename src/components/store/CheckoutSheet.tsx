"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { StoreBlueprint } from "@/lib/blueprint/schema";
import { t } from "@/lib/i18n/dict";
import { computeTotals, formatMoney } from "@/lib/money";
import { normalizePhone } from "@/lib/orders/phone";
import { Icon } from "./icons";
import type { StoreMode } from "./StoreView";

type Props = {
  bp: StoreBlueprint;
  slug: string;
  mode: StoreMode;
  tierId: string | null;
  qty: number;
  onClose: () => void;
};

/** COD checkout drawer. One idempotency key per opened sheet, reused on retries. */
export function CheckoutSheet({ bp, slug, mode, tierId, qty, onClose }: Props) {
  const d = t(bp.locale).store;
  const router = useRouter();
  const idemKey = useRef(`ck_${crypto.randomUUID()}`);
  const [form, setForm] = useState({ name: "", phone: "", city: "", address: "" });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form | "form", string>>>({});
  const [busy, setBusy] = useState(false);
  const preview = mode === "preview";
  // COD Shield: optional phone verification step.
  const otpOn = bp.checkout.codOtp.enabled;
  const [otp, setOtp] = useState<{ challengeId: string; phone: string; demoCode?: string } | null>(null);
  const [code, setCode] = useState("");
  const totals = useMemo(() => computeTotals(bp, { tierId, qty, city: form.city }), [bp, tierId, qty, form.city]);
  const fmt = (m: number) => formatMoney(m, totals.currency, bp.locale);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function validate() {
    const e: typeof errors = {};
    if (form.name.trim().length < 2) e.name = d.required;
    if (!normalizePhone(form.phone).ok) e.phone = d.invalidPhone;
    if (form.city.trim().length < 2) e.city = d.required;
    if (form.address.trim().length < 3) e.address = d.required;
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function sendCode() {
    setBusy(true);
    setErrors({});
    const res = await fetch("/api/cod/otp/send", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug, phone: form.phone }),
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setBusy(false);
    if (res?.ok) {
      setOtp({ challengeId: data.challengeId, phone: form.phone, demoCode: data.demoCode });
      setCode("");
      return;
    }
    if (data?.error === "invalid_phone") setErrors({ phone: d.invalidPhone });
    else if (res?.status === 429) setErrors({ form: d.tooMany });
    else setErrors({ form: d.otpSendFailed });
  }

  async function verifyCode(): Promise<boolean> {
    const res = await fetch("/api/cod/otp/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeId: otp!.challengeId, code }),
    }).catch(() => null);
    if (res?.ok) return true;
    const data = await res?.json().catch(() => ({}));
    const msg = data?.error === "expired" ? d.otpExpired : data?.error === "too_many_attempts" ? d.otpTooMany : d.otpWrong;
    setErrors({ form: msg });
    return false;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (busy || preview || !validate()) return;
    if (otpOn && (!otp || otp.phone !== form.phone)) {
      await sendCode();
      return;
    }
    setBusy(true);
    try {
      if (otpOn && !(await verifyCode())) {
        setBusy(false);
        return;
      }
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": idemKey.current },
        body: JSON.stringify({ slug, tierId, qty, customer: form, otpChallengeId: otp?.challengeId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.redirectTo) {
        router.push(data.redirectTo);
        return;
      }
      if (data.error === "invalid_phone") setErrors({ phone: d.invalidPhone });
      else if (data.error === "otp_required") {
        setOtp(null);
        setErrors({ form: d.otpExpired });
      }
      else if (res.status === 429) setErrors({ form: d.tooMany });
      else setErrors({ form: t(bp.locale).create.errorGeneric });
    } catch {
      setErrors({ form: t(bp.locale).create.errorGeneric });
    }
    setBusy(false);
  }

  const field = (key: keyof typeof form, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium">{label}</span>
      <input
        {...extra}
        name={key}
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        aria-invalid={Boolean(errors[key])}
        className={`rounded-xl border px-3 py-3 text-base outline-none focus:border-brand ${errors[key] ? "border-red-500" : "border-zinc-300"}`}
      />
      {errors[key] && <span className="text-xs text-red-600">{errors[key]}</span>}
    </label>
  );

  return (
    <div className={`${preview ? "absolute" : "fixed"} inset-0 z-50 flex items-end justify-center bg-black/40 @3xl:items-center`} role="dialog" aria-modal="true" aria-label={d.checkoutTitle}>
      <div className="max-h-[92%] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl @3xl:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">{d.checkoutTitle}</h2>
          <button type="button" onClick={onClose} aria-label={d.close} className="rounded-full p-1 hover:bg-zinc-100">
            <Icon name="x" />
          </button>
        </div>

        <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
          {field("name", d.fullName, { autoComplete: "name", required: true })}
          {field("phone", d.phone, { autoComplete: "tel", inputMode: "tel", dir: "ltr", placeholder: d.phonePh, required: true, className: "text-start" })}
          {field("city", d.city, { autoComplete: "address-level2", required: true })}
          {field("address", d.address, { autoComplete: "street-address", required: true })}

          <div className="mt-2 flex items-center gap-2 rounded-xl bg-zinc-50 p-3 text-sm font-medium">
            <Icon name="cash" className="text-brand" />
            {d.payCod}
          </div>

          <dl className="flex flex-col gap-1 text-sm">
            <div className="flex justify-between"><dt>{d.subtotal}</dt><dd>{fmt(totals.subtotal)}</dd></div>
            {totals.discount > 0 && (
              <div className="flex justify-between text-green-700"><dt>{d.discount}</dt><dd>-{fmt(totals.discount)}</dd></div>
            )}
            <div className="flex justify-between"><dt>{d.shipping}</dt><dd>{totals.shipping === 0 ? d.free : fmt(totals.shipping)}</dd></div>
            <div className="mt-1 flex justify-between border-t border-zinc-200 pt-2 text-base font-bold"><dt>{d.total}</dt><dd data-testid="total">{fmt(totals.total)}</dd></div>
          </dl>

          {otp && otp.phone === form.phone && (
            <div className="flex flex-col gap-2 rounded-xl border border-brand/40 bg-brand/5 p-3" data-testid="otp-step">
              <p className="text-sm font-semibold">{d.otpTitle}</p>
              <p className="text-xs text-zinc-600">{d.otpSent(form.phone)}</p>
              {otp.demoCode && (
                <p className="rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900" data-testid="otp-demo">{d.otpDemo(otp.demoCode)}</p>
              )}
              <input
                aria-label={d.otpCode}
                inputMode="numeric"
                autoComplete="one-time-code"
                dir="ltr"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="rounded-xl border border-zinc-300 px-3 py-3 text-center text-xl tracking-[0.5em] outline-none focus:border-brand"
              />
              <div className="flex justify-between text-xs">
                <button type="button" className="text-brand underline" onClick={sendCode} disabled={busy}>{d.otpResend}</button>
                <button type="button" className="text-zinc-500 underline" onClick={() => setOtp(null)}>{d.otpChange}</button>
              </div>
            </div>
          )}

          {errors.form && <p className="text-sm text-red-600" role="alert">{errors.form}</p>}

          <button type="submit" disabled={busy || preview || (Boolean(otp) && otp?.phone === form.phone && code.length < 6)} className="mt-1 w-full rounded-xl bg-brand px-6 py-4 text-lg font-bold text-white disabled:opacity-60">
            {busy ? d.placing : otpOn && !(otp && otp.phone === form.phone) ? d.sendCode : otpOn ? d.otpVerify : d.placeOrder}
          </button>
          {preview && <p className="text-center text-xs text-zinc-500">Preview: orders are disabled here.</p>}
        </form>
      </div>
    </div>
  );
}
