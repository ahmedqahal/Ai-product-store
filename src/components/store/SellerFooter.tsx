import type { StoreBlueprint } from "@/lib/blueprint/schema";
import { policyHref, SELLER_TEXT, type PolicySection } from "@/lib/seller/policies";
import type { SellerProfile } from "@/lib/seller/schema";
import type { StoreMode } from "./StoreView";

/** A policy link. Opens in a new tab so a half-filled order isn't lost; plain text in the editor preview. */
function PolicyLink({ slug, mode, id, children }: { slug: string; mode: StoreMode; id: PolicySection["id"]; children: React.ReactNode }) {
  if (mode === "preview") return <span className="underline underline-offset-2">{children}</span>;
  return (
    <a href={policyHref(slug, id)} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-zinc-900">
      {children}
    </a>
  );
}

/** Who is selling, with links to the policies. Shows only what the merchant has filled in. */
export function SellerFooter({ bp, slug, mode, seller }: { bp: StoreBlueprint; slug: string; mode: StoreMode; seller: SellerProfile | null }) {
  const x = SELLER_TEXT[bp.locale];
  const contact = seller ? [seller.phone, seller.email].filter(Boolean) : [];
  return (
    <footer className="flex flex-col items-center gap-2 border-t border-zinc-100 px-4 pb-28 pt-6 text-center text-xs text-zinc-600 @3xl:pb-8" data-testid="seller-footer">
      {seller?.name && <p className="font-semibold text-zinc-800">{x.soldBy}: {seller.name}</p>}
      {seller?.crNumber && <p>{x.cr}: <bdi dir="ltr">{seller.crNumber}</bdi></p>}
      {seller?.address && <p>{seller.address}</p>}
      {contact.length > 0 && <p className="flex flex-wrap justify-center gap-x-3">{contact.map((c) => <bdi key={c} dir="ltr">{c}</bdi>)}</p>}
      <nav className="flex flex-wrap justify-center gap-x-4 gap-y-1">
        {seller?.returns.enabled && <PolicyLink slug={slug} mode={mode} id="returns">{x.returns}</PolicyLink>}
        <PolicyLink slug={slug} mode={mode} id="privacy">{x.privacy}</PolicyLink>
      </nav>
      <p className="text-zinc-500">© {bp.product.name}</p>
    </footer>
  );
}

/** One line above the order button: the terms a shopper should see before ordering. */
export function PolicyNote({ bp, slug, mode, seller }: { bp: StoreBlueprint; slug: string; mode: StoreMode; seller: SellerProfile | null }) {
  const x = SELLER_TEXT[bp.locale];
  return (
    <p className="text-center text-xs text-zinc-600" data-testid="policy-note">
      {x.agree}{" "}
      {seller?.returns.enabled && (
        <>
          <PolicyLink slug={slug} mode={mode} id="returns">{x.returns}</PolicyLink> {x.and}{" "}
        </>
      )}
      <PolicyLink slug={slug} mode={mode} id="privacy">{x.privacy}</PolicyLink>
    </p>
  );
}
