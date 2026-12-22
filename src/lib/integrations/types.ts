import type { IntegrationSettings, Platform } from "@/lib/db/schema";

/** A product as every platform adapter returns it. Prices are major units. */
export type ExternalProduct = {
  id: string;
  title: string;
  /** Plain text (HTML stripped). */
  description: string;
  price: number;
  compareAtPrice?: number;
  currency: string;
  images: string[];
  variants: ExternalVariant[];
};

export type ExternalVariant = { id: string; title: string; sku?: string; price?: number };

export type ProductPage = { products: ExternalProduct[]; nextCursor?: string };

/** What a connection holds once tokens are unsealed. */
export type Credentials = {
  shop: string;
  accessToken: string;
  /** Zid's second token. */
  extraToken?: string;
  settings: IntegrationSettings;
};

export type TokenSet = {
  accessToken: string;
  refreshToken?: string;
  extraToken?: string;
  /** Absolute expiry; undefined = doesn't expire. */
  expiresAt?: Date;
  scope?: string;
};

export type Connected = TokenSet & { shop: string; shopName: string };

/** A COD order as it is pushed to the platform. Money in major units, already final. */
export type PushOrder = {
  ref: string;
  currency: string;
  customer: { name: string; phone: string; city: string; address: string; country?: string; /** Saudi short national address. */ nationalAddress?: string };
  lines: PushLine[];
  shipping: number;
  total: number;
  note: string;
};

/**
 * One order line. `custom` lines (the order-bump add-on) have no platform
 * product: Shopify gets a custom line item; Salla and Zid get it in the note.
 */
export type PushLine = {
  variant: { id: string; sku?: string; title?: string };
  productId: string;
  qty: number;
  /** Price per unit, major units, after discounts. */
  unitPrice: number;
  title: string;
  custom?: boolean;
};

export type PushResult =
  | { ok: true; externalId: string }
  | { ok: false; error: string; needsSetup?: boolean; retryable: boolean };

export interface PlatformAdapter {
  readonly platform: Platform;
  readonly mode: "live" | "sandbox";
  /** Where to send the merchant to approve the app. `shop` is required for Shopify only. */
  authorizeUrl(p: { state: string; redirectUri: string; shop?: string }): string;
  /** Exchange the callback's code for tokens. Shopify's callback is HMAC-checked by the route first. */
  exchangeCode(p: { code: string; redirectUri: string; shop?: string }): Promise<Connected>;
  refresh?(c: Credentials & { refreshToken: string }): Promise<TokenSet>;
  listProducts(c: Credentials, p: { query?: string; cursor?: string }): Promise<ProductPage>;
  getProduct(c: Credentials, id: string): Promise<ExternalProduct | null>;
  createOrder(c: Credentials, o: PushOrder): Promise<PushResult>;
}

export class PlatformError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly retryable = status === 0 || status === 429 || status >= 500,
  ) {
    super(message);
  }
}

export function stripHtml(html: string | null | undefined): string {
  return (html ?? "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/h\d>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim()
    .slice(0, 8000);
}

/** Split "Sara Ahmed Ali" into first and last for platforms that want both. */
export function splitName(name: string): { first: string; last: string } {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return { first: parts[0], last: parts[0] };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}

/** One fetch for every live adapter: JSON, 15s timeout, no redirects to other hosts. */
export async function platformFetch(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<unknown> {
  const { timeoutMs = 15_000, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(url, { ...rest, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new PlatformError(e instanceof Error ? e.message : "network_error");
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg = errorMessage(body) ?? `HTTP ${res.status}`;
    throw new PlatformError(msg.slice(0, 300), res.status);
  }
  return body;
}

function errorMessage(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const b = body as Record<string, unknown>;
  for (const k of ["error_description", "message", "error", "errors"]) {
    const v = b[k];
    if (typeof v === "string") return v;
    if (v && typeof v === "object") {
      const m = (v as Record<string, unknown>).message;
      if (typeof m === "string") return m;
      return JSON.stringify(v).slice(0, 300);
    }
  }
  return undefined;
}
