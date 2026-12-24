import { expect, test } from "@playwright/test";

/** Business details entered once show in the store footer, by the order button and on the policy page. */
test("seller details and return policy reach the shopper", async ({ page }) => {
  // Its own merchant, so other tests' stores stay as they were.
  const ctx = page.context();
  await ctx.clearCookies();
  await page.request.post("/api/auth/sign-up/email", { headers: { origin: test.info().project.use.baseURL! }, data: { email: `seller-${Date.now()}@example.test`, password: "e2e-password-123", name: "Seller" } });
  const made = await page.request.post("/api/stores", { data: { locale: "ar", layoutMode: "product_only", product: { name: "مروحة رقبة", description: "بطارية ٨ ساعات.", price: 149, currency: "SAR" } } });
  const { storeId } = await made.json();
  const { slug } = await (await page.request.post(`/api/stores/${storeId}/publish`)).json();

  await page.goto(`/s/${slug}`);
  await expect(page.getByTestId("seller-footer")).not.toContainText("الاسترجاع");

  await page.goto("/dashboard");
  await expect(page.getByTestId("missing-details")).toContainText("رقم السجل التجاري");
  await page.getByTestId("business-link").click();
  await page.getByTestId("seller-name").fill("مؤسسة الاختبار");
  await page.getByTestId("seller-crNumber").fill("12");
  await page.getByTestId("seller-address").fill("الرياض، حي النرجس");
  await page.getByTestId("seller-phone").fill("0551234567");
  await page.getByTestId("returns-toggle").check();
  await page.getByTestId("seller-save").click();
  await expect(page.getByTestId("seller-crNumber")).toHaveAttribute("aria-invalid", "true");
  await page.getByTestId("seller-crNumber").fill("1010123456");
  await expect(page.getByTestId("returns-preview")).toContainText("خلال 7 أيام");
  await page.getByTestId("seller-save").click();
  await expect(page.getByTestId("seller-state")).toContainText("تم الحفظ");
  await page.screenshot({ path: "test-results/business.png", fullPage: true });

  await page.goto(`/s/${slug}`);
  const footer = page.getByTestId("seller-footer");
  await expect(footer).toContainText("مؤسسة الاختبار");
  await expect(footer).toContainText("1010123456");
  await footer.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/seller-footer.png" });
  await page.getByTestId("buy").click();
  const note = page.getByTestId("policy-note");
  await note.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/policy-note.png" });
  const [policies] = await Promise.all([ctx.waitForEvent("page"), note.getByRole("link", { name: "الاسترجاع والإلغاء" }).click()]);
  await expect(policies.getByTestId("policy-returns")).toContainText("خلال 7 أيام");
  await expect(policies.getByTestId("policy-seller")).toContainText("مؤسسة الاختبار");
  await expect(policies.getByTestId("policy-privacy")).toContainText("شركة الشحن");
  await policies.screenshot({ path: "test-results/policies.png", fullPage: true });

  await page.goto("/dashboard");
  await expect(page.getByTestId("missing-details")).toHaveCount(0);
});
