import { NextResponse } from "next/server";
import type { z } from "zod";

export const json = <T>(data: T, init?: number | ResponseInit) =>
  NextResponse.json(data, typeof init === "number" ? { status: init } : init);

export const problem = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error: code, ...extra }, { status });

/** Parse a JSON body against a schema; returns a 400 response on failure. */
export async function readJson<S extends z.ZodType>(
  req: Request,
  schema: S,
  maxBytes = 64_000,
): Promise<{ ok: true; data: z.infer<S> } | { ok: false; res: Response }> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) return { ok: false, res: problem(413, "payload_too_large") };
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > maxBytes) return { ok: false, res: problem(413, "payload_too_large") };
    body = JSON.parse(text);
  } catch {
    return { ok: false, res: problem(400, "invalid_json") };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      res: problem(400, "validation_failed", {
        issues: parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message })),
      }),
    };
  }
  return { ok: true, data: parsed.data };
}
