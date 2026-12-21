import { expect, test } from "@playwright/test";
import type { StoreBlueprint } from "../../src/lib/blueprint/schema";

const BASE = `http://localhost:${process.env.E2E_PORT ?? 3200}`;

/** Phase 7: security headers, health check, and pixel consent. */

test("builder pages can't be framed; store pages can; health check answers", async ({ page }) => {
  const dash = await page.request.get("/dashboard");
  expect(dash.headers()["x-frame-options"]).toBe("DENY");
  expect(dash.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(dash.headers()["x-content-type-options"]).toBe("nosniff");
  expect(dash.headers()["x-powered-by"]).toBeUndefined();
  expect((await page.request.get("/sign-in")).headers()["x-frame-options"]).toBe("DENY");

  const health = await page.request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual({ ok: true });

  const gen = await page.request.post("/api/stores", {
    data: { locale: "ar", layoutMode: "landing_page", product: { name: "مروحة", description: "بطارية ٨ ساعات.", price: 100, currency: "SAR" } },
  });
  const { storeId } = await gen.json();
  const { slug } = await (await page.request.post(`/api/stores/${storeId}/publish`)).json();
  const store = await page.request.get(`/s/${slug}`);
  expect(store.headers()["x-frame-options"]).toBeUndefined();
  expect(store.headers()["x-content-type-options"]).toBe("nosniff");
});

test("with consent required, pixels load only after the shopper accepts", async ({ page, browser }) => {
  const gen = await page.request.post("/api/stores", {
    data: { locale: "ar", layoutMode: "landing_page", product: { name: "مروحة", description: "بطارية ٨ ساعات.", price: 100, currency: "SAR" } },
  });
  const { storeId } = await gen.json();
  const { draft } = (await (await page.request.get(`/api/stores/${storeId}`)).json()) as { draft: StoreBlueprint };
  draft.growth.pixels = { meta: "1234567890123456" };
  draft.growth.consent = { required: true };
  expect((await page.request.patch(`/api/stores/${storeId}`, { data: { draft } })).status()).toBe(200);
  const { slug } = await (await page.request.post(`/api/stores/${storeId}/publish`)).json();

  const shopper = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] } });
  const sp = await shopper.newPage();
  await sp.goto(`/s/${slug}`);
  const banner = sp.getByTestId("consent-banner");
  await expect(banner).toContainText("هل توافق");
  expect(await sp.evaluate(() => typeof (window as unknown as { fbq?: unknown }).fbq)).toBe("undefined");
  await sp.screenshot({ path: "test-results/consent-banner.png" });

  await sp.getByTestId("consent-yes").click();
  await expect(banner).toBeHidden();
  await sp.waitForFunction(() => typeof (window as unknown as { fbq?: unknown }).fbq === "function");

  // Remembered: no banner next time, pixels load straight away.
  await sp.reload();
  await sp.waitForFunction(() => typeof (window as unknown as { fbq?: unknown }).fbq === "function");
  await expect(sp.getByTestId("consent-banner")).toHaveCount(0);

  // A shopper who declines gets no pixels, and the store still works.
  const other = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] } });
  const op = await other.newPage();
  await op.goto(`/s/${slug}`);
  await op.getByTestId("consent-no").click();
  await op.reload();
  await expect(op.getByTestId("buy").first()).toBeVisible();
  await expect(op.getByTestId("consent-banner")).toHaveCount(0);
  expect(await op.evaluate(() => typeof (window as unknown as { fbq?: unknown }).fbq)).toBe("undefined");
  await shopper.close();
  await other.close();
});
