import { describe, expect, it } from "vitest";
import { createDb } from "@/lib/db/client";
import { stores, user } from "@/lib/db/schema";
import { claimDemoStores } from "@/lib/auth/auth";
import { createCodOrder, listRecentOrders } from "@/lib/orders/service";
import { createStore, getOwnedStore, listStores, publishStore } from "@/lib/stores/repo";
import { blueprint } from "./fixtures";

type Db = ReturnType<typeof createDb>;
const order = (db: Db, slug: string, key: string) =>
  createCodOrder(
    db,
    { slug, tierId: "t1", customer: { name: "Sara Al-Harbi", phone: "0551234567", city: "Riyadh", address: "Al Narjis district, street 12" } },
    key,
  );

const addUser = (db: Db, id: string) =>
  db.insert(user).values({ id, name: id, email: `${id}@x.test`, createdAt: new Date(), updatedAt: new Date() }).run();

describe("merchant scoping", () => {
  it("each merchant sees only their own stores and orders", () => {
    const db = createDb(":memory:");
    const a = createStore(db, blueprint(), { merchantId: "A" });
    const b = createStore(db, blueprint(), { merchantId: "B" });
    publishStore(db, a.id);
    publishStore(db, b.id);
    order(db, a.slug, "key-scope-a001");
    order(db, b.slug, "key-scope-b001");

    expect(listStores(db, "A").map((s) => s.id)).toEqual([a.id]);
    expect(getOwnedStore(db, a.id, "A")?.id).toBe(a.id);
    expect(getOwnedStore(db, a.id, "B")).toBeUndefined();
    expect(listRecentOrders(db, "A").every((o) => o.storeId === a.id)).toBe(true);
    expect(listRecentOrders(db, "A")).toHaveLength(1);
    expect(listRecentOrders(db, "C")).toHaveLength(0);
  });

  it("the first account takes over pre-auth demo stores; later accounts don't", () => {
    const db = createDb(":memory:");
    const demo = createStore(db, blueprint(), { merchantId: "demo" });
    addUser(db, "first");
    expect(claimDemoStores(db, "first")).toBe(1);
    expect(getOwnedStore(db, demo.id, "first")).toBeDefined();

    createStore(db, blueprint(), { merchantId: "demo" });
    addUser(db, "second");
    expect(claimDemoStores(db, "second")).toBe(0);
    expect(db.select().from(stores).all().filter((s) => s.merchantId === "demo")).toHaveLength(1);
  });
});
