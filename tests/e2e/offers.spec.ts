import { expect, test, type APIRequestContext } from "@playwright/test";
import type { StoreBlueprint } from "../../src/lib/blueprint/schema";

/**
 * Phase 2: offers and shipping, end to end on an Arabic store.
 * The merchant's settings go in through the same PATCH the editor uses;
 * one test also drives the editor's Offers tab.
 */

async function makeStore(request: APIRequestContext, edit: (draft: StoreBlueprint) => void) {
  const gen = await request.post("/api/stores", {
    data: { locale: "ar", layoutMode: "landing_page", product: { name: "مروحة رقبة", description: "بطارية ٨ ساعات.", price: 100, currency: "SAR" } },
  });
  expect(gen.status()).toBe(201);
  const { storeId } = await gen.json();
  const { draft } = (await (await request.get(`/api/stores/${storeId}`)).json()) as { draft: StoreBlueprint };
  edit(draft);
  const saved = await request.patch(`/api/stores/${storeId}`, { data: { draft } });
  expect(saved.status(), await saved.text()).toBe(200);
  const { slug } = await (await request.post(`/api/stores/${storeId}/publish`)).json();
  return { storeId, slug: slug as string };
}

test("offers on the store, checkout and receipt add up on the server", async ({ page }) => {
  const { slug } = await makeStore(page.request, (d) => {
    d.bundles.enabled = false;
    d.sections.bundles = false;
    d.shipping = { flatFee: 25, freeAbove: 300, cities: [{ city: "الرياض", fee: 15 }, { city: "جدة", fee: 30 }] };
    d.offers.countdown = { enabled: true, endsAt: new Date(Date.now() + 3 * 86400_000).toISOString() };
    d.offers.eventPreset = "ramadan";
    d.offers.calendar = "both";
    d.offers.lowStock = { enabled: true, count: 6 };
    d.offers.freeShippingBar = { enabled: true };
    d.offers.trustBadges = { enabled: true, items: ["cod", "easy_replacement"] };
    d.offers.orderBump = { enabled: true, label: "بطارية إضافية", price: 20 };
    d.offers.gift = { enabled: true };
    d.offers.quantitySelector = { enabled: true, max: 5 };
    d.offers.postPurchase = { enabled: true, discountPct: 10 };
    d.checkout.whatsapp = { enabled: true, number: "+966 55 123 4567" };
  });

  await page.goto(`/s/${slug}`);
  await expect(page.getByTestId("countdown")).toContainText("عرض رمضان");
  await expect(page.getByTestId("countdown")).toContainText("ينتهي");
  await expect(page.getByTestId("low-stock")).toContainText("6");
  await expect(page.getByTestId("free-ship-bar")).toContainText("أضف");
  await expect(page.getByTestId("whatsapp-order").first()).toHaveAttribute("href", /^https:\/\/wa\.me\/966551234567\?text=/);
  await expect(page.getByText("استبدال سهل")).toBeVisible();
  await page.screenshot({ path: "test-results/offers-store.png", fullPage: true });

  await page.getByTestId("buy").click();
  await page.getByLabel("الاسم الكامل").fill("سارة الحربي");
  await page.getByLabel("رقم الجوال").fill("0551234567");
  await page.getByTestId("city-select").selectOption("جدة");
  await page.getByLabel("الحي / العنوان").fill("حي الروضة، شارع ١٢");
  await page.getByTestId("order-bump").locator("input").check();
  await page.getByTestId("gift-toggle").check();
  await page.getByLabel("رسالة الهدية (اختياري)").fill("كل عام وأنت بخير");
  // 100 + 20 add-on + 30 Jeddah shipping
  await expect(page.getByTestId("total")).toContainText("150");
  await page.screenshot({ path: "test-results/offers-checkout.png" });
  await page.getByRole("button", { name: "تأكيد الطلب" }).click();

  await expect(page.getByTestId("order-id")).toBeVisible();
  // Next keeps the previous page mounted but hidden, so match only what is visible.
  await expect(page.getByText("إضافة: بطارية إضافية").filter({ visible: true })).toBeVisible();
  await expect(page.getByText("كل عام وأنت بخير").filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId("upsell")).toContainText("10%");
  await page.getByTestId("upsell").getByRole("button").click();
  await expect(page.getByTestId("upsell-done")).toBeVisible();
  // 150 + one more unit at 90
  await expect(page.getByTestId("receipt-total").filter({ visible: true })).toContainText("240");
  await page.screenshot({ path: "test-results/offers-receipt.png", fullPage: true });
});

test("recent-order pop-up shows a real order's city, never a name", async ({ page }) => {
  const { slug } = await makeStore(page.request, (d) => {
    d.offers.recentOrderToast = { enabled: true };
  });
  const order = await page.request.post("/api/orders", {
    data: { slug, tierId: "t1", customer: { name: "Huda Secret", phone: "0551234567", city: "الخبر", address: "حي العقربية، شارع ٤" } },
    headers: { "idempotency-key": `e2e-toast-${Date.now()}` },
  });
  expect(order.status()).toBe(201);
  const api = await (await page.request.get(`/api/storefront/${slug}/recent-orders`)).json();
  expect(JSON.stringify(api)).not.toContain("Huda");
  await page.goto(`/s/${slug}`);
  await expect(page.getByTestId("order-toast")).toContainText("الخبر", { timeout: 10_000 });
});

test("merchant turns on an order bump in the editor and sees it in the preview checkout", async ({ page }) => {
  const { storeId } = await makeStore(page.request, () => {});
  await page.goto(`/editor/${storeId}`);
  await page.getByRole("button", { name: "العروض والشحن والدفع عند الاستلام" }).click();
  await page.getByTestId("toggle-bump").check();
  await page.getByTestId("bump-label").fill("علبة هدية");
  await page.getByTestId("bump-price").fill("15");
  await page.getByTestId("buy").click();
  await expect(page.getByTestId("order-bump")).toContainText("علبة هدية");
});
