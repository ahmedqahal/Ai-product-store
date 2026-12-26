# One-Product AI Store Builder

Turn one product photo, link or short description into a fast, mobile-first single-product store in **Arabic (RTL)** or **English (LTR)**, with cash-on-delivery checkout.

> Status: **Phase 1** (foundation and core loop), **COD Shield**, **Ad-Hook & Listing Studio**, **merchant sign-in**, and **Phase 2 offers & shipping**. Live payments and live OTP are on hold. See the plan for later phases: offers & COD tools (2), Moyasar/Tap/Stripe (3), media AI (4), growth & domains (5), Shopify/Salla/Zid (6), hardening (7).

## Quick start

```bash
pnpm install
cp .env.example .env.local     # optional: works with no keys (mock AI)
pnpm dev                       # http://localhost:3000 -> /sign-in -> /create
```

With no `ANTHROPIC_API_KEY` the app runs fully offline using a deterministic copy template. Add a key to get real Claude-written copy (photos are sent as vision input).

## What works in Phase 1

| Route | What it does |
|---|---|
| `/sign-in` | Merchant sign-in, Arabic/English. **Phone**: enter a mobile number, get a 6-digit code (new numbers get an account automatically). **Email**: password sign-in or create an account. |
| `/create` | 3 inputs + 1 button: language, product source (description / photos / link + price), layout & preset. |
| `/editor/[id]` | Split-screen editor. **Content & Layout** tab is live (layout mode, language, copy, sections, bundles, benefits, FAQs, real reviews, colors, AI rewrite). The other two tabs list what arrives in Phases 2 and 5. Mobile/desktop preview, autosave, publish. |
| `/s/[slug]` | Published storefront. `landing_page` (full funnel) or `product_only` (gallery, price, bundle selector, **Buy Now**). Sticky mobile button, COD checkout drawer. |
| `/order/[orderId]` | Receipt: order number, items, totals, COD status. |
| `/dashboard` | Stores list and COD order triage: risk level and score, flags, confirmation status, and Confirm / Hold / Cancel. Each merchant sees only their own stores and orders. |

APIs: `POST /api/stores` (generate), `GET/PATCH /api/stores/:id`, `POST /api/stores/:id/publish`, `POST /api/stores/:id/regenerate`, `POST /api/uploads`, `POST /api/orders` (needs `Idempotency-Key`), `GET /media/:file`, `POST /api/cod/otp/send`, `POST /api/cod/otp/verify`, `POST /api/admin/orders/:id` (`{action: confirm|hold|cancel}`), `POST /api/studio/generate`.

## Merchant accounts

