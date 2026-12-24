import { expect, test } from "@playwright/test";

/**
 * COD Shield: turn on phone verification in the editor, place an Arabic COD
 * order through the demo OTP step, then triage it in /dashboard.
 * Studio: generate hooks in the editor and apply one to the live preview.
 */

async function makeStore(request: import("@playwright/test").APIRequestContext, locale: "ar" | "en") {
  const res = await request.post("/api/stores", {
    data: { locale, layoutMode: "landing_page", product: { name: locale === "ar" ? "مروحة رقبة" : "Neck Fan", description: "Bladeless, 8 hour battery.", price: 149, currency: "SAR" } },
  });
  expect(res.status()).toBe(201);
  return (await res.json()).storeId as string;
}

test("COD OTP order shows up in triage and can be confirmed", async ({ page }) => {
  const request = page.request;
  const storeId = await makeStore(request, "ar");
  await page.goto(`/editor/${storeId}`);
  await page.getByRole("button", { name: "العروض والشحن والدفع عند الاستلام" }).click();
  await page.getByTestId("otp-toggle").check();
  await expect(page.getByTestId("save-state")).toHaveText("تم الحفظ");
  await page.getByTestId("publish").click();
  const href = await page.getByTestId("live-link").getAttribute("href");

  await page.goto(href!);
  await page.getByTestId("buy").click();
  await page.getByLabel("الاسم الكامل").fill("سارة الحربي");
  await page.getByLabel("رقم الجوال").fill("0551234567");
  await page.getByLabel("المدينة").fill("الرياض");
  await page.getByLabel("الحي / العنوان").fill("حي النرجس، شارع ١٢");
  await page.getByRole("button", { name: "أرسل رمز التحقق" }).click();

  const demo = page.getByTestId("otp-demo");
  await expect(demo).toBeVisible();
  const code = (await demo.textContent())!.match(/\d{6}/)![0];
  await page.getByLabel("رمز التحقق").fill(code);
  await page.screenshot({ path: "test-results/otp-step.png" });
  await page.getByRole("button", { name: "تحقق وأكّد الطلب" }).click();
  await page.waitForURL(/\/order\/ORD-/);
  const orderId = (await page.getByTestId("order-id").textContent())!.trim();

  await page.goto("/dashboard");
  const row = page.getByTestId(`order-row-${orderId}`);
  await expect(row.getByTestId("confirmation")).toHaveText("موثّق برمز");
  await expect(row.getByTestId("risk-level")).toContainText("منخفضة");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: "test-results/dashboard.png" });
  await row.getByRole("button", { name: "تأكيد الطلب" }).click();
  await expect(row.getByTestId("confirmation")).toHaveText("مؤكَّد");

  // Ship it with a tracking number, then mark it delivered: the cash counts as collected.
  await row.getByLabel("رقم التتبع").fill("SMSA-778");
  await row.getByRole("button", { name: "تم الشحن" }).click();
  await expect(row.getByTestId("status")).toContainText("SMSA-778");
  await row.getByRole("button", { name: "تم التسليم والتحصيل" }).click();
  await expect(row.getByTestId("status")).toContainText("تم التسليم");
  await expect(page.getByTestId("stat-collected")).not.toHaveText(/^\D*0\D*$/);
  await page.screenshot({ path: "test-results/dashboard-delivery.png" });
  await page.goto(`/order/${orderId}`);
  await expect(page.getByText("تم التسليم. شكرًا لك!")).toBeVisible();
});

test("risky COD order is flagged high in triage", async ({ page }) => {
  const request = page.request;
  const storeId = await makeStore(request, "en");
  const { slug } = await (await request.post(`/api/stores/${storeId}/publish`)).json();
  const res = await request.post("/api/orders", {
    data: { slug, tierId: "t1", customer: { name: "aaaa", phone: "0555555555", city: "Riyadh", address: "x x" } },
    headers: { "idempotency-key": `risky-${Date.now()}` },
  });
  const { orderId } = await res.json();
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "خطورة عالية" }).click();
  const row = page.getByTestId(`order-row-${orderId}`);
  await expect(row.getByTestId("risk-level")).toContainText("عالية");
  await expect(row.getByTestId("confirmation")).toHaveText("مُعلَّم");
  await expect(row).toContainText("رقم الجوال بأرقام مكررة");
});

test("Studio hook applies to the live preview headline", async ({ page }) => {
  const request = page.request;
  const storeId = await makeStore(request, "ar");
  await page.goto(`/editor/${storeId}`);
  await page.getByTestId("studio-generate").click();
  await expect(page.getByTestId("hook-4")).toBeVisible();
  const onScreen = (await page.getByTestId("hook-0").locator("p").nth(2).textContent())!.replace("▢", "").trim();
  await page.getByTestId("use-hook-0").click();
  await expect(page.getByTestId("preview").getByRole("heading", { level: 1 })).toHaveText(onScreen);
  await page.getByTestId("apply-faqs").click();
  await expect(page.getByTestId("save-state")).toHaveText("تم الحفظ");
  await page.screenshot({ path: "test-results/studio.png" });
});
