import "server-only";
import { lookup } from "node:dns/promises";
import net from "node:net";

/**
 * Pull basic product facts (title, description, image, price) from a public
 * product page via Open Graph / JSON-LD. Guarded against SSRF: http(s) only,
 * public IPs only, no redirects to private hosts, size and time capped.
 */

export type ImportedProduct = {
  title?: string;
  description?: string;
  image?: string;
  price?: number;
  currency?: string;
};

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  return v6 === "::1" || v6 === "::" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80") ||
    (v6.startsWith("::ffff:") && isPrivateIp(v6.slice(7)));
}

export async function assertPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("unsupported_protocol");
  if (url.username || url.password) throw new Error("credentials_in_url");
  const addrs = await lookup(url.hostname, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error("private_address");
  return url;
}

const MAX_BYTES = 1_500_000;

/** GET a public URL with the SSRF guards above, re-checked on every redirect. */
async function fetchCapped(raw: string, accept: string, maxBytes: number, truncate: boolean, hops = 0): Promise<{ body: Buffer; url: URL }> {
  const url = await assertPublicUrl(raw);
  const res = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
    headers: { "user-agent": "OneProductStoreBuilder/1.0 (+product import)", accept },
  });
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location");
    if (!loc || hops >= 3) throw new Error("too_many_redirects");
    return fetchCapped(new URL(loc, url).toString(), accept, maxBytes, truncate, hops + 1);
  }
  if (!res.ok || !res.body) throw new Error(`http_${res.status}`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      if (!truncate) throw new Error("too_large");
      break;
    }
    chunks.push(value);
  }
  return { body: Buffer.concat(chunks), url };
}

async function fetchHtml(raw: string): Promise<{ html: string; url: URL }> {
  const { body, url } = await fetchCapped(raw, "text/html", MAX_BYTES, true);
  return { html: new TextDecoder().decode(body), url };
}

/** Download a product image (the caller checks it really is an image). */
export async function fetchImage(raw: string, maxBytes: number): Promise<Buffer> {
  return (await fetchCapped(raw, "image/avif,image/webp,image/jpeg,image/png,*/*;q=0.5", maxBytes, false)).body;
}

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

function meta(html: string, prop: string): string | undefined {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, "i");
  const m = html.match(re) ?? html.match(re2);
  return m ? decode(m[1]) : undefined;
}

function jsonLdProduct(html: string): ImportedProduct {
  const blocks = html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi);
  for (const [, body] of blocks) {
    try {
      const data = JSON.parse(body);
      const items: unknown[] = Array.isArray(data) ? data : data["@graph"] ?? [data];
      for (const it of items as Record<string, unknown>[]) {
        const type = it["@type"];
        if (type === "Product" || (Array.isArray(type) && type.includes("Product"))) {
          const offers = (Array.isArray(it.offers) ? it.offers[0] : it.offers) as Record<string, unknown> | undefined;
          const img = Array.isArray(it.image) ? it.image[0] : it.image;
          return {
            title: typeof it.name === "string" ? it.name : undefined,
            description: typeof it.description === "string" ? it.description : undefined,
            image: typeof img === "string" ? img : undefined,
            price: offers?.price !== undefined ? Number(offers.price) || undefined : undefined,
            currency: typeof offers?.priceCurrency === "string" ? offers.priceCurrency : undefined,
          };
        }
      }
    } catch {
      /* ignore malformed JSON-LD */
    }
  }
  return {};
}

export async function importFromUrl(raw: string): Promise<ImportedProduct> {
  const { html, url } = await fetchHtml(raw);
  const ld = jsonLdProduct(html);
  const ogImage = meta(html, "og:image");
  const image = ld.image ?? ogImage;
  const priceMeta = meta(html, "product:price:amount") ?? meta(html, "og:price:amount");
  return {
    title: ld.title ?? meta(html, "og:title") ?? html.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim(),
    description: ld.description ?? meta(html, "og:description") ?? meta(html, "description"),
    image: image ? new URL(image, url).toString() : undefined,
    price: ld.price ?? (priceMeta ? Number(priceMeta) || undefined : undefined),
    currency: ld.currency ?? meta(html, "product:price:currency") ?? meta(html, "og:price:currency"),
  };
}
