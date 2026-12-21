import { expect, test, type APIRequestContext } from "@playwright/test";
import type { StoreBlueprint } from "../../src/lib/blueprint/schema";
import { armFor } from "../../src/lib/growth/ab";

const BASE = `http://localhost:${process.env.E2E_PORT ?? 3200}`;

/**
 * Phase 5: funnel, pixels, A/B split, export, webhooks and domains.
 */

async function makeStore(request: APIRequestContext, edit: (draft: StoreBlueprint) => void, publish = true) {
  const gen = await request.post("/api/stores", {
    data: { locale: "ar", layoutMode: "landing_page", product: { name: "مروحة رقبة", description: "بطارية ٨ ساعات.", price: 100, currency: "SAR" } },
  });
  expect(gen.status()).toBe(201);
  const { storeId } = await gen.json();
  const { draft } = (await (await request.get(`/api/stores/${storeId}`)).json()) as { draft: StoreBlueprint };
  edit(draft);
  const saved = await request.patch(`/api/stores/${storeId}`, { data: { draft } });
  expect(saved.status(), await saved.text()).toBe(200);
  const slug = publish ? (await (await request.post(`/api/stores/${storeId}/publish`)).json()).slug : null;
  return { storeId: storeId as string, slug: slug as string, draft };
}

test("funnel, pixels, export and webhook test from a real visit and order", async ({ page, browser }) => {
  const { storeId, slug } = await makeStore(page.request, (d) => {
    d.growth.pixels = { meta: "1234567890123456", ga4: "G-TEST1234" };
    d.growth.outboundWebhookUrl = "https://127.0.0.1.nip.io/hook";
  });

  // A shopper (no merchant session) arrives from a TikTok ad and orders.
  const shopper = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] } });
  const sp = await shopper.newPage();
  await sp.goto(`/s/${slug}?utm_source=tiktok&utm_campaign=ramadan`);
  const vid = (await shopper.cookies()).find((c) => c.name === "op_vid");
  expect(vid?.value).toMatch(/^[a-f0-9]{32}$/);
  expect(vid?.httpOnly).toBe(true);
  // Pixels loaded with our IDs (the scripts themselves can't load offline).
  await sp.waitForFunction(() => typeof (window as unknown as { fbq?: unknown }).fbq === "function");
  expect(await sp.evaluate(() => JSON.stringify((window as unknown as { dataLayer?: unknown[] }).dataLayer ?? []))).toContain("G-TEST1234");

  await sp.getByTestId("buy").click();
  await sp.getByLabel("الاسم الكامل").fill("سارة الحربي");
  await sp.getByLabel("رقم الجوال").fill("0551234567");
  await sp.getByLabel("المدينة").fill("الرياض");
  await sp.getByLabel("الحي / العنوان").fill("حي الروضة، شارع ١٢");
  await sp.getByRole("button", { name: "تأكيد الطلب" }).click();
  await sp.waitForURL(/\/order\//);
  await shopper.close();

  // Merchant: Growth tab shows the funnel.
  await page.goto(`/editor/${storeId}`);
  await page.getByRole("button", { name: /النمو|Growth/ }).click();
  await expect(page.getByTestId("funnel-view")).toContainText("1");
  await expect(page.getByTestId("funnel-cta")).toContainText("1");
  await expect(page.getByTestId("funnel-checkout")).toContainText("1");
  await expect(page.getByTestId("funnel-order")).toContainText("1");
  await expect(page.getByTestId("funnel")).toContainText("tiktok");

  // Webhook test: the target resolves to a private address, so it's refused and queued for retry.
  await page.getByTestId("webhook-test").click();
  await expect(page.getByTestId("webhook-deliveries")).toContainText("test.ping", { timeout: 10_000 });
  await expect(page.getByTestId("webhook-deliveries")).toContainText(/private_address|ENOTFOUND|EAI_AGAIN/);
  await page.getByTestId("growth-panel").screenshot({ path: "test-results/growth-panel.png" });

  // Export: CSV with BOM and the order; XLSX is a zip.
  const csv = await page.request.get(`/api/export/orders?format=csv&storeId=${storeId}`);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const text = await csv.text();
  expect(text).toContain("سارة الحربي");
  expect(text).toContain("tiktok,ramadan");
  const xlsx = await page.request.get(`/api/export/orders?format=xlsx&storeId=${storeId}`);
  expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");
  // Someone else's store can't be exported.
  expect((await page.request.get(`/api/export/orders?format=csv&storeId=st_nope`)).status()).toBe(404);
});

