import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { merchantSettings } from "@/lib/db/schema";
import { SellerProfile } from "./schema";

export function getSeller(db: Db, merchantId: string): SellerProfile | null {
  const row = db.select().from(merchantSettings).where(eq(merchantSettings.merchantId, merchantId)).get();
  if (!row?.seller) return null;
  const parsed = SellerProfile.safeParse(row.seller);
  return parsed.success ? parsed.data : null;
}

export function saveSeller(db: Db, merchantId: string, seller: SellerProfile): SellerProfile {
  const row = { merchantId, seller, updatedAt: new Date() };
  db.insert(merchantSettings).values(row).onConflictDoUpdate({ target: merchantSettings.merchantId, set: row }).run();
  return seller;
}
