import "server-only";
import { randomBytes } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import { and, eq, isNotNull } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { domains, stores, type StoreRow } from "@/lib/db/schema";
import { appHosts } from "./hosts";

/**
 * Store addresses beyond /s/<slug>:
 *  - subdomain:     <sub>.<STORE_ROOT_DOMAIN>   (needs a wildcard DNS record on the app host)
 *  - custom domain: shop.example.com            (merchant adds a CNAME + a TXT proof)
 * Only verified domains are served. TLS for each host is the hosting
 * platform's job (e.g. add the domain in Railway).
 */

export const VERIFY_PREFIX = "_oneproduct-verify";
const HOST = /^(?=.{4,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/;
export const SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/;
const RESERVED_SUBS = new Set(["www", "app", "api", "admin", "mail", "dashboard", "static", "cdn", "assets"]);

export function normalizeDomain(raw: string): string | null {
  const d = raw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, "").replace(/\.$/, "");
  return HOST.test(d) ? d : null;
}

export function rootDomain(): string | null {
  const r = process.env.STORE_ROOT_DOMAIN?.trim().toLowerCase();
  return r && HOST.test(r) ? r : null;
}

/** Where merchants point their CNAME. */
export function cnameTarget(): string | null {
  return process.env.CUSTOM_DOMAIN_TARGET?.trim() || appHosts()[0] || null;
}

export function validSubdomain(sub: string): boolean {
  return SUBDOMAIN.test(sub) && !RESERVED_SUBS.has(sub);
}

export function setSubdomain(db: Db, storeId: string, sub: string | null): { ok: true } | { error: "invalid" | "taken" } {
  if (sub !== null && !validSubdomain(sub)) return { error: "invalid" };
  if (sub) {
    const other = db.select({ id: stores.id }).from(stores).where(eq(stores.subdomain, sub)).get();
    if (other && other.id !== storeId) return { error: "taken" };
  }
  db.update(stores).set({ subdomain: sub }).where(eq(stores.id, storeId)).run();
  return { ok: true };
}

export function listDomains(db: Db, storeId: string) {
  return db.select().from(domains).where(eq(domains.storeId, storeId)).all();
}

export function addDomain(db: Db, storeId: string, raw: string): { domain: string; token: string } | { error: "invalid" | "taken" | "app_host" } {
  const domain = normalizeDomain(raw);
  if (!domain) return { error: "invalid" };
  const root = rootDomain();
  if (appHosts().includes(domain) || (root && (domain === root || domain.endsWith(`.${root}`)))) return { error: "app_host" };
  const existing = db.select().from(domains).where(eq(domains.domain, domain)).get();
  if (existing && existing.storeId !== storeId) return { error: "taken" };
  if (existing) return { domain, token: existing.token };
  const token = `op-${randomBytes(12).toString("hex")}`;
  db.insert(domains).values({ domain, storeId, token }).run();
  return { domain, token };
}

export function removeDomain(db: Db, storeId: string, domain: string): boolean {
  return db.delete(domains).where(and(eq(domains.domain, domain), eq(domains.storeId, storeId))).run().changes > 0;
}

export type TxtResolver = (name: string) => Promise<string[][]>;

/** Look for the TXT proof at _oneproduct-verify.<domain>. */
export async function verifyDomain(db: Db, storeId: string, domain: string, resolve: TxtResolver = resolveTxt, now = new Date()) {
  const row = db.select().from(domains).where(and(eq(domains.domain, domain), eq(domains.storeId, storeId))).get();
  if (!row) return { error: "not_found" as const };
  let found = false;
  let checkError: string | null = null;
  try {
    const records = await resolve(`${VERIFY_PREFIX}.${domain}`);
    found = records.some((parts) => parts.join("").trim() === row.token);
    if (!found) checkError = "token_not_found";
  } catch (e) {
    checkError = (e as { code?: string }).code ?? "dns_error";
  }
  const updated = db
    .update(domains)
    .set({ verifiedAt: found ? row.verifiedAt ?? now : null, lastCheckAt: now, lastCheckError: checkError })
    .where(eq(domains.domain, domain))
    .returning()
    .get();
  return { domain: updated };
}

/** Which published store a request host serves, if any. */
export function storeForHost(db: Db, host: string): StoreRow | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  const root = rootDomain();
  let store: StoreRow | undefined;
  if (root && h.endsWith(`.${root}`)) {
    const sub = h.slice(0, -(root.length + 1));
    store = db.select().from(stores).where(eq(stores.subdomain, sub)).get();
  } else {
    const d = db.select().from(domains).where(and(eq(domains.domain, h), isNotNull(domains.verifiedAt))).get();
    if (d) store = db.select().from(stores).where(eq(stores.id, d.storeId)).get();
  }
  return store?.published ? store : null;
}
