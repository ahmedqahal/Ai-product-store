import { createHmac } from "node:crypto";
import { safeEqualHex } from "./crypto";
import {
  PlatformError,
  platformFetch,
  splitName,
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
 * Shopify: OAuth authorization-code grant with expiring offline tokens
 * (required for apps created from 2026), GraphQL Admin API.
 * Docs: shopify.dev/docs/apps/build/authentication-authorization/access-tokens/authorization-code-grant
 */
export const SHOPIFY_API_VERSION = "2026-10";
export const SHOPIFY_SCOPES = "read_products,write_orders";
const SHOP_RE = /^[a-zA-Z0-9][a-zA-Z0-9-]*\.myshopify\.com$/;

/** "my-store", "my-store.myshopify.com" or its admin URL -> "my-store.myshopify.com", or null. */
export function normalizeShop(input: string): string | null {
  let s = input.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#]/)[0];
  if (s && !s.includes(".")) s = `${s}.myshopify.com`;
  return SHOP_RE.test(s) ? s : null;
}

/** Callback check: HMAC-SHA256 over the sorted query (minus hmac) with the app secret. */
export function verifyShopifyQuery(params: URLSearchParams, secret: string): boolean {
  const hmac = params.get("hmac");
  if (!hmac) return false;
  const msg = [...params.entries()]
    .filter(([k]) => k !== "hmac" && k !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  return safeEqualHex(createHmac("sha256", secret).update(msg).digest("hex"), hmac);
}

/** Webhook check: base64 HMAC of the raw body in X-Shopify-Hmac-Sha256. */
export function verifyShopifyWebhook(rawBody: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const want = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const got = Buffer.from(header, "base64");
  return got.length === want.length && want.equals(got);
}

const PRODUCT_FIELDS = `
  id title description(truncateAt: 8000)
  media(first: 8) { nodes { ... on MediaImage { image { url } } } }
  variants(first: 50) { nodes { id title sku price compareAtPrice } }
`;

type GqlProduct = {
  id: string;
  title: string;
  description: string;
  media: { nodes: { image?: { url: string } }[] };
  variants: { nodes: { id: string; title: string; sku: string | null; price: string; compareAtPrice: string | null }[] };
};

export function mapShopifyProduct(p: GqlProduct, currency: string): ExternalProduct {
  const variants = p.variants.nodes.map((v) => ({ id: v.id, title: v.title, sku: v.sku || undefined, price: Number(v.price) }));
  const first = p.variants.nodes[0];
  const compare = first?.compareAtPrice ? Number(first.compareAtPrice) : undefined;
  return {
    id: p.id,
    title: p.title,
    description: p.description ?? "",
    price: first ? Number(first.price) : 0,
    compareAtPrice: compare && compare > Number(first?.price ?? 0) ? compare : undefined,
    currency,
    images: p.media.nodes.flatMap((m) => (m.image?.url ? [m.image.url] : [])),
    // A product with one "Default Title" variant has no real choices.
    variants: variants.length === 1 && variants[0].title === "Default Title" ? [{ ...variants[0], title: "" }] : variants,
  };
}

export class ShopifyAdapter implements PlatformAdapter {
  readonly platform = "shopify" as const;
  readonly mode = "live" as const;
  constructor(private readonly clientId: string, private readonly clientSecret: string) {}

  authorizeUrl({ state, redirectUri, shop }: { state: string; redirectUri: string; shop?: string }) {
    if (!shop) throw new PlatformError("shop_required", 400, false);
    const q = new URLSearchParams({ client_id: this.clientId, scope: SHOPIFY_SCOPES, redirect_uri: redirectUri, state });
    return `https://${shop}/admin/oauth/authorize?${q}`;
  }

  async exchangeCode({ code, shop }: { code: string; redirectUri: string; shop?: string }): Promise<Connected> {
    if (!shop || !normalizeShop(shop)) throw new PlatformError("bad_shop", 400, false);
    const tokens = await this.tokenRequest(shop, { code, expiring: "1" });
    const info = (await this.gql({ shop, accessToken: tokens.accessToken, settings: {} }, `{ shop { name } }`)) as { shop: { name: string } };
    return { ...tokens, shop, shopName: info.shop.name };
  }

  async refresh(c: Credentials & { refreshToken: string }): Promise<TokenSet> {
    return this.tokenRequest(c.shop, { grant_type: "refresh_token", refresh_token: c.refreshToken });
  }

  private async tokenRequest(shop: string, extra: Record<string, string>): Promise<TokenSet> {
    const body = new URLSearchParams({ client_id: this.clientId, client_secret: this.clientSecret, ...extra });
    const r = (await platformFetch(`https://${shop}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body,
    })) as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };
    if (!r?.access_token) throw new PlatformError("no_access_token", 502);
    return {
      accessToken: r.access_token,
      refreshToken: r.refresh_token,
      expiresAt: r.expires_in ? new Date(Date.now() + r.expires_in * 1000) : undefined,
      scope: r.scope,
    };
  }

  private async gql(c: Credentials, query: string, variables: Record<string, unknown> = {}): Promise<unknown> {
    const r = (await platformFetch(`https://${c.shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-shopify-access-token": c.accessToken },
      body: JSON.stringify({ query, variables }),
    })) as { data?: unknown; errors?: { message: string }[] };
    if (r.errors?.length) {
      const throttled = r.errors.some((e) => /throttl/i.test(e.message));
      throw new PlatformError(r.errors.map((e) => e.message).join("; ").slice(0, 300), throttled ? 429 : 400);
    }
    return r.data;
  }

  async listProducts(c: Credentials, { query, cursor }: { query?: string; cursor?: string }): Promise<ProductPage> {
    const d = (await this.gql(
      c,
      `query($after: String, $query: String) {
        shop { currencyCode }
        products(first: 20, after: $after, query: $query, sortKey: UPDATED_AT, reverse: true) {
          pageInfo { hasNextPage endCursor }
          nodes { ${PRODUCT_FIELDS} }
        }
      }`,
      { after: cursor ?? null, query: query ? `title:*${query.replace(/["\\]/g, "")}*` : null },
    )) as { shop: { currencyCode: string }; products: { pageInfo: { hasNextPage: boolean; endCursor: string }; nodes: GqlProduct[] } };
    return {
      products: d.products.nodes.map((p) => mapShopifyProduct(p, d.shop.currencyCode)),
      nextCursor: d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : undefined,
    };
  }

  async getProduct(c: Credentials, id: string): Promise<ExternalProduct | null> {
    if (!/^gid:\/\/shopify\/Product\/\d+$/.test(id)) return null;
    const d = (await this.gql(c, `query($id: ID!) { shop { currencyCode } product(id: $id) { ${PRODUCT_FIELDS} } }`, { id })) as {
      shop: { currencyCode: string };
      product: GqlProduct | null;
    };
    return d.product ? mapShopifyProduct(d.product, d.shop.currencyCode) : null;
  }

  async createOrder(c: Credentials, o: PushOrder): Promise<PushResult> {
    const tag = `op-${o.ref}`;
    // A retry after a timeout may find the order already made: look for our tag first.
    const found = (await this.gql(c, `query($q: String) { orders(first: 1, query: $q) { nodes { id } } }`, { q: `tag:'${tag}'` })) as {
      orders: { nodes: { id: string }[] };
    };
    if (found.orders.nodes[0]) return { ok: true, externalId: found.orders.nodes[0].id };

    const { first, last } = splitName(o.customer.name);
    const money = (amount: number) => ({ shopMoney: { amount: String(amount), currencyCode: o.currency } });
    const d = (await this.gql(
      c,
      `mutation orderCreate($order: OrderCreateOrderInput!, $options: OrderCreateOptionsInput) {
        orderCreate(order: $order, options: $options) { userErrors { field message } order { id name } }
      }`,
      {
        order: {
          currency: o.currency,
          phone: o.customer.phone,
          financialStatus: "PENDING",
          lineItems: o.lines.map((l) =>
            l.custom
              ? { title: l.title, quantity: l.qty, priceSet: money(l.unitPrice), requiresShipping: false }
              : { variantId: l.variant.id, quantity: l.qty, priceSet: money(l.unitPrice) },
          ),
          shippingAddress: {
            firstName: first,
            lastName: last,
            address1: o.customer.address,
            address2: o.customer.nationalAddress,
            city: o.customer.city,
            countryCode: o.customer.country ?? "SA",
            phone: o.customer.phone,
          },
          shippingLines: o.shipping > 0 ? [{ title: "Delivery", priceSet: money(o.shipping) }] : [],
          note: o.note,
          tags: ["cod", "one-product-store", tag],
        },
        options: { sendReceipt: false, sendFulfillmentReceipt: false },
      },
    )) as { orderCreate: { userErrors: { field: string[] | null; message: string }[]; order: { id: string; name: string } | null } };
    const errs = d.orderCreate.userErrors;
    if (errs.length || !d.orderCreate.order) {
      return { ok: false, error: errs.map((e) => e.message).join("; ").slice(0, 300) || "order_not_created", retryable: false };
    }
    return { ok: true, externalId: d.orderCreate.order.id };
  }
}
