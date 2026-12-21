import { expect, test, type APIRequestContext } from "@playwright/test";
import sharp from "sharp";
import type { StoreBlueprint } from "../../src/lib/blueprint/schema";

/**
 * Phase 4: media. Brand kit -> new store starts from it; /create's enhance
 * toggle enhances photos; the editor compares original vs enhanced and makes
 * a studio scene; the storefront shows a before/after slider.
 */

/** A dim phone-style photo: an amber bottle on a plain grey table. */
async function productPhoto(bg = "#8a8a8a") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><rect width="100%" height="100%" fill="${bg}"/>
    <rect x="250" y="150" width="140" height="340" rx="40" fill="#7c3f0b"/><rect x="290" y="100" width="60" height="70" rx="10" fill="#3b2a1a"/></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}

async function upload(request: APIRequestContext, buffer: Buffer, name = "photo.jpg", mimeType = "image/jpeg") {
  const res = await request.post("/api/uploads", { multipart: { file: { name, mimeType, buffer } } });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).url as string;
}

test("brand kit, enhanced photos, studio scene and before/after", async ({ page }) => {
  // 1. Brand kit, set up on /brand.
  await page.goto("/brand");
  const logo = await sharp({ create: { width: 300, height: 100, channels: 4, background: { r: 15, g: 118, b: 110, alpha: 1 } } }).png().toBuffer();
  await page.getByTestId("kit-logo-input").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: logo });
  await expect(page.getByTestId("kit-logo")).toBeVisible();
  await page.getByTestId("kit-announcement").fill("شحن مجاني فوق ٢٠٠ ريال");
  await page.getByTestId("kit-delivery").fill("التوصيل خلال ٢-٤ أيام عمل");
  await page.getByTestId("kit-save").click();
  await expect(page.getByTestId("kit-saved")).toBeVisible();

  // 2. New store from /create's API with "AI-enhance photos" on.
  const photo = await upload(page.request, await productPhoto());
  const gen = await page.request.post("/api/stores", {
    data: {
      locale: "ar",
      layoutMode: "landing_page",
      enhancePhotos: true,
      imageUrls: [photo],
      product: { name: "زيت أرغان", description: "زيت أرغان مغربي نقي ١٠٠ مل.", price: 89, currency: "SAR" },
    },
  });
  expect(gen.status(), await gen.text()).toBe(201);
  const { storeId } = await gen.json();
  const { draft } = (await (await page.request.get(`/api/stores/${storeId}`)).json()) as { draft: StoreBlueprint };
  expect(draft.product.images[0]).toMatchObject({ url: photo, useEnhanced: true });
  expect(draft.product.images[0].enhancedUrl).toMatch(/^\/media\/[a-z0-9]{16}\.jpg$/);
  expect(draft.theme.logoUrl).toMatch(/^\/media\//);
  expect(draft.copy.deliveryLine).toBe("التوصيل خلال ٢-٤ أيام عمل");
  const enhanced = await (await page.request.get(draft.product.images[0].enhancedUrl!)).body();
  expect((await sharp(enhanced).metadata()).width).toBe(1280); // 640 upscaled 2x

  // Only photos that belong to the store can be processed.
  const foreign = await page.request.post(`/api/stores/${storeId}/media`, { data: { action: "enhance", url: "/media/zzzzzzzzzzzzzzzz.jpg" } });
  expect(foreign.status()).toBe(422);

  // 3. Editor: original vs enhanced compare, then a studio scene.
  await page.goto(`/editor/${storeId}`);
  await expect(page.getByTestId("enhance-compare")).toBeVisible();
  await expect(page.getByTestId("use-enhanced")).toBeChecked();
  await page.getByTestId("scene-select").selectOption("warm_sand");
  await page.getByTestId("make-scene").first().click();
  await expect(page.getByTestId("photo-item")).toHaveCount(2);
  await expect(page.getByTestId("photos-note")).toContainText("قصّ المنتج");
  await page.getByTestId("enhance-compare").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/media-editor.png" });

  // 4. Before/after on the storefront.
  const before = await upload(page.request, await productPhoto("#5a5a5a"), "before.jpg");
  const after = await upload(page.request, await productPhoto("#d8d8d8"), "after.jpg");
  await expect(page.getByTestId("save-state")).toHaveText("تم الحفظ");
  const { draft: latest } = (await (await page.request.get(`/api/stores/${storeId}`)).json()) as { draft: StoreBlueprint };
  expect(latest.product.images).toHaveLength(2);
  latest.sections.comparison = true;
  latest.comparison = { ...latest.comparison, enabled: true, mode: "before_after", beforeImage: before, afterImage: after };
  expect((await page.request.patch(`/api/stores/${storeId}`, { data: { draft: latest } })).status()).toBe(200);
  const { slug } = await (await page.request.post(`/api/stores/${storeId}/publish`)).json();

  await page.goto(`/s/${slug}`);
  await expect(page.getByTestId("store-logo")).toBeVisible();
  await expect(page.getByText("التوصيل خلال ٢-٤ أيام عمل").first()).toBeVisible();
  const slider = page.getByTestId("store-before-after");
  await slider.scrollIntoViewIfNeeded();
  await expect(slider).toContainText("قبل");
  const range = page.getByTestId("store-before-after-range");
  await range.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect(range).not.toHaveValue("50");
  await page.screenshot({ path: "test-results/media-store.png" });

  // Other tests share this merchant: stop new stores starting from the kit.
  const kit = await (await page.request.get("/api/brand-kit")).json();
  expect((await page.request.put("/api/brand-kit", { data: { ...kit.kit, applyToNewStores: false } })).status()).toBe(200);
});
