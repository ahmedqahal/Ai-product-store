import { request, type FullConfig } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

/** Create a fresh email merchant and save its session for all tests. */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const ctx = await request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
  const email = `e2e-${Date.now()}@example.test`;
  const res = await ctx.post("/api/auth/sign-up/email", { data: { email, password: "e2e-password-123", name: "E2E Merchant" } });
  if (!res.ok()) throw new Error(`sign-up failed: ${res.status()} ${await res.text()}`);
  const file = path.resolve("tests/e2e/.auth/merchant.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await ctx.storageState({ path: file });
  await ctx.dispose();
}
