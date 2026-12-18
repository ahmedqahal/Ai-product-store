# One-Product AI Store Builder

Turn one product photo, link or short description into a fast, mobile-first single-product store in **Arabic (RTL)** or **English (LTR)**, with cash-on-delivery checkout.

> Status: **Phase 1** (foundation and core loop). See the plan for later phases: offers & COD tools (2), Moyasar/Tap/Stripe (3), media AI (4), growth & domains (5), Shopify/Salla/Zid (6), hardening (7).

## Quick start

```bash
pnpm install
cp .env.example .env.local     # optional: works with no keys (mock AI)
pnpm dev                       # http://localhost:3000 -> /create
```

With no `ANTHROPIC_API_KEY` the app runs fully offline using a deterministic copy template. Add a key to get real Claude-written copy (photos are sent as vision input).

## What works in Phase 1

| Route | What it does |
|---|---|
| `/create` | 3 inputs + 1 button: language, product source (description / photos / link + price), layout & preset. |
| `/editor/[id]` | Split-screen editor. **Content & Layout** tab is live (layout mode, language, copy, sections, bundles, benefits, FAQs, real reviews, colors, AI rewrite). The other two tabs list what arrives in Phases 2 and 5. Mobile/desktop preview, autosave, publish. |
| `/s/[slug]` | Published storefront. `landing_page` (full funnel) or `product_only` (gallery, price, bundle selector, **Buy Now**). Sticky mobile button, COD checkout drawer. |
| `/order/[orderId]` | Receipt: order number, items, totals, COD status. |

APIs: `POST /api/stores` (generate), `GET/PATCH /api/stores/:id`, `POST /api/stores/:id/publish`, `POST /api/stores/:id/regenerate`, `POST /api/uploads`, `POST /api/orders` (needs `Idempotency-Key`), `GET /media/:file`.

## Design notes

- **One blueprint, two renderers.** `src/lib/blueprint/schema.ts` (Zod) is the single source of truth. The editor preview and the live store render the same `StoreView` component. Every later-phase toggle already exists in the schema, defaulted off.
- **RTL by construction.** Only logical Tailwind classes (`ms-/me-`, `ps-/pe-`, `start/end`, `text-start/end`). `pnpm lint:rtl` fails the build on physical classes. Storefront layout uses container queries so the editor's phone frame lays out like a real phone.
- **AI layer.** `AiProvider` interface (`src/lib/ai`) with a Claude provider (structured output, vision, prompt caching, server-side refusal fallback) and an offline mock. Output goes through validate → repair → fallback (`repairCopy`), so generation never fails. `budget.ts` trims long inputs while pinning product facts. The prompt forbids invented claims; the AI never writes customer reviews.
- **Money.** Integer minor units with per-currency exponents (KWD/BHD/OMR = 3). Totals are computed on the server from the published blueprint; clients only send a tier id and quantity.
- **Duplicate-order protection.** Each checkout attempt sends an `Idempotency-Key`. Same key + same body returns the original order; same key + different body is a 409. Enforced in a DB transaction with a primary key, so concurrent double taps also produce one order.
- **Abuse limits.** Rate limits on checkout, generation and uploads (`src/lib/guard/rate-limit.ts`, in-memory; swap the store for Redis when running more than one instance). Uploads are checked by magic bytes; URL import blocks private/internal addresses (SSRF).
- **Phones.** Arabic-Indic digits and local formats are normalized to E.164 for SA, AE, KW, QA, BH, OM, EG, JO. Obviously fake numbers are flagged on the order, not blocked.
- **Mock/demo mode.** Anything needing live credentials (Moyasar, Tap, Stripe, platform APIs) is marked `TODO` and returns "unavailable" until its phase.

## Checks

```bash
pnpm check     # typegen + tsc, eslint, RTL lint, unit tests
pnpm build && pnpm e2e   # Playwright: Arabic create→publish→COD order→receipt, English product_only, duplicate submit
```

E2E uses the locally installed Chrome (`PW_CHANNEL=chrome`). Set `PW_CHANNEL=chromium` after `npx playwright install chromium` to use Playwright's own browser.

## Known gaps (by design for Phase 1)

- Single demo merchant, no sign-in. Set `ADMIN_PASSWORD` before exposing the builder.
- SQLite + local disk uploads: fine for one server. Move to Postgres + object storage before scaling out.
- Slugs from Arabic names fall back to `store-xxxxx`; custom slugs/domains arrive in Phase 5.
- Images imported from a product URL are hot-linked; Phase 4 copies them locally.
