import { expect, test } from "@playwright/test";

const BASE = `http://localhost:${process.env.E2E_PORT ?? 3200}`;

/**
 * Phase 6 in sandbox mode (no platform keys on the test server): connect Salla,
 * enter its order settings, build a page from a platform product, map a bundle
 * to the platform's "3 pack" variant, then confirm a real COD order and see it
 * synced to the platform.
 */
test("connect, pick a product, map variants and sync a confirmed order", async ({ page, browser }) => {
  await page.goto("/integrations");
  await expect(page.getByTestId("platform-salla")).toContainText("تجريبي");
  await page.getByTestId("connect-salla").click();
  await page.waitForURL(/\/integrations\?connected=/);
  await expect(page.getByTestId("connected-ok")).toBeVisible();
  const conn = page.getByTestId("integration-salla");
  await expect(conn).toContainText("Sandbox salla");

  // Salla needs a courier and country id on every order.
  await conn.getByTestId("setting-sallaCourierId").fill("1");
  await conn.getByTestId("setting-sallaCountryId").fill("1");
  await conn.getByTestId("save-settings").click();
  await expect(conn.getByRole("status")).toContainText("تم الحفظ");

  // A forged callback (no state cookie) is refused.
  const forged = await page.request.get("/api/integrations/callback/salla?code=sandbox&state=x", { maxRedirects: 0 });
  expect(forged.headers().location).toContain("error=state_missing");

  await conn.getByTestId("load-products").click();
  const oud = conn.getByTestId("platform-product").filter({ hasText: "عطر عود" });
  await expect(oud).toContainText("189 SAR");
  await oud.getByTestId("build-page").click();
  await page.waitForURL(/\/editor\//, { timeout: 30_000 });
  const storeId = page.url().split("/editor/")[1];

  // The draft took the platform's price and its variants.
  const { draft, platformLink } = await (await page.request.get(`/api/stores/${storeId}`)).json();
  expect(draft.product.price).toBe(189);
  expect(draft.product.variants.map((v: { label: string }) => v.label)).toEqual(["50 مل", "100 مل", "3 × 100 مل"]);
  expect(draft.product.images[0].url).toMatch(/^\/media\//);
  expect(platformLink.productId).toBe("sbx-oud");

  // Map the 3-piece bundle offer to the platform's 3-pack variant.
  await page.getByRole("button", { name: /النمو|Growth/ }).filter({ visible: true }).click();
  const panel = page.getByTestId("platform-panel");
  await expect(panel.getByTestId("linked-product")).toContainText("عطر عود");
  const tier = panel.locator('[data-testid^="tier-"]').last();
  await tier.selectOption({ label: "3 × 100 مل · OUD-100-X3" });
  await panel.getByTestId("save-mapping").click();
  await expect(panel.getByRole("status")).toContainText("تم الحفظ");
  await expect(page.getByTestId("embed-iframe")).toHaveValue(/<iframe src="http:\/\/localhost:\d+\/s\//);
  await panel.screenshot({ path: "test-results/platform-panel.png" });

  const { slug } = await (await page.request.post(`/api/stores/${storeId}/publish`)).json();

  // A shopper orders (cash on delivery).
  const shopper = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] } });
  const sp = await shopper.newPage();
  await sp.goto(`/s/${slug}`);
  // Ordering without choosing a size is stopped; each size shows its own price.
  await sp.getByTestId("buy").click();
  const sheet = sp.getByRole("dialog");
  await sheet.getByRole("button", { name: "تأكيد الطلب" }).click();
  await expect(sheet.getByTestId("variants").getByRole("alert")).toBeVisible();
  await expect(sheet.getByTestId("variants")).toContainText("129");
  await sheet.getByText("50 مل", { exact: true }).click();
  await expect(sheet.getByTestId("total")).toContainText("129");
  const name = `نورة منصة ${Date.now() % 100000}`;
  await sp.getByLabel("الاسم الكامل").fill(name);
  await sp.getByLabel("رقم الجوال").fill("0551234567");
  await sp.getByLabel("المدينة").fill("الرياض");
  await sp.getByLabel("الحي / العنوان").fill("حي الملقا، شارع ٥");
  await sheet.getByLabel(/العنوان الوطني/).fill("raaa 291");
  await sp.getByRole("button", { name: "تأكيد الطلب" }).click();
  await expect(sheet).toContainText("مثل RAAA2919");
  await sheet.getByLabel(/العنوان الوطني/).fill("raaa 2919");
  await sp.getByRole("button", { name: "تأكيد الطلب" }).click();
  await sp.waitForURL(/\/order\//);
  await expect(sp.getByText(/· 50 مل ×/)).toBeVisible();
  await shopper.close();

  // Merchant confirms: the order is sent to the (sandbox) platform.
  await page.goto("/dashboard");
  const row = page.locator("tr", { hasText: name });
  await expect(row.getByTestId("order-variant")).toHaveText("50 مل");
  await expect(row.getByTestId("national-address")).toContainText("RAAA2919");
  await row.getByRole("button", { name: "تأكيد الطلب" }).click();
  await expect(row.getByTestId("status")).toContainText("مؤكَّد");
  await expect
    .poll(async () => {
      await page.reload();
      await page.getByRole("button", { name: "الكل" }).click();
      return page.locator("tr", { hasText: name }).getByTestId("sync-status").textContent();
    }, { timeout: 15_000 })
    .toContain("في المنصة");
  await page.screenshot({ path: "test-results/integrations-dashboard.png" });
  await page.goto("/integrations");
  await expect(page.getByTestId("integration-salla")).toBeVisible();
  await page.screenshot({ path: "test-results/integrations.png", fullPage: true });
});
