import { and, desc, eq } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import type { Db } from "@/lib/db/client";
import { stores, type StoreRow } from "@/lib/db/schema";
import { StoreBlueprint } from "@/lib/blueprint/schema";

const id = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 12);
const shortId = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 5);

/** ASCII slug from the product name, with a short random suffix for uniqueness. */
export function makeSlug(name: string): string {
  const base = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "store"}-${shortId()}`;
}

export function createStore(
  db: Db,
  draft: StoreBlueprint,
  meta: { aiProvider?: string; aiStatus?: string; merchantId: string },
): StoreRow {
  const row = {
    id: `st_${id()}`,
    merchantId: meta.merchantId,
    slug: makeSlug(draft.product.name),
    draft,
    aiProvider: meta.aiProvider,
    aiStatus: meta.aiStatus,
  };
  return db.insert(stores).values(row).returning().get();
}

export function getStore(db: Db, storeId: string): StoreRow | undefined {
  return db.select().from(stores).where(eq(stores.id, storeId)).get();
}

/** A store only if this merchant owns it. Use this for every builder route. */
export function getOwnedStore(db: Db, storeId: string, merchantId: string): StoreRow | undefined {
  return db.select().from(stores).where(and(eq(stores.id, storeId), eq(stores.merchantId, merchantId))).get();
}

export function getStoreBySlug(db: Db, slug: string): StoreRow | undefined {
  return db.select().from(stores).where(eq(stores.slug, slug)).get();
}

export function updateDraft(db: Db, storeId: string, draft: unknown): StoreRow | { error: string } {
  const parsed = StoreBlueprint.safeParse(draft);
  if (!parsed.success) return { error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  const row = db
    .update(stores)
    .set({ draft: parsed.data, updatedAt: new Date() })
    .where(eq(stores.id, storeId))
    .returning()
    .get();
  return row ?? { error: "not_found" };
}

export function publishStore(db: Db, storeId: string): StoreRow | undefined {
  const current = getStore(db, storeId);
  if (!current) return undefined;
  return db
    .update(stores)
    .set({ published: current.draft, publishedAt: new Date() })
    .where(eq(stores.id, storeId))
    .returning()
    .get();
}

export function listStores(db: Db, merchantId: string): StoreRow[] {
  return db.select().from(stores).where(eq(stores.merchantId, merchantId)).orderBy(desc(stores.createdAt)).all();
}

export function saveStudio(db: Db, storeId: string, studio: StoreRow["studio"]): void {
  db.update(stores).set({ studio }).where(eq(stores.id, storeId)).run();
}

/** A/B helper: copy a store's draft into a new unpublished store for the same merchant. */
export function cloneStore(db: Db, source: StoreRow, merchantId: string): StoreRow {
  const draft = StoreBlueprint.parse({
    ...source.draft,
    // The copy never runs its own test or sends the source's webhooks.
    growth: { ...source.draft.growth, abTest: { enabled: false }, outboundWebhookUrl: "" },
  });
  const copy = createStore(db, draft, { aiProvider: source.aiProvider ?? undefined, aiStatus: source.aiStatus ?? undefined, merchantId });
  // Same product on the platform: version B's confirmed orders sync like A's.
  if (!source.platformLink) return copy;
  return db.update(stores).set({ platformLink: source.platformLink }).where(eq(stores.id, copy.id)).returning().get();
}
