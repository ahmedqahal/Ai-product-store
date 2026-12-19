import { expect, test, type Page } from "@playwright/test";

/**
 * Merchant sign-in: the builder is closed without a session, phone sign-in
 * works in demo mode, and one merchant can't reach another merchant's data.
 */

test.use({ storageState: { cookies: [], origins: [] } });

let n = 0;
const freshPhone = () => `05${String(Date.now() + n++).slice(-8)}`;

async function phoneSignIn(page: Page, phone: string) {
  await page.goto("/sign-in?next=/dashboard");
  await page.getByLabel("رقم الجوال").fill(phone);
  await page.getByRole("button", { name: "أرسل الرمز" }).click();
  const code = (await page.getByTestId("signin-demo-code").locator("strong").textContent())!.trim();
  await page.getByLabel("الرمز المكوّن من 6 أرقام").fill(code);
  await page.getByRole("button", { name: "دخول" }).click();
  await page.waitForURL((u) => u.pathname === "/dashboard");
}

test("builder pages and APIs need a session", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fdashboard/);
  const api = await page.request.post("/api/stores", { data: {} });
  expect(api.status()).toBe(401);
  // Storefront APIs stay public: a bad order body is a 400, not a 401.
  const pub = await page.request.post("/api/orders", { data: {}, headers: { "idempotency-key": `e2e-pub-${Date.now()}` } });
  expect(pub.status()).not.toBe(401);
});

test("phone sign-in (demo code) creates an account and opens the dashboard", async ({ page }) => {
  const phone = freshPhone();
  await phoneSignIn(page, phone);
  await expect(page.getByTestId("merchant")).toContainText(`+966${phone.slice(1)}`);
  await page.screenshot({ path: "test-results/sign-in-dashboard.png" });
  await page.getByRole("button", { name: "تسجيل الخروج" }).click();
  await page.waitForURL((u) => u.pathname === "/sign-in");
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("merchant B can't see or change merchant A's store or orders", async ({ browser }) => {
  const a = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  await phoneSignIn(a, freshPhone());
  const gen = await a.request.post("/api/stores", {
    data: { locale: "en", layoutMode: "landing_page", product: { name: "Private Lamp", price: 50, currency: "SAR" } },
  });
  expect(gen.status()).toBe(201);
  const { storeId } = await gen.json();
  const { slug } = await (await a.request.post(`/api/stores/${storeId}/publish`)).json();
  const order = await a.request.post("/api/orders", {
    data: { slug, tierId: "t1", customer: { name: "Huda Private", phone: "0551234567", city: "Riyadh", address: "Al Malqa district, street 5" } },
    headers: { "idempotency-key": `e2e-iso-${Date.now()}` },
  });
  const { orderId } = await order.json();

  const b = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  await phoneSignIn(b, freshPhone());
  expect((await b.request.get(`/api/stores/${storeId}`)).status()).toBe(404);
  expect((await b.request.patch(`/api/stores/${storeId}`, { data: { draft: {} } })).status()).toBe(404);
  expect((await b.request.post(`/api/stores/${storeId}/publish`)).status()).toBe(404);
  expect((await b.request.post("/api/studio/generate", { data: { storeId } })).status()).toBe(404);
  expect((await b.request.post(`/api/admin/orders/${orderId}`, { data: { action: "cancel" } })).status()).toBe(404);
  // The editor streams, so the status is already 200 when notFound() runs: check what renders.
  await b.goto(`/editor/${storeId}`);
  await expect(b.getByText("This page could not be found")).toBeVisible();
  await expect(b.locator('input[value="Private Lamp"]')).toHaveCount(0);
  await b.goto("/dashboard");
  await expect(b.getByText("Private Lamp")).toHaveCount(0);
  await expect(b.getByText("Huda Private")).toHaveCount(0);

  // A still sees both.
  await a.goto("/dashboard");
  await a.getByRole("button", { name: "الكل" }).click();
  await expect(a.getByText("Private Lamp").first()).toBeVisible();
  await expect(a.getByText("Huda Private")).toBeVisible();
});
