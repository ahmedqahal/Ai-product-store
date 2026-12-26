import { expect, test } from "@playwright/test";
import type { StoreBlueprint } from "../../src/lib/blueprint/schema";

/** The token is saved in the editor, never comes back, and orders carry ad data only after consent. */
test("ad token is write-only and ad data follows the shopper's choice", async ({ page, browser }) => {
  const r = page.request;
  // No ad platform is contacted from a test.
  await page.context().route(/facebook|tiktok|snapchat|sc-static/, (x) => x.abort());
  const { storeId } = await (await r.post("/api/stores", { data: { locale: "en", layoutMode: "product_only", product: { name: "Neck Fan", description: "8 hour battery.", price: 100, currency: "SAR" } } })).json();
  const { draft } = (await (await r.get(`/api/stores/${storeId}`)).json()) as { draft: StoreBlueprint };
  draft.growth.pixels.tiktok = "ABCDEFGHIJ1234567890";
  draft.growth.consent.required = true;
  expect((await r.patch(`/api/stores/${storeId}`, { data: { draft } })).status()).toBe(200);
  const { slug } = await (await r.post(`/api/stores/${storeId}/publish`)).json();
  // No token yet, so the order below can't be sent anywhere.
  expect((await r.post(`/api/stores/${storeId}/growth`, { data: { action: "ad_token", platform: "meta", token: "tok-1234567890" } })).status()).toBe(422);

  for (const [answer, sends] of [["consent-no", false], ["consent-yes", true]] as const) {
    const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL, storageState: { cookies: [], origins: [] } });
    await ctx.route(/facebook|tiktok|snapchat|sc-static/, (x) => x.abort());
    const p = await ctx.newPage();
    await p.goto(`/s/${slug}?ttclid=CLICK123`);
    await p.getByTestId(answer).click();
    await p.getByTestId("buy").click();
    await p.getByLabel("Full name").fill("Sara Ali");
    await p.getByLabel("Mobile number").fill("0551234567");
    await p.getByLabel("City").fill("Riyadh");
    await p.getByLabel("District / address").fill("Al Narjis, street 12");
    const [req] = await Promise.all([p.waitForRequest("**/api/orders"), p.getByRole("button", { name: /Place order|Confirm/ }).click()]);
    const body = req.postDataJSON();
    if (sends) expect(body.ads).toMatchObject({ ttclid: "CLICK123", page: expect.stringContaining(`/s/${slug}`) });
    else expect(body.ads).toBeNull();
    await p.waitForURL(/\/order\/ORD-/);
    await ctx.close();
  }

  await page.goto(`/editor/${storeId}`);
  await page.getByRole("button", { name: /Growth/ }).click();
  await page.getByTestId("ad-tokens").getByText("Send orders from the server too").click();
  await page.getByTestId("ad-token-tiktok").fill("tok-secret-1234567890");
  await page.getByTestId("ad-save-tiktok").click();
  await expect(page.getByTestId("ad-status-tiktok")).toContainText("Waiting for the first order");
  await page.getByTestId("ad-tokens").screenshot({ path: "test-results/ad-tokens.png" });
  expect(await (await r.get(`/api/stores/${storeId}/growth`)).text()).not.toContain("tok-secret");
  await page.goto(`/s/${slug}/policies`);
  await expect(page.getByTestId("policy-privacy")).toContainText("phone number in hashed form");
  // Leave nothing that could be sent later.
  expect((await r.post(`/api/stores/${storeId}/growth`, { data: { action: "ad_token", platform: "tiktok", token: null } })).status()).toBe(200);
});