- [Better Auth](https://better-auth.com) on the same SQLite database (`user`, `session`, `account`, `verification` tables, migration `0002`). Phone OTP via the phone-number plugin, plus email and password. Sessions last 30 days.
- Every builder page and API checks the session and that the merchant owns the store (`getOwnedStore`); another merchant's store or order answers 404, the same as a missing one. Storefronts, checkout, OTP and receipts stay public.
- `src/proxy.ts` only does a fast cookie check and redirects to `/sign-in?next=…`; the real check is in each page and route.
- Stores created before sign-in existed (merchant `demo`) move to the first account that signs up.
- Sign-in is rate limited (Better Auth's limiter: sign-in 10/min, sign-up 5/min, phone codes 3 per 10 min per IP).
- Phone sign-in shows the code on screen only in demo mode. In production with the mock sender and no `AUTH_DEMO_CODES`, phone sign-in refuses to send and email sign-in still works.

## Orders after confirmation

- **Steps:** confirmed → shipped (optional tracking number) → delivered, or returned / refused. Each delivery step can be undone one at a time. The server refuses steps out of order. *Delivered* marks the cash as collected; a refused parcel was never paid, and a return after delivery is marked refunded.
- **Totals on the dashboard:** cash collected, cash still with the courier, and delivered rate = delivered ÷ (delivered + returned), for orders placed in the last 30 days. The Growth tab shows *value of orders* and *collected* separately.
- **The shopper's receipt page** shows the current step and the tracking number.
- **New-order emails** (`src/lib/notify/`): sent through [Resend](https://resend.com) to the merchant's own sign-in address when `RESEND_API_KEY` and `EMAIL_FROM` are set. They leave out the shopper's name, phone and address. Retried up to 5 times, at most 60 an hour per merchant, and the merchant can turn them off on the dashboard.
- **The dashboard refreshes itself** every 30 seconds while it's open, and the tab title counts orders waiting for confirmation.
- Delivery steps are entered by hand. They aren't read from the courier or sent to Shopify, Salla or Zid.

## Seller details & policies

- **`/business`**: the merchant sets their name, commercial registration and VAT numbers, address, phone, email and return policy once. Every published store shows them in the footer, beside the order button and on `/s/<slug>/policies`. The dashboard lists what is still missing.
- **Nothing is invented**: empty fields aren't shown, and no return policy is published until the merchant switches it on. The form shows the exact lines shoppers will read. The shortest period is 7 days.
- **The privacy section is generated** (`src/lib/seller/policies.ts`) from what the store really does: the fields its checkout asks for, ad pixels that are on, and the platform orders are copied to. If you add a new data use, add it there.
- **Not covered:** orders are kept until someone deletes them; there is no automatic deletion yet. Have a Saudi lawyer read the texts before launch.

## Offers & shipping (Phase 2)

Everything is off until the merchant turns it on in the editor's **Offers, Shipping & COD** tab. All prices are computed on the server by `computeTotals` (`src/lib/money.ts`); the storefront runs the same function, so the shopper sees what the server charges.

- **Shipping:** default fee, "free above" threshold, optional city list with its own fees. With a city list, checkout shows a city picker (plus "other city" at the default fee). A free-shipping progress bar shows how much is left.
- **Urgency, kept honest:** a countdown to a real end time that disappears when it passes and never restarts; Ramadan / Eid / National Day / Founding Day / White Friday labels; end date shown in Gregorian, Hijri (Umm al-Qura) or both; a low-stock note with the merchant's own count.
- **Trust & proof:** trust badges (COD on by default, the rest are promises the merchant opts into); a recent-order pop-up that shows only real orders from the last 48 hours, city and time only, never names or phones (`GET /api/storefront/:slug/recent-orders`).
- **Exit offer:** extra % off and/or free shipping, once per visit (pointer leaving the window on desktop; on phones after half the page and 20 seconds). Re-checked on the server (`offer: "exit"`).
- **Checkout:** order bump (an add-on with its own price), quantity picker when bundles are off, gift option with a message, WhatsApp order button with the order pre-filled.
- **Colours, sizes and other options:** add up to 12 in the editor's content tab, or import them from Shopify, Salla or Zid. An option can have its own price. Shoppers must pick one before ordering (nothing is preselected, and the server refuses an order without it). The choice is saved by name on the order and shown on the receipt, dashboard, export and webhook. One order holds one option: two colours means two orders.
- **Saudi national address:** SAR stores ask for the short code (4 letters + 4 digits) at checkout: *don't ask*, *optional* (default) or *required*. Only the format is checked, not whether the address exists. If it's missing, add it on the dashboard when you call to confirm.
- **Receipt upsell:** "add one more at X% off" for 15 minutes while the COD order is unconfirmed, once per order (`POST /api/orders/:id/upsell`); shipping is rechecked against the free threshold.

## Media (Phase 4)

- **Photo enhancer** (`src/lib/media/enhance.ts`): real local image processing with `sharp`, no AI and no network. It fixes orientation, applies a capped contrast stretch (same gain on every channel, so product colours keep their hue), lifts dark exposure, adds a little saturation, sharpens, and upscales small photos (up to 2x, long side 1600 px). It always writes a new file; the original is kept. `IMAGE_PROVIDER` is a slot for an AI enhancer (`TODO`), with `local` as the fallback.
- **Original vs enhanced**: in the editor's photo list, a drag slider compares both, and a tick box picks which one the store shows. The `/create` "AI-enhance photos" toggle enhances every uploaded photo when the store is made.
- **Studio scenes** (`src/lib/media/scenes.ts`): puts the product on a white, grey, warm-sand or brand-colour backdrop with a soft floor shadow. When the photo has a plain, even background, the product is cut out (flood fill from the edges) and cropped to its outline; busy photos are shown as a rounded card instead of being cut badly. The scene is added to the gallery as a new photo. This is a local composite, not an AI-generated scene (`TODO` slot for one).
- **Before/after slider**: in the editor, set the comparison to *Before / after photos*, upload two photos, and turn on the Comparison section. The storefront shows a drag slider (keyboard arrows work; "before" sits on the reading-start side in both languages).
- **Brand kit** (`/brand`, `src/lib/brand/`): one per merchant with logo, colours, corner style and saved text blocks (announcement, delivery promise, guarantee, WhatsApp number, standard FAQs). Apply it from the editor, or save a store's look as the kit. New stores start from it unless turned off. Empty blocks never overwrite a store's text, and kit FAQs are added after the store's own without duplicates.
- **Imported images** from a product link are now copied into our storage (same SSRF guards as the page import); if that fails the link is kept.
- APIs: `POST /api/stores/:id/media` (`{action:"enhance"|"scene"}`; only photos already in that merchant's store; 60 jobs per hour per merchant), `GET`/`PUT /api/brand-kit`.

**Fast photos** (`src/lib/media/sizes.ts`, `resize.ts`): the store asks for the width the phone needs (`/media/<file>?w=160|480|750|1080|1600`) and gets a WebP copy, made on first request and kept in `<UPLOAD_DIR>/sized`. Originals are never changed, and that folder is safe to delete. Photos on other hosts are used as they are.

## Growth, pixels & domain (Phase 5)

All in the editor's **Growth, Domain & Platforms** tab (`src/components/editor/GrowthPanel.tsx`, `GET/POST /api/stores/:id/growth`).

- **Funnel** (`src/lib/growth/funnel.ts`): unique visitors per step, counted once per visitor per day: viewed, opened checkout, pressed place order, ordered. Orders and revenue come from the orders table (cancelled and returned excluded), so they match the dashboard. Shows the last 7, 30 or 90 days and the top `utm_source` values. Visitors get an anonymous random id in an `op_vid` cookie (httpOnly, one year). No names or phones are stored in events. Beacon: `POST /api/storefront/:slug/events` (rate limited, re-validated on the server).
- **Ad pixels**: Meta, TikTok, Snap and GA4 IDs, each checked against the platform's ID format. An empty ID isn't loaded. Live store only, never in the editor preview. Events: view, start checkout, add payment info, and purchase on the receipt (once per order, with value, currency and order id). The loaders follow each platform's base snippet. **Check them with each platform's own pixel helper or test-events tool before spending on ads.**
- **A/B test**: **Make a copy to test** clones the store. Edit and publish the copy, pick it as version B, set the split, and turn the test on. Visitors to A's link are split by a stable hash of their visitor id, so each visitor always sees the same version. Orders are attributed to the arm the visitor saw, and the server re-derives the arm, so a client can't fake it. Results show order rate per version, the relative change and a two-proportion z-test p-value. Nothing is called a winner before 100 visitors per version and p < 0.05. Only a published store of the same merchant can be version B.
- **Server-side orders** (`src/lib/growth/ad-events.ts`): with an access token saved in the Growth tab, each order also goes to Meta (Conversions API), TikTok (Events API 2.0) or Snap (Conversions API v3) from the server, because ad blockers hide part of the pixel's orders. The browser and the server send the same event name and the order id, so each order counts once. It is sent only if the shopper allows pixels. The phone number is hashed; name and address are never sent. Tokens are sealed in the database, kept per pixel ID and never shown again. Failed sends retry for about 9 hours, then the stored data is wiped. `META_GRAPH_VERSION` overrides the default `v26.0`. The TikTok pixel's order event is now `Purchase` (it was `PlaceAnOrder`, which TikTok retires in 2027).
- **Export**: `GET /api/export/orders?format=csv|xlsx[&storeId=]` covers the merchant's own orders (latest 10,000). The CSV has a UTF-8 BOM so Arabic opens correctly in Excel. Cells that start with `= + - @` are prefixed with `'` so a customer can't plant a spreadsheet formula. The XLSX is written directly and never contains formulas. There are links in the dashboard and the Growth tab.
- **Signed webhooks** (`src/lib/growth/webhooks.ts`): `order.created` and `order.updated` (triage and upsell), plus a **Send test** ping. Headers: `x-op-webhook-id`, `x-op-webhook-event`, `x-op-webhook-timestamp`, and `x-op-webhook-signature: v1=hex(HMAC-SHA256(secret, "<timestamp>.<body>"))`. Receivers should compare in constant time and reject timestamps older than 5 minutes. The URL must be https and public; the SSRF guard runs on every attempt and redirects are not followed. Retries back off at 1m, 5m, 30m, 2h and 6h, then the delivery is marked failed. The secret can be shown or rotated in the tab. Retries run on an in-process timer, which is fine for one instance; use a queue when scaling out.
- **Store addresses**: `/s/<slug>` always works.
  - **Subdomain**: `<name>.<STORE_ROOT_DOMAIN>`. It needs `STORE_ROOT_DOMAIN`, plus a wildcard DNS record and a wildcard certificate on the host.
  - **Custom domain**: the merchant adds a `CNAME` to `CUSTOM_DOMAIN_TARGET` (or the app host) and a `TXT` record `_oneproduct-verify.<domain>` with the shown token, then presses **Check DNS**. Only verified domains are served. The proxy rewrites `/` on a store host to `/d/<host>`.
  - The app hosts come from `APP_HOSTS` and `BETTER_AUTH_URL`. If neither is set, no host is treated as a store domain.
  - HTTPS for each custom domain must be added on the hosting platform (e.g. Railway → Settings → Domains).

## Shopify, Salla & Zid (Phase 6)

`/integrations` (`src/lib/integrations/`). Each platform runs **live** when this server has its app keys, and **sandbox** otherwise. Sandbox uses a built-in sample catalog and sends nothing anywhere, so the whole flow can be tried and tested without a platform account. The page shows which mode each platform is in.

- **Connect**: OAuth authorization code. A signed, 10-minute state cookie binds the return to the same merchant and platform (CSRF). Shopify's callback HMAC is checked and the shop must be `*.myshopify.com`. Tokens are sealed with AES-256-GCM before they are stored (`INTEGRATIONS_KEY`, or derived from `BETTER_AUTH_SECRET`); the browser never sees them. Expiring tokens are refreshed 5 minutes early, one refresh at a time per connection (Salla refresh tokens are single-use).
  - Shopify: expiring offline tokens (required for apps made from 2026), GraphQL Admin API `2026-10`, scopes `read_products,write_orders`. App webhooks go to `/api/platform-webhooks/shopify` (`app/uninstalled`, `shop/redact`, `customers/redact`, `customers/data_request`, HMAC-checked).
  - Salla: "custom mode" OAuth (`offline_access`), Merchant API v2. Salla's App Store needs "easy mode" before a public listing (`TODO(salla-sandbox)`).
  - Zid: both tokens are sent on every call (`Authorization` + `X-Manager-Token`). `ZID_API_BASE` overrides the API host, because Zid's docs show two.
- **Product pick**: search the connected store's products and press **Build page**. Up to 3 photos are copied into our storage (same SSRF guard as URL import), the AI writes the page from the product's own text, and the price, compare-at price and variants come from the platform. The store is linked to that product.
- **Mapping** (editor → Growth, Domain & Platforms): each choice on the page maps to a platform variant, and each bundle offer can optionally map to its own platform variant (e.g. a "Pack of 3"). Otherwise the order is sent as variant × quantity. Every variant id is checked against the product on save. A store copy for an A/B test keeps the link.
- **Options**: an order is sent as the option the shopper picked. If that option isn't mapped, the sync stops with *needs setup* instead of sending the default. A bundle's own platform variant ("Pack of 3") is used only for the default option.
- **Order sync**: when the merchant presses **Confirm** on a COD order, it is created in the linked store as an unpaid cash-on-delivery order. Line prices add up to exactly what the shopper agreed to (discounts, the receipt upsell, and the order bump as a custom line on Shopify). The dashboard shows *In platform*, *Sync failed* or *Sync needs setup*, with **Send to platform** to retry. Shopify orders carry an `op-<orderId>` tag that is checked before creating, so a retry can't make a second order. Salla needs a courier id and country id, and Zid a COD payment method id and shipping method id; both are entered once on `/integrations`, and Zid orders by SKU.
- **Embed**: the platform section in the editor gives a buy-button link and an iframe snippet for any site or theme.
- **Not verified against real stores yet.** The adapters follow each platform's current docs, but the Salla and Zid order bodies (`TODO(salla-sandbox)`, `TODO(zid-sandbox)`) and the Shopify flow need one run against a development store each before merchants use them.

## Hardening (Phase 7)

- **Rate limits everywhere**: every signed-in API call counts against a per-merchant floor (600 reads and 120 writes a minute, in `merchantOr401`), on top of each route's own tighter limit. Public routes are limited per IP: checkout, OTP, events, the order toast, OAuth returns and demo codes. Sign-in and sign-up use Better Auth's own limits. A 429 carries `retry-after`. The in-memory store has a hard size cap.
- **Headers** (`next.config.ts`): `nosniff`, a strict referrer policy, a permissions policy, HSTS, and no `x-powered-by`. Builder pages (dashboard, editor, integrations, sign-in) send `X-Frame-Options: DENY` and `frame-ancestors 'none'` against clickjacking. Store pages, receipts and media can be framed, so the embed snippet works.
- **Pixel consent**: in the Growth tab, *Ask shoppers before loading pixels*. The store then shows an Arabic or English banner, and ad pixels load only after **Accept**. The answer is remembered per store in the browser, and the receipt's purchase event follows it. Our own anonymous visitor counts aren't third-party tracking and aren't gated.
- **Health check**: `GET /api/health`.
- **Deploy guide**: [docs/DEPLOY.md](docs/DEPLOY.md) covers env vars, the volume, domains, platform apps, backups and scaling out.

## COD Shield

- **Risk score** (`src/lib/cod-shield/score.ts`): `scoreCodOrder()` returns `riskScore` 0–100, `riskLevel` (low < 30 ≤ medium < 60 ≤ high) and `flags`. Signals: fake-looking phones (repeated, sequential, low variety), foreign or mismatched country code, short address or no district, city outside the served list, suspicious name, repeat orders from the same phone in 24h, high order value. A verified OTP lowers the score. Every flag has an Arabic and English label.
- **Confirmation status**: `unverified`, `otp_verified`, `confirmed` or `flagged`. High-risk orders start as `flagged`.
- **OTP** (`src/lib/cod-shield/otp.ts`): turn on in the editor under **Offers, Shipping & COD**, channel SMS or WhatsApp. Codes are 6 digits, live 5 minutes, allow 5 tries, and are stored only as an HMAC hash. Each verified code can place one order. The mock sender shows the code on screen; the live sender is a `TODO` stub keyed by `COD_OTP_PROVIDER` / `COD_OTP_PROVIDER_API_KEY`.

## Ad-Hook & Listing Studio

- `src/lib/studio/` and `POST /api/studio/generate` (Zod-validated). Uses Claude when a key is set and falls back to a rich offline mock built only from the product's own facts.
- Output: 5 hooks (pain point, curiosity/demo, comparison, objection, seasonal/offer), 20–30 s UGC scripts (Hook → Problem/Demo → Proof → CTA, with shot cues and captions), listing title/subtitle/bullets, and FAQs. Tones: Gulf/Saudi, MSA, English (Arabic stores default to Gulf).
- In the editor: every item has Copy; **Use as headline** sets the hero headline and subheadline, **Apply listing** and **Apply FAQs** update the live preview. The last result is saved with the store.

## Try it in demo/mock mode

No keys needed (`AI_PROVIDER=mock` or no `ANTHROPIC_API_KEY`, `COD_OTP_PROVIDER=mock`).

1. `pnpm dev`, open `/sign-in`, enter any Saudi mobile (e.g. `0551112233`), type the code shown on screen. Then open `/create` and make an Arabic store from a description.
2. **COD Shield, OTP path**: in the editor open **Offers, Shipping & COD**, tick *Verify phone with a code before COD orders*, publish. On `/s/<slug>` order with a normal Saudi number (e.g. `0551234567`) and a full address. The sheet sends a code and shows it on screen (demo only); enter it to place the order. The order is `otp_verified`, low risk.
   **Risk path**: untick OTP, publish, and order with `0555555555` and address `x x`. It lands as **high / flagged** with "repeated digits" and "address too short".
3. Open `/dashboard`: filter by risk, check the flags, then **Confirm**, **Hold** or **Cancel**.
4. **Offers**: in *Offers, Shipping & COD* set a shipping fee and "free above", add two cities, turn on the countdown (pick a time), low stock, the order bump, gift, WhatsApp and the receipt upsell, then publish. On the store, check the countdown and progress bar, order with the bump and a gift note, then tap the upsell on the receipt.
5. **Media**: in the editor's Content & Layout tab, press **Enhance** on a photo and drag the slider to compare; pick a scene and press **Create scene**. Open **Brand kit** from the dashboard, add a logo and a delivery line, save, then press **Apply my brand kit** in the editor.
6. **Growth**: open your live store in a private window with `?utm_source=tiktok`, place an order, then open the editor's Growth tab and see the funnel. **Make a copy to test**, change the copy's headline, publish it, pick it as version B and turn the test on. Download the CSV.
7. **Platforms**: open **Integrations** from the dashboard, press **Connect** on Salla (sandbox), enter `1` for both order settings, then **Show products** → **Build page** on the oud. In the editor's Growth tab, map the 3-piece offer to the "3 × 100 مل" variant and save. Publish, place an order, confirm it on the dashboard: it shows *In platform*.
8. **Studio**: in the editor's Content & Layout tab, pick a tone, press **Generate hooks & scripts**, then **Use as headline** on a hook and **Apply FAQs to store**; the preview updates. Copy buttons put text on the clipboard.

## Design notes

- **One blueprint, two renderers.** `src/lib/blueprint/schema.ts` (Zod) is the single source of truth. The editor preview and the live store render the same `StoreView` component. Every later-phase toggle already exists in the schema, defaulted off.
- **RTL by construction.** Only logical Tailwind classes (`ms-/me-`, `ps-/pe-`, `start/end`, `text-start/end`). `pnpm lint:rtl` fails the build on physical classes. Storefront layout uses container queries so the editor's phone frame lays out like a real phone.
- **AI layer.** `AiProvider` interface (`src/lib/ai`) with a Claude provider (structured output, vision, prompt caching, server-side refusal fallback) and an offline mock. Output goes through validate → repair → fallback (`repairCopy`), so generation never fails. `budget.ts` trims long inputs while pinning product facts. The prompt forbids invented claims; the AI never writes customer reviews.
- **Money.** Integer minor units with per-currency exponents (KWD/BHD/OMR = 3). Totals are computed on the server from the published blueprint; clients only send a tier id and quantity.
- **Duplicate-order protection.** Each checkout attempt sends an `Idempotency-Key`. Same key + same body returns the original order; same key + different body is a 409. Enforced in a DB transaction with a primary key, so concurrent double taps also produce one order.
- **Abuse limits.** Rate limits on checkout, generation and uploads (`src/lib/guard/rate-limit.ts`, in-memory; swap the store for Redis when running more than one instance). Uploads are checked by magic bytes; URL import blocks private/internal addresses (SSRF).
- **Phones.** Arabic-Indic digits and local formats are normalized to E.164 for SA, AE, KW, QA, BH, OM, EG, JO. Obviously fake numbers raise the COD risk score; they are flagged, not blocked.
- **Mock/demo mode.** Anything needing live credentials is marked `TODO`. Payments (Moyasar, Tap, Stripe) return "unavailable"; platform APIs run against a sandbox catalog.

## Checks

```bash
pnpm check     # typegen + tsc, eslint, RTL lint, unit tests
pnpm build && pnpm e2e   # Playwright: Arabic create→publish→COD order→receipt, English product_only, duplicate submit, OTP order→dashboard confirm, risky order flagged, Studio apply, sign-in required, phone sign-in, merchant isolation, offers→checkout→receipt upsell, recent-order pop-up, order bump from the editor
```

E2E uses the locally installed Chrome (`PW_CHANNEL=chrome`). Set `PW_CHANNEL=chromium` after `npx playwright install chromium` to use Playwright's own browser.

## Known gaps

- Pixel consent is off by default for existing and new stores; turn it on per store (recommended under Saudi PDPL). Shoppers should still be told in a privacy notice.
- No full Content-Security-Policy yet: ad pixels load third-party scripts that differ per platform. Framing is locked down; a script CSP with per-request nonces is the next step.
- The receipt `/order/<id>` is reachable by anyone with the order id (10 random characters). It shows the name, city and totals, never the phone or address.

- No password reset or email verification yet (phone sign-in needs neither). No team members per store.
- SQLite + local disk uploads: fine for one server. Move to Postgres + object storage before scaling out.
- Slugs from Arabic names fall back to `store-xxxxx`; custom slugs/domains arrive in Phase 5.
