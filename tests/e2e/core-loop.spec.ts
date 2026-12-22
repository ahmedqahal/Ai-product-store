import { expect, test } from "@playwright/test";

/**
 * Phase 1 acceptance: create -> edit -> publish -> COD order -> receipt,
 * in Arabic (RTL, landing_page) and English (LTR, product_only), plus a
 * duplicate-submit check that must yield exactly one order.
 */

test("Arabic landing page: create, publish, order with COD", async ({ page }) => {
  await page.goto("/create");
  await page.getByRole("radio", { name: "العربية" }).click();
  await page.getByLabel("اسم المنتج").fill("مروحة رقبة محمولة");
  await page.getByLabel("ما هو المنتج ولمن؟").fill("مروحة بدون شفرات، بطارية تدوم ٨ ساعات، ٣ سرعات.");
  await page.getByLabel("السعر").fill("149");
  await page.getByTestId("generate").click();

  await page.waitForURL(/\/editor\//);
  const preview = page.getByTestId("preview");
  await expect(preview.locator('[dir="rtl"]').first()).toBeVisible();
  await expect(preview.getByTestId("tiers")).toBeVisible();
  await page.screenshot({ path: "test-results/ar-editor.png", fullPage: false });

  await page.getByTestId("publish").click();
  const live = page.getByTestId("live-link");
  await expect(live).toBeVisible();
  const href = await live.getAttribute("href");

  await page.goto(href!);
  await expect(page.locator('div[dir="rtl"][lang="ar"]').first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "لماذا ستحبه" })).toBeVisible();
  await page.screenshot({ path: "test-results/ar-store.png", fullPage: true });

  // One piece is preselected; the shopper picks the 2-piece bundle.
  await expect(page.locator("input[name=tier]").first()).toBeChecked();
  await page.getByText("قطعتان", { exact: true }).click();
  await page.getByTestId("buy").click();
  await page.getByLabel("الاسم الكامل").fill("أحمد");
  await page.getByLabel("رقم الجوال").fill("٠٥٥١٢٣٤٥٦٧");
  await page.getByLabel("المدينة").fill("الرياض");
  await page.getByLabel("الحي / العنوان").fill("حي النرجس، شارع ١٢");
  await expect(page.getByTestId("total")).toContainText("253.3");
  await page.screenshot({ path: "test-results/ar-checkout.png" });
  await page.getByRole("button", { name: "تأكيد الطلب" }).click();

  await page.waitForURL(/\/order\/ORD-/);
  await expect(page.getByTestId("order-id")).toHaveText(/^ORD-/);
  await expect(page.getByText("شكرًا لك! تم استلام طلبك.")).toBeVisible();
  await page.screenshot({ path: "test-results/ar-receipt.png" });
});

test("English product-only page hides the story and uses Buy Now", async ({ page }) => {
  const request = page.request;
  const gen = await request.post("/api/stores", {
    data: { locale: "en", layoutMode: "product_only", product: { name: "Travel Mug", description: "Keeps drinks hot for 6 hours.", price: 79, currency: "AED" } },
  });
  expect(gen.status()).toBe(201);
  const { storeId } = await gen.json();
  const pub = await (await request.post(`/api/stores/${storeId}/publish`)).json();

  await page.goto(pub.url);
  await expect(page.locator('div[dir="ltr"][lang="en"]').first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Why you'll love it" })).toHaveCount(0);
  await expect(page.getByTestId("buy")).toContainText("Buy Now");
  await page.screenshot({ path: "test-results/en-product-only.png", fullPage: true });
});

test("same idempotency key twice creates exactly one order", async ({ page }) => {
  const request = page.request;
  const { storeId } = await (await request.post("/api/stores", {
    data: { locale: "en", layoutMode: "landing_page", product: { name: "Lamp", price: 50, currency: "SAR" } },
  })).json();
  const { slug } = await (await request.post(`/api/stores/${storeId}/publish`)).json();
  const body = { slug, tierId: "t1", customer: { name: "Sara", phone: "+971501234567", city: "Dubai", address: "Marina, tower 3" } };
  const headers = { "idempotency-key": `e2e-${Date.now()}` };

  const [a, b] = await Promise.all([
    request.post("/api/orders", { data: body, headers }),
    request.post("/api/orders", { data: body, headers }),
  ]);
  const ids = [(await a.json()).orderId, (await b.json()).orderId];
  expect(ids[0]).toMatch(/^ORD-/);
  expect(ids[1]).toBe(ids[0]);
  expect([a.status(), b.status()].sort()).toEqual([200, 201]);
});
