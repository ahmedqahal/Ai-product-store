import {
  PlatformError,
  platformFetch,
  stripHtml,
  type Connected,
  type Credentials,
  type ExternalProduct,
  type PlatformAdapter,
  type ProductPage,
  type PushOrder,
  type PushResult,
  type TokenSet,
} from "./types";

/**
 * Salla: OAuth 2 "custom mode" (callback with a code), Merchant API v2.
 * Access tokens last 14 days; refresh tokens are single-use, so refreshes are
 * serialised per connection (see repo.ts). Docs: docs.salla.dev/421118m0
 *
 * TODO(salla-sandbox): Salla's App Store only accepts "easy mode" (tokens
 * arrive by the app.store.authorize webhook). Custom mode works for a private
 * or demo app; add easy mode before listing the app publicly.
 */
const ACCOUNTS = "https://accounts.salla.sa/oauth2";
const API = "https://api.salla.dev/admin/v2";

type SallaMoney = { amount: number | string; currency: string } | null | undefined;
type SallaProduct = {
  id: number | string;
  name: string;
  description?: string | null;
  sku?: string | null;
  price?: SallaMoney;
  sale_price?: SallaMoney;
  images?: { url?: string; type?: string }[];
  skus?: { id: number | string; sku?: string | null; price?: SallaMoney; related_option_values?: (number | string)[] }[];
  options?: { id: number | string; name: string; values?: { id: number | string; name: string }[] }[];
};

const amount = (m: SallaMoney) => (m ? Number(m.amount) || 0 : 0);

export function mapSallaProduct(p: SallaProduct): ExternalProduct {
  const values = new Map<string, string>();
  for (const o of p.options ?? []) for (const v of o.values ?? []) values.set(String(v.id), v.name);
  const regular = amount(p.price);
  const sale = amount(p.sale_price);
  const variants = (p.skus ?? []).map((s) => ({
    id: String(s.id),
    sku: s.sku || undefined,
    price: amount(s.price) || undefined,
    title: (s.related_option_values ?? []).map((v) => values.get(String(v)) ?? "").filter(Boolean).join(" / "),
  }));
  return {
    id: String(p.id),
    title: p.name,
    description: stripHtml(p.description),
    price: sale > 0 && sale < regular ? sale : regular,
    compareAtPrice: sale > 0 && sale < regular ? regular : undefined,
    currency: p.price?.currency ?? "SAR",
    images: (p.images ?? []).filter((i) => i.url && (i.type ?? "image") === "image").map((i) => i.url as string),
    // A product without options is one line, ordered by the product SKU.
    variants: variants.length ? variants : [{ id: String(p.id), title: "", sku: p.sku || undefined }],
  };
}

export class SallaAdapter implements PlatformAdapter {
  readonly platform = "salla" as const;
  readonly mode = "live" as const;
  constructor(private readonly clientId: string, private readonly clientSecret: string) {}

  authorizeUrl({ state, redirectUri }: { state: string; redirectUri: string }) {
    const q = new URLSearchParams({ client_id: this.clientId, response_type: "code", redirect_uri: redirectUri, scope: "offline_access", state });
    return `${ACCOUNTS}/auth?${q}`;
  }

