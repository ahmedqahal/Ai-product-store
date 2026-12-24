# Deploy guide

The app is one Next.js server with a SQLite file and an uploads folder on disk. It runs anywhere that keeps a persistent disk. Railway is what the preview uses, so the steps below use it.

## 1. Railway service

1. **New project → Deploy from GitHub repo** and pick this repo's `main` branch. Railway detects pnpm and runs `pnpm build`, then `pnpm start`.
2. **Volume**: add one and mount it at `/app/data`. Without it, the database and photos are lost on every deploy.
3. **Settings → Deploy → Healthcheck Path**: `/api/health`. It returns `{"ok":true}` when the database answers, and 503 otherwise.
4. **Settings → Networking**: generate a domain, or add your own (step 4).
5. **One instance only.** Rate limits, the webhook retry timer and the token-refresh lock live in memory, and SQLite is a local file. To run more than one instance, move to Postgres, Redis and a queue first (see "Scaling out").

## 2. Environment variables

Required in production:

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` (Railway sets it) |
| `DATABASE_URL` | `file:/app/data/app.db` |
| `UPLOAD_DIR` | `/app/data/uploads` |
| `BETTER_AUTH_SECRET` | 32+ random characters: `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | The public URL, e.g. `https://app.example.com` |

Recommended or optional:

| Variable | What it does |
|---|---|
| `ANTHROPIC_API_KEY` | Claude writes the store copy. Without it, the offline template is used. |
| `RESEND_API_KEY`, `EMAIL_FROM` | New-order emails to merchants. Verify your sending domain in Resend first; `EMAIL_FROM` must use it, e.g. `Orders <orders@example.com>`. Without both, no email is sent. |
| `INTEGRATIONS_KEY` | Seals Shopify, Salla and Zid tokens (`openssl rand -base64 32`). Defaults to a key derived from `BETTER_AUTH_SECRET`. **Changing either one means merchants reconnect.** |
| `OTP_SECRET` | Hashes COD phone codes. Required once a live OTP provider is set. |
| `APP_HOSTS` | Extra hosts that serve the builder itself (comma list). |
| `STORE_ROOT_DOMAIN` | Turns on `<name>.<domain>` store subdomains (needs wildcard DNS and TLS). |
| `CUSTOM_DOMAIN_TARGET` | Where merchants point their CNAME. Defaults to the app host. |
| `SHOPIFY_CLIENT_ID` / `_SECRET`, `SALLA_…`, `ZID_…` | Switch that platform from sandbox to live (step 5). |

Never set these in production: `AUTH_DEMO_CODES`, `RATE_LIMIT_SCALE`, `AI_PROVIDER=mock` (except for a demo).

Phone sign-in needs a live OTP sender (`COD_OTP_PROVIDER`). Until one is set, email sign-in works and phone sign-in is refused in production. The live sender is still a `TODO`, on hold with WhatsApp OTP.

## 3. After the first deploy

- Open `/api/health` and check it says `{"ok":true}`.
- Sign up at `/sign-in` with email. The first account takes over any stores made before sign-in existed.
- Make a store, publish it, and place a COD order from a private window.
- Check the headers with `curl -I https://<host>/dashboard`. You should see `x-frame-options: DENY` and `strict-transport-security`.

## 4. Domains

- **App domain**: Railway → Networking → Custom domain. Add the CNAME it shows, then set `BETTER_AUTH_URL` to the new https URL and redeploy.
- **Store subdomains**: set `STORE_ROOT_DOMAIN=shops.example.com`. Add a wildcard `*.shops.example.com` CNAME to the Railway host. The host must serve a wildcard certificate (Railway supports wildcard custom domains).
- **Merchant custom domains**: the merchant adds the CNAME and TXT records shown in the editor and presses **Check DNS**. Then add the domain in Railway too, so it gets a certificate.

## 5. Shopify, Salla and Zid apps

Each platform runs in sandbox until both its keys are set. For each one you go live with:

| | Where | Redirect / callback URL | Scopes / notes |
|---|---|---|---|
| Shopify | Shopify Dev Dashboard → create app | `https://<host>/api/integrations/callback/shopify` | `read_products,write_orders`. Webhooks `app/uninstalled`, `shop/redact`, `customers/redact`, `customers/data_request` → `https://<host>/api/platform-webhooks/shopify`. Uses expiring offline tokens. |
| Salla | Salla Partners → create app (custom mode) | `https://<host>/api/integrations/callback/salla` | `offline_access`, plus products read and orders read/write. Publishing on the Salla App Store needs "easy mode" (TODO). |
| Zid | Zid Partners → create app | `https://<host>/api/integrations/callback/zid` | Products read, orders write. Set `ZID_API_BASE` if Zid gives you a different API host. |

Before merchants use a platform, test it on a development or demo store: connect → **Build page** → map → place and confirm one order → check that the order appears in the platform admin with the right items and total. The Salla and Zid order bodies are marked `TODO(salla-sandbox)` / `TODO(zid-sandbox)` until that run passes.

## 6. Backups

SQLite in WAL mode can be copied safely with its own backup command. From a Railway shell:

```bash
sqlite3 /app/data/app.db ".backup '/app/data/backup-$(date +%F).db'"
```

Copy the backup and `/app/data/uploads` off the volume, for example to S3 or R2, on a schedule. A restore is the reverse: stop the service, put the files back, and start it again.

## 7. Updating

Merging to `main` deploys. Migrations in `drizzle/` run automatically on the first request after start. Every migration so far only adds tables and columns. Back up before a deploy that changes or drops columns.

## Scaling out (later)

- Swap `MemoryRateLimitStore` (`src/lib/guard/rate-limit.ts`) for Redis or Upstash.
- Move webhook retries (`startRetryTimer`) and platform order sync to a queue.
- Move to Postgres (Drizzle supports it; the schema is SQLite-specific in a few column types).
- Move uploads to object storage.
- The Salla refresh lock (`src/lib/integrations/repo.ts`) has to become a DB or Redis lock across instances.
