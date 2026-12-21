import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/lib/db/client";

/** Health check for the host (Railway: Settings → Deploy → Healthcheck Path = /api/health). Says nothing about config. */
export async function GET() {
  await connection();
  try {
    getDb().get(sql`select 1`);
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
