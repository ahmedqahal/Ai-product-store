"use client";

import { useState } from "react";
import Link from "next/link";
import type { StoreBlueprint } from "@/lib/blueprint/schema";
import { applyBrandKit, BrandKit, kitFromStore } from "@/lib/brand/schema";

const L = {
  en: {
    title: "Brand kit",
    hint: "Your logo, colours and saved text blocks, shared by all your stores.",
    apply: "Apply my brand kit",
    save: "Save this store's look as my brand kit",
    edit: "Edit brand kit →",
    none: "No brand kit yet. Save this store's look, or set one up.",
    applied: "Brand kit applied.",
    saved: "Saved as your brand kit.",
    failed: "That didn't work. Try again.",
  },
  ar: {
    title: "هوية العلامة",
    hint: "شعارك وألوانك ونصوصك المحفوظة، مشتركة بين كل متاجرك.",
    apply: "طبّق هوية علامتي",
    save: "احفظ مظهر هذا المتجر كهوية علامتي",
    edit: "عدّل هوية العلامة ←",
    none: "لا توجد هوية علامة بعد. احفظ مظهر هذا المتجر أو أنشئ واحدة.",
    applied: "طُبّقت هوية العلامة.",
    saved: "حُفظت كهوية علامتك.",
    failed: "لم ينجح ذلك. حاول مرة أخرى.",
  },
};

export function BrandKitBar({ bp, update }: { bp: StoreBlueprint; update: (fn: (p: StoreBlueprint) => StoreBlueprint) => void }) {
  const d = L[bp.locale];
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function apply() {
    setBusy(true);
    const res = await fetch("/api/brand-kit").catch(() => null);
    const body = res?.ok ? await res.json() : null;
    const kit = body?.kit ? BrandKit.safeParse(body.kit) : null;
    if (kit?.success) {
      update((p) => applyBrandKit(p, kit.data));
      setNote(d.applied);
    } else setNote(res?.ok ? d.none : d.failed);
    setBusy(false);
  }

  async function save() {
    setBusy(true);
    const current = await fetch("/api/brand-kit").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    // Keep the merchant's "use for new stores" choice; take everything else from this store.
    const kit = { ...kitFromStore(bp), applyToNewStores: current?.kit?.applyToNewStores ?? true };
    const res = await fetch("/api/brand-kit", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(kit) }).catch(() => null);
    setNote(res?.ok ? d.saved : d.failed);
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-zinc-200 p-3" data-testid="brand-kit-bar">
      <span className="text-xs font-semibold text-zinc-500">{d.title}</span>
      <p className="text-xs text-zinc-500">{d.hint}</p>
      <div className="flex flex-wrap gap-2 text-sm">
        <button type="button" disabled={busy} onClick={apply} className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50" data-testid="apply-brand-kit">{d.apply}</button>
        <button type="button" disabled={busy} onClick={save} className="rounded-lg border border-zinc-300 px-3 py-1.5 disabled:opacity-50" data-testid="save-brand-kit">{d.save}</button>
      </div>
      <Link href="/brand" className="text-sm font-semibold text-teal-700 hover:underline">{d.edit}</Link>
      {note && <p className="text-xs text-zinc-600" role="status" data-testid="brand-kit-note">{note}</p>}
    </div>
  );
}
