import { splitE164 } from "@/lib/orders/phone";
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
 * Zid: OAuth 2 at oauth.zid.sa. The token response carries two tokens and
 * every API call sends both: `Authorization: Bearer <Authorization>` and
 * `X-Manager-Token: <access_token>`. Tokens last about a year. Docs: docs.zid.sa/authorization
 * Zid's docs show two API hosts; ZID_API_BASE overrides the default.
 */
const OAUTH = "https://oauth.zid.sa/oauth";
const apiBase = () => (process.env.ZID_API_BASE || "https://api.zid.sa/v1").replace(/\/$/, "");

type ZidName = string | { ar?: string; en?: string } | null | undefined;
type ZidProduct = {
  id: string;
  name: ZidName;
  description?: ZidName;
  sku?: string | null;
  price?: number | string | null;
  sale_price?: number | string | null;
  currency?: string | null;
  images?: { image?: { full_size?: string; large?: string; medium?: string } }[];
  variants?: { id: string; sku?: string | null; price?: number | string | null; name?: ZidName; attributes?: { value?: ZidName }[] }[];
};

const text = (n: ZidName, prefer: "ar" | "en" = "ar") => (typeof n === "string" ? n : (n?.[prefer] ?? n?.ar ?? n?.en ?? ""));

export function mapZidProduct(p: ZidProduct): ExternalProduct {
  const price = Number(p.price) || 0;
  const sale = Number(p.sale_price) || 0;
  const variants = (p.variants ?? []).map((v) => ({
    id: String(v.id),
    sku: v.sku || undefined,
    price: Number(v.price) || undefined,
    title: (v.attributes ?? []).map((a) => text(a.value)).filter(Boolean).join(" / ") || text(v.name),
  }));
  return {
    id: String(p.id),
    title: text(p.name),
    description: stripHtml(text(p.description)),
    price: sale > 0 && sale < price ? sale : price,
    compareAtPrice: sale > 0 && sale < price ? price : undefined,
    currency: p.currency || "SAR",
    images: (p.images ?? []).flatMap((i) => {
      const u = i.image?.full_size ?? i.image?.large ?? i.image?.medium;
      return u ? [u] : [];
    }),
    variants: variants.length ? variants : [{ id: String(p.id), title: "", sku: p.sku || undefined }],
  };
}

export class ZidAdapter implements PlatformAdapter {
  readonly platform = "zid" as const;
  readonly mode = "live" as const;
  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    /** Zid wants the redirect URI on refresh too. */
    private readonly redirect = "",
  ) {}

  authorizeUrl({ state, redirectUri }: { state: string; redirectUri: string }) {
    const q = new URLSearchParams({ client_id: this.clientId, redirect_uri: redirectUri, response_type: "code", state });
    return `${OAUTH}/authorize?${q}`;
  }

  async exchangeCode({ code, redirectUri }: { code: string; redirectUri: string }): Promise<Connected> {
    const tokens = await this.token({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
    const profile = (await platformFetch(`${apiBase()}/managers/account/profile`, {
      headers: { authorization: `Bearer ${tokens.extraToken}`, "x-manager-token": tokens.accessToken, accept: "application/json" },
    })) as { user?: { store?: { id: number | string; title?: string } } };
    const store = profile.user?.store;
    if (!store) throw new PlatformError("no_store_profile", 502);
    return { ...tokens, shop: String(store.id), shopName: store.title || `Zid ${store.id}` };
  }

  async refresh(c: Credentials & { refreshToken: string }): Promise<TokenSet> {
    return this.token({ grant_type: "refresh_token", refresh_token: c.refreshToken, redirect_uri: this.redirect });
  }

  private async token(extra: Record<string, string>): Promise<TokenSet> {
    const r = (await platformFetch(`${OAUTH}/token`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ client_id: this.clientId, client_secret: this.clientSecret, ...extra }),
    })) as { access_token: string; Authorization?: string; authorization?: string; refresh_token?: string; expires_in?: number };
    const bearer = r?.Authorization ?? r?.authorization;
    if (!r?.access_token || !bearer) throw new PlatformError("no_access_token", 502);
    return {
      accessToken: r.access_token,
      extraToken: bearer,
      refreshToken: r.refresh_token,
      expiresAt: r.expires_in ? new Date(Date.now() + r.expires_in * 1000) : undefined,
    };
  }

  private api(c: Credentials, path: string, init: RequestInit = {}) {
    return platformFetch(`${apiBase()}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${c.extraToken ?? ""}`,
        "x-manager-token": c.accessToken,
        "store-id": c.shop,
        role: "Manager",
        "accept-language": "ar",
        accept: "application/json",
        "content-type": "application/json",
        ...init.headers,
      },
    });
  }

  async listProducts(c: Credentials, { query, cursor }: { query?: string; cursor?: string }): Promise<ProductPage> {
    const page = Math.max(1, Number(cursor) || 1);
    const q = new URLSearchParams({ page: String(page), page_size: "20", extended: "true" });
    if (query) q.set("q", query);
    const r = (await this.api(c, `/products/?${q}`)) as { results?: ZidProduct[]; next?: string | null };
    return { products: (r.results ?? []).map(mapZidProduct), nextCursor: r.next ? String(page + 1) : undefined };
  }

  async getProduct(c: Credentials, id: string): Promise<ExternalProduct | null> {
    if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) return null;
    try {
      return mapZidProduct((await this.api(c, `/products/${id}/`)) as ZidProduct);
    } catch (e) {
      if (e instanceof PlatformError && e.status === 404) return null;
      throw e;
    }
  }

  async createOrder(c: Credentials, o: PushOrder): Promise<PushResult> {
    const { zidPaymentMethodId: pay, zidShippingMethodId: ship } = c.settings;
    if (!pay || !ship) return { ok: false, error: "zid_needs_payment_and_shipping_ids", needsSetup: true, retryable: false };
    const tel = splitE164(o.customer.phone);
    if (!tel) return { ok: false, error: "phone_not_supported", retryable: false };
    const contact = { full_name: o.customer.name.slice(0, 32), mobile_country_code: `+${tel.cc}`, mobile_number: tel.nsn };
    const lines = o.lines.filter((l) => !l.custom); // the add-on has no Zid product
    const missingSku = lines.find((l) => !l.variant.sku);
    if (missingSku) return { ok: false, error: "zid_variant_has_no_sku", needsSetup: true, retryable: false };
    // TODO(zid-sandbox): this creates a draft order; confirm on a Zid demo store
    // whether it also needs the "create order from draft" call.
    const r = (await this.api(c, "/managers/store/drafts", {
      method: "POST",
      body: JSON.stringify({
        currency_code: o.currency,
        customer: contact,
        consignee: {
          contact,
          address: { line_1: o.customer.address.slice(0, 190), line_2: o.customer.nationalAddress ?? "", city_name: o.customer.city, country_code: o.customer.country ?? "SA" },
        },
        is_gift: false,
        is_gifted_consignee_notifiable: false,
        products: lines.map((l) => ({ sku: l.variant.sku, quantity: l.qty, is_price_override: true, override_price: l.unitPrice })),
        shipping_method: { id: Number(ship) || ship, type: "delivery" },
        payment_method: { id: Number(pay) || pay },
      }),
    })) as { id?: string | number; draft?: { id?: string | number }; order?: { id?: string | number } };
    const id = r.order?.id ?? r.draft?.id ?? r.id;
    if (!id) return { ok: false, error: "order_not_created", retryable: false };
    return { ok: true, externalId: String(id) };
  }
}