  async exchangeCode({ code, redirectUri }: { code: string; redirectUri: string }): Promise<Connected> {
    const tokens = await this.token({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
    const info = (await platformFetch(`${ACCOUNTS}/user/info`, { headers: { authorization: `Bearer ${tokens.accessToken}` } })) as {
      data?: { merchant?: { id: number | string; name?: string; username?: string } };
    };
    const m = info.data?.merchant;
    if (!m) throw new PlatformError("no_merchant_info", 502);
    return { ...tokens, shop: String(m.id), shopName: m.name || m.username || `Salla ${m.id}` };
  }

  async refresh(c: Credentials & { refreshToken: string }): Promise<TokenSet> {
    return this.token({ grant_type: "refresh_token", refresh_token: c.refreshToken });
  }

  private async token(extra: Record<string, string>): Promise<TokenSet> {
    const r = (await platformFetch(`${ACCOUNTS}/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ client_id: this.clientId, client_secret: this.clientSecret, ...extra }),
    })) as { access_token: string; refresh_token?: string; expires?: number; expires_in?: number; scope?: string };
    if (!r?.access_token) throw new PlatformError("no_access_token", 502);
    // `expires` is a unix time in seconds; some responses use expires_in instead.
    const expiresAt = r.expires ? new Date(r.expires * 1000) : r.expires_in ? new Date(Date.now() + r.expires_in * 1000) : undefined;
    return { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt, scope: r.scope };
  }

  private api(c: Credentials, path: string, init: RequestInit = {}) {
    return platformFetch(`${API}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${c.accessToken}`, accept: "application/json", "content-type": "application/json", ...init.headers },
    });
  }

  async listProducts(c: Credentials, { query, cursor }: { query?: string; cursor?: string }): Promise<ProductPage> {
    const page = Math.max(1, Number(cursor) || 1);
    const q = new URLSearchParams({ page: String(page), per_page: "20" });
    if (query) q.set("keyword", query);
    const r = (await this.api(c, `/products?${q}`)) as { data: SallaProduct[]; pagination?: { next?: string | null } };
    return { products: (r.data ?? []).map(mapSallaProduct), nextCursor: r.pagination?.next ? String(page + 1) : undefined };
  }

  async getProduct(c: Credentials, id: string): Promise<ExternalProduct | null> {
    if (!/^\d{1,20}$/.test(id)) return null;
    try {
      const r = (await this.api(c, `/products/${id}`)) as { data: SallaProduct };
      return r.data ? mapSallaProduct(r.data) : null;
    } catch (e) {
      if (e instanceof PlatformError && e.status === 404) return null;
      throw e;
    }
  }

  /** Salla wants a city id; look the shopper's typed city up by name. */
  private async cityId(c: Credentials, countryId: string, city: string): Promise<number | null> {
    const r = (await this.api(c, `/countries/${encodeURIComponent(countryId)}/cities?keyword=${encodeURIComponent(city)}`)) as {
      data?: { id: number; name?: string; name_en?: string }[];
    };
    const norm = (s?: string) => (s ?? "").trim().toLowerCase();
    const list = r.data ?? [];
    const hit = list.find((x) => norm(x.name) === norm(city) || norm(x.name_en) === norm(city)) ?? (list.length === 1 ? list[0] : undefined);
    return hit?.id ?? null;
  }

  async createOrder(c: Credentials, o: PushOrder): Promise<PushResult> {
    const { sallaCourierId: courier, sallaCountryId: country } = c.settings;
    if (!courier || !country) return { ok: false, error: "salla_needs_courier_and_country", needsSetup: true, retryable: false };
    const city = await this.cityId(c, country, o.customer.city);
    if (!city) return { ok: false, error: `salla_city_not_found:${o.customer.city}`, retryable: false };
    // TODO(salla-sandbox): verify this body against a Salla demo store. The spec
    // lists customer email as required; we send none because COD checkout doesn't ask for one.
    const r = (await this.api(c, "/orders", {
      method: "POST",
      body: JSON.stringify({
        customer: { name: o.customer.name, mobile: o.customer.phone },
        payment: { status: "pending_payment", method: "cod", cash_on_delivery: { amount: o.total, currency: o.currency } },
        delivery_method: "shipping",
        courier_id: courier,
        ship_to: { country: Number(country), city, address_line: [o.customer.address, o.customer.nationalAddress].filter(Boolean).join(" - ") },
        // The add-on line has no Salla product; it stays in our order record.
        products: o.lines.filter((l) => !l.custom).map((l) =>
          l.variant.sku
            ? { identifier_type: "sku", identifier: l.variant.sku, quantity: l.qty }
            : { identifier_type: "id", identifier: l.productId, quantity: l.qty },
        ),
      }),
    })) as { data?: { id: number | string } };
    if (!r.data?.id) return { ok: false, error: "order_not_created", retryable: false };
    return { ok: true, externalId: String(r.data.id) };
  }
}
