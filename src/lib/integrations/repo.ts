import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { Db } from "@/lib/db/client";
import { integrations, type IntegrationRow, type IntegrationSettings, type Platform } from "@/lib/db/schema";
import { seal, unseal } from "./crypto";
import { getAdapter } from "./index";
import { PlatformError, type Connected, type Credentials } from "./types";

/** What the browser may see about a connection: never a token. */
export function publicIntegration(r: IntegrationRow) {
  return {
    id: r.id,
    platform: r.platform,
    mode: r.mode,
    shop: r.shop,
    shopName: r.shopName,
    status: r.status,
    settings: r.settings,
    lastError: r.lastError,
    createdAt: r.createdAt.toISOString(),
  };
}
export type PublicIntegration = ReturnType<typeof publicIntegration>;

export function listIntegrations(db: Db, merchantId: string): IntegrationRow[] {
  return db.select().from(integrations).where(eq(integrations.merchantId, merchantId)).orderBy(desc(integrations.createdAt)).all();
}

export function getOwnedIntegration(db: Db, id: string, merchantId: string): IntegrationRow | undefined {
  return db
    .select()
    .from(integrations)
    .where(and(eq(integrations.id, id), eq(integrations.merchantId, merchantId)))
    .get();
}

export function getIntegration(db: Db, id: string): IntegrationRow | undefined {
  return db.select().from(integrations).where(eq(integrations.id, id)).get();
}

/** Create or refresh a connection after OAuth. Reconnecting the same shop updates it in place. */
export function saveConnection(db: Db, merchantId: string, platform: Platform, mode: "live" | "sandbox", c: Connected): IntegrationRow {
  const values = {
    mode,
    shopName: c.shopName.slice(0, 120),
    accessToken: seal(c.accessToken),
    refreshToken: c.refreshToken ? seal(c.refreshToken) : null,
    extraToken: c.extraToken ? seal(c.extraToken) : null,
    expiresAt: c.expiresAt ?? null,
    scope: c.scope ?? null,
    status: "connected" as const,
    lastError: null,
    updatedAt: new Date(),
  };
  const existing = db
    .select()
    .from(integrations)
    .where(and(eq(integrations.merchantId, merchantId), eq(integrations.platform, platform), eq(integrations.shop, c.shop)))
    .get();
  if (existing) {
    return db.update(integrations).set(values).where(eq(integrations.id, existing.id)).returning().get();
  }
  return db
    .insert(integrations)
    .values({ id: `int_${nanoid(12)}`, merchantId, platform, shop: c.shop, ...values })
    .returning()
    .get();
}

export function updateSettings(db: Db, id: string, settings: IntegrationSettings): IntegrationRow {
  return db.update(integrations).set({ settings, updatedAt: new Date() }).where(eq(integrations.id, id)).returning().get();
}

/** Forget the tokens. Stores keep their link so a reconnect picks it up again. */
export function disconnect(db: Db, id: string): void {
  db.delete(integrations).where(eq(integrations.id, id)).run();
}

export function markStatus(db: Db, id: string, status: IntegrationRow["status"], lastError: string | null = null): void {
  db.update(integrations).set({ status, lastError, updatedAt: new Date() }).where(eq(integrations.id, id)).run();
}

const REFRESH_EARLY_MS = 5 * 60_000;
// Salla refresh tokens are single-use: two refreshes at once would revoke the connection.
const inflight = new Map<string, Promise<Credentials>>();

/**
 * Unsealed credentials for an API call, refreshing the access token first when
 * it is about to expire. Refreshes of one connection never overlap.
 */
export async function credentialsFor(db: Db, row: IntegrationRow, now = Date.now()): Promise<Credentials> {
  if (row.status !== "connected") throw new PlatformError("reconnect_required", 401, false);
  const accessToken = unseal(row.accessToken);
  if (!accessToken) {
    markStatus(db, row.id, "needs_reconnect", "token_unreadable");
    throw new PlatformError("reconnect_required", 401, false);
  }
  const creds: Credentials = { shop: row.shop, accessToken, extraToken: unseal(row.extraToken) ?? undefined, settings: row.settings };
  if (!row.expiresAt || row.expiresAt.getTime() - REFRESH_EARLY_MS > now) return creds;

  const running = inflight.get(row.id);
  if (running) return running;
  const p = (async () => {
    // Re-read: another request may have refreshed while we waited.
    const fresh = getIntegration(db, row.id);
    if (fresh && fresh.expiresAt && fresh.expiresAt.getTime() - REFRESH_EARLY_MS > now) {
      return { ...creds, accessToken: unseal(fresh.accessToken) ?? accessToken, extraToken: unseal(fresh.extraToken) ?? creds.extraToken };
    }
    const refreshToken = unseal(fresh?.refreshToken ?? row.refreshToken);
    const adapter = getAdapter(row.platform, row.mode);
    if (!refreshToken || !adapter.refresh) {
      markStatus(db, row.id, "needs_reconnect", "token_expired");
      throw new PlatformError("reconnect_required", 401, false);
    }
    try {
      const t = await adapter.refresh({ ...creds, refreshToken });
      db.update(integrations)
        .set({
          accessToken: seal(t.accessToken),
          refreshToken: t.refreshToken ? seal(t.refreshToken) : (fresh?.refreshToken ?? row.refreshToken),
          extraToken: t.extraToken ? seal(t.extraToken) : row.extraToken,
          expiresAt: t.expiresAt ?? null,
          updatedAt: new Date(),
        })
        .where(eq(integrations.id, row.id))
        .run();
      return { ...creds, accessToken: t.accessToken, extraToken: t.extraToken ?? creds.extraToken };
    } catch (e) {
      if (e instanceof PlatformError && (e.status === 400 || e.status === 401)) markStatus(db, row.id, "needs_reconnect", "refresh_failed");
      throw e;
    }
  })().finally(() => inflight.delete(row.id));
  inflight.set(row.id, p);
  return p;
}
