import { beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "@/lib/db/client";
import { orders } from "@/lib/db/schema";
import { createCodOrder } from "@/lib/orders/service";
import { createStore, publishStore } from "@/lib/stores/repo";
import { blueprint } from "./fixtures";

let db: Db;
let slug: string;
const body = (over: Record<string, unknown> = {}) => ({
  slug,
  tierId: "t2",
  customer: { name: "Sara", phone: "0551234567", city: "Riyadh", address: "Al Narjis, street 12" },
  ...over,
});

beforeEach(() => {
  db = createDb(":memory:");
  const store = createStore(db, blueprint(), { merchantId: "m1" });
  publishStore(db, store.id);
  slug = store.slug;
});

describe("createCodOrder", () => {
  it("creates one order and replays it for the same key", () => {
    const a = createCodOrder(db, body(), "key-aaaaaaaa");
    const b = createCodOrder(db, body(), "key-aaaaaaaa");
    expect(a.kind).toBe("created");
    expect(b.kind).toBe("replayed");
    if (a.kind !== "error" && b.kind !== "error") expect(b.order.id).toBe(a.order.id);
    expect(db.select().from(orders).all()).toHaveLength(1);
  });

  it("refuses a reused key with a different body", () => {
    createCodOrder(db, body(), "key-bbbbbbbb");
    const r = createCodOrder(db, body({ tierId: "t3" }), "key-bbbbbbbb");
    expect(r).toMatchObject({ kind: "error", status: 409 });
    expect(db.select().from(orders).all()).toHaveLength(1);
  });

  it("computes totals on the server", () => {
    const r = createCodOrder(db, body(), "key-cccccccc");
    expect(r.kind === "created" && r.order.total).toBe(25330);
    expect(r.kind === "created" && r.order.phone).toBe("+966551234567");
  });

  it("rejects invalid phones and unpublished stores", () => {
    expect(createCodOrder(db, body({ customer: { ...body().customer, phone: "12345678" } }), "key-dddddddd")).toMatchObject({ status: 422 });
    const draftOnly = createStore(db, blueprint(), { merchantId: "m1" });
    expect(createCodOrder(db, body({ slug: draftOnly.slug }), "key-eeeeeeee")).toMatchObject({ status: 404 });
  });

  it("stores suspicion flags", () => {
    const r = createCodOrder(db, body({ customer: { ...body().customer, phone: "0555555555", address: "abc" } }), "key-ffffffff");
    expect(r.kind === "created" && r.order.flags).toEqual(expect.arrayContaining(["phone_repeated_digits", "address_too_short"]));
    expect(r.kind === "created" && r.order.riskLevel).toBe("high");
    expect(r.kind === "created" && r.order.confirmationStatus).toBe("flagged");
  });
});
