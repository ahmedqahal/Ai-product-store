import { z } from "zod";
import { toLatinDigits } from "@/lib/orders/phone";

const text = (max: number) => z.string().trim().max(max);
/** Registration numbers: Arabic digits and spaces are accepted, plain Latin is stored. */
const code = (re: RegExp) => z.preprocess((v) => (typeof v === "string" ? toLatinDigits(v).replace(/\s/g, "").toUpperCase() : v), z.string().regex(re));

/**
 * Who is selling, set once per merchant and shown on every store. The Saudi
 * E-Commerce Law asks for the name, address, contact details and commercial
 * registration number (Art. 6). Everything here is the merchant's own
 * statement: nothing is guessed, and empty fields are simply not shown.
 */
export const SellerProfile = z.object({
  name: text(120).default(""),
  crNumber: code(/^$|^[A-Z0-9/-]{4,20}$/).default(""),
  vatNumber: code(/^$|^[A-Z0-9]{8,20}$/).default(""),
  address: text(240).default(""),
  phone: z.preprocess((v) => (typeof v === "string" ? toLatinDigits(v).trim() : v), z.string().regex(/^$|^\+?[0-9][0-9 \-]{6,19}$/)).default(""),
  email: z.union([z.literal(""), z.string().trim().max(200).pipe(z.email())]).default(""),
  returns: z
    .object({
      /** Off until the merchant states a policy: we never publish one for them. */
      enabled: z.boolean().default(false),
      /** The Saudi minimum is 7 days from receipt (Art. 13). */
      days: z.number().int().min(7).max(90).default(7),
      shippingPaidBy: z.enum(["customer", "seller"]).default("customer"),
      note: text(800).default(""),
    })
    .prefault({}),
});
export type SellerProfile = z.infer<typeof SellerProfile>;

export const SELLER_FIELDS = ["name", "crNumber", "address", "contact", "returns"] as const;
export type SellerField = (typeof SELLER_FIELDS)[number];

/** What shoppers still can't see. Empty = complete. */
export function missingSellerDetails(p: SellerProfile | null): SellerField[] {
  if (!p) return [...SELLER_FIELDS];
  const has: Record<SellerField, boolean> = {
    name: p.name !== "",
    crNumber: p.crNumber !== "",
    address: p.address !== "",
    contact: p.phone !== "" || p.email !== "",
    returns: p.returns.enabled,
  };
  return SELLER_FIELDS.filter((f) => !has[f]);
}
