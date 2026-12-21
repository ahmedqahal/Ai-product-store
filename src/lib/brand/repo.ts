import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { brandKits } from "@/lib/db/schema";
import { BrandKit } from "./schema";

export function getBrandKit(db: Db, merchantId: string): BrandKit | null {
  const row = db.select().from(brandKits).where(eq(brandKits.merchantId, merchantId)).get();
  if (!row) return null;
  const parsed = BrandKit.safeParse(row.kit);
  return parsed.success ? parsed.data : null;
}

export function saveBrandKit(db: Db, merchantId: string, kit: BrandKit): BrandKit {
  const now = new Date();
  db.insert(brandKits)
    .values({ merchantId, kit, updatedAt: now })
    .onConflictDoUpdate({ target: brandKits.merchantId, set: { kit, updatedAt: now } })
    .run();
  return kit;
}
