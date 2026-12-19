# One-Product AI Store Builder

Turn one product photo, link or short description into a fast, mobile-first single-product store in **Arabic (RTL)** or **English (LTR)**, with cash-on-delivery checkout.

> Status: **Phase 1** (foundation and core loop), **COD Shield**, **Ad-Hook & Listing Studio**, and **merchant sign-in**. See the plan for later phases: offers & COD tools (2), Moyasar/Tap/Stripe (3), media AI (4), growth & domains (5), Shopify/Salla/Zid (6), hardening (7).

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
4. **Studio**: in the editor's Content & Layout tab, pick a tone, press **Generate hooks & scripts**, then **Use as headline** on a hook and **Apply FAQs to store**; the preview updates. Copy buttons put text on the clipboard.

## Design notes

- **One blueprint, two renderers.** `src/lib/blueprint/schema.ts` (Zod) is the single source of truth. The editor preview and the live store render the same `StoreView` component. Every later-phase toggle already exists in the schema, defaulted off.
- **RTL by construction.** Only logical Tailwind classes (`ms-/me-`, `ps-/pe-`, `start/end`, `text-start/end`). `pnpm lint:rtl` fails the build on physical classes. Storefront layout uses container queries so the editor's phone frame lays out like a real phone.
- **AI layer.** `AiProvider` interface (`src/lib/ai`) with a Claude provider (structured output, vision, prompt caching, server-side refusal fallback) and an offline mock. Output goes through validate → repair → fallback (`repairCopy`), so generation never fails. `budget.ts` trims long inputs while pinning product facts. The prompt forbids invented claims; the AI never writes customer reviews.
- **Money.** Integer minor units with per-currency exponents (KWD/BHD/OMR = 3). Totals are computed on the server from the published blueprint; clients only send a tier id and quantity.
- **Duplicate-order protection.** Each checkout attempt sends an `Idempotency-Key`. Same key + same body returns the original order; same key + different body is a 409. Enforced in a DB transaction with a primary key, so concurrent double taps also produce one order.
- **Abuse limits.** Rate limits on checkout, generation and uploads (`src/lib/guard/rate-limit.ts`, in-memory; swap the store for Redis when running more than one instance). Uploads are checked by magic bytes; URL import blocks private/internal addresses (SSRF).
- **Phones.** Arabic-Indic digits and local formats are normalized to E.164 for SA, AE, KW, QA, BH, OM, EG, JO. Obviously fake numbers raise the COD risk score; they are flagged, not blocked.
- **Mock/demo mode.** Anything needing live credentials (Moyasar, Tap, Stripe, platform APIs) is marked `TODO` and returns "unavailable" until its phase.

## Checks

```bash
pnpm check     # typegen + tsc, eslint, RTL lint, unit tests
pnpm build && pnpm e2e   # Playwright: Arabic create→publish→COD order→receipt, English product_only, duplicate submit, OTP order→dashboard confirm, risky order flagged, Studio apply, sign-in required, phone sign-in, merchant isolation
```

E2E uses the locally installed Chrome (`PW_CHANNEL=chrome`). Set `PW_CHANNEL=chromium` after `npx playwright install chromium` to use Playwright's own browser.

## Known gaps (by design for Phase 1)

- No password reset or email verification yet (phone sign-in needs neither). No team members per store.
- SQLite + local disk uploads: fine for one server. Move to Postgres + object storage before scaling out.
- Slugs from Arabic names fall back to `store-xxxxx`; custom slugs/domains arrive in Phase 5.
- Images imported from a product URL are hot-linked; Phase 4 copies them locally.