test("A/B split shows version B to its arm and keeps each visitor in one arm", async ({ page, browser }) => {
  const a = await makeStore(page.request, (d) => {
    d.copy.heroHeadline = "العنوان A";
  });
  const clone = await (await page.request.post(`/api/stores/${a.storeId}/clone`)).json();
  const { draft: bDraft } = (await (await page.request.get(`/api/stores/${clone.storeId}`)).json()) as { draft: StoreBlueprint };
  bDraft.copy.heroHeadline = "العنوان B";
  expect((await page.request.patch(`/api/stores/${clone.storeId}`, { data: { draft: bDraft } })).status()).toBe(200);
  await page.request.post(`/api/stores/${clone.storeId}/publish`);

  // A store that isn't yours can't be the variant.
  const bad = { ...a.draft, growth: { ...a.draft.growth, abTest: { enabled: true, variantStoreId: "st_someoneelse", splitPct: 50 } } };
  expect((await page.request.patch(`/api/stores/${a.storeId}`, { data: { draft: bad } })).status()).toBe(400);

  const on = { ...a.draft, growth: { ...a.draft.growth, abTest: { enabled: true, variantStoreId: clone.storeId, splitPct: 50 } } };
  expect((await page.request.patch(`/api/stores/${a.storeId}`, { data: { draft: on } })).status()).toBe(200);
  await page.request.post(`/api/stores/${a.storeId}/publish`);

  const ids = Array.from({ length: 40 }, (_, i) => `e2evisitor${String(i).padStart(8, "0")}`);
  const inA = ids.find((v) => armFor(v, a.storeId, 50) === "a")!;
  const inB = ids.find((v) => armFor(v, a.storeId, 50) === "b")!;
  for (const [v, expected] of [[inA, "العنوان A"], [inB, "العنوان B"]] as const) {
    const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [{ name: "op_vid", value: v, domain: "localhost", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" }], origins: [] } });
    const p = await ctx.newPage();
    await p.goto(`/s/${a.slug}`);
    await expect(p.getByRole("heading", { level: 1 })).toHaveText(expected);
    await p.reload();
    await expect(p.getByRole("heading", { level: 1 })).toHaveText(expected); // same arm on return
    await ctx.close();
  }

  await page.goto(`/editor/${a.storeId}`);
  await page.getByRole("button", { name: /النمو|Growth/ }).click();
  await expect(page.getByTestId("ab-results")).toBeVisible();
  await expect(page.getByTestId("ab-verdict")).toContainText("١٠٠");
});

test("custom domain shows DNS steps and stays unverified without the TXT record", async ({ page }) => {
  const { storeId } = await makeStore(page.request, () => {});
  const domain = `shop${Date.now()}.example.invalid`;
  const add = await page.request.post(`/api/stores/${storeId}/growth`, { data: { action: "add_domain", domain } });
  expect(add.status()).toBe(201);
  const { token } = await add.json();
  await page.goto(`/editor/${storeId}`);
  await page.getByRole("button", { name: /النمو|Growth/ }).click();
  await expect(page.getByTestId("domain-row")).toContainText(`_oneproduct-verify.${domain}  =  ${token}`);
  await page.getByTestId("domain-verify").click();
  await expect(page.getByTestId("domain-status")).toContainText(/غير موثّق|Not verified/);
});
