import "server-only";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { phoneNumber } from "better-auth/plugins/phone-number";
import { eq } from "drizzle-orm";
import { getOtpSender } from "@/lib/cod-shield/otp";
import { getDb, type Db } from "@/lib/db/client";
import { account, session, stores, user, verification } from "@/lib/db/schema";
import { normalizePhone } from "@/lib/orders/phone";
import { demoCodesEnabled, rememberDemoCode } from "./demo-codes";

/** Placeholder email for phone-only accounts (Better Auth requires one). Never mailed. */
export const phoneEmail = (e164: string) => `${e164.replace(/\D/g, "")}@phone.invalid`;

function authSecret(): string {
  const s = process.env.BETTER_AUTH_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
    throw new Error("BETTER_AUTH_SECRET is required in production (32+ random characters).");
  }
  return "dev-only-insecure-secret-change-me-0000000000";
}

const scale = () => Math.max(1, Number(process.env.RATE_LIMIT_SCALE) || 1);

/**
 * Merchants who signed up before accounts existed own stores with
 * merchant_id "demo". The first account to be created takes them over.
 */
export function claimDemoStores(db: Db, userId: string): number {
  const users = db.select({ id: user.id }).from(user).limit(2).all();
  if (users.length !== 1 || users[0].id !== userId) return 0;
  return db.update(stores).set({ merchantId: userId }).where(eq(stores.merchantId, "demo")).run().changes;
}

function createAuth(db: Db) {
  return betterAuth({
    appName: "One-Product Store Builder",
    secret: authSecret(),
    baseURL: process.env.BETTER_AUTH_URL,
    database: drizzleAdapter(db, { provider: "sqlite", schema: { user, session, account, verification } }),
    emailAndPassword: { enabled: true, minPasswordLength: 8, autoSignIn: true },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    // Same client-IP rule as src/lib/guard/rate-limit.ts (header set by the hosting proxy).
    advanced: { ipAddress: { ipAddressHeaders: ["x-real-ip", "x-forwarded-for"] } },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100 * scale(),
      customRules: {
        "/sign-in/*": { window: 60, max: 10 * scale() },
        "/sign-up/*": { window: 60, max: 5 * scale() },
        "/phone-number/send-otp": { window: 600, max: 3 * scale() },
        "/phone-number/verify": { window: 600, max: 10 * scale() },
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (u) => {
            claimDemoStores(db, u.id);
          },
        },
      },
    },
    plugins: [
      phoneNumber({
        otpLength: 6,
        expiresIn: 300,
        allowedAttempts: 5,
        phoneNumberValidator: (p) => {
          const r = normalizePhone(p);
          return r.ok && r.e164 === p;
        },
        sendOTP: async ({ phoneNumber: to, code }) => {
          const sender = getOtpSender();
          if (sender.demo) {
            // Mock sender + production + no explicit demo flag: refuse rather than
            // let anyone sign in as anyone. Email sign-in still works.
            if (!demoCodesEnabled()) throw new Error("Phone sign-in needs a live OTP provider (COD_OTP_PROVIDER).");
            rememberDemoCode(to, code);
          }
          await sender.send(to, code, "sms", "ar");
        },
        signUpOnVerification: {
          getTempEmail: phoneEmail,
          getTempName: (p) => p,
        },
      }),
      nextCookies(), // must stay last
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

const g = globalThis as unknown as { __auth?: Auth };

/** Process-wide Better Auth instance bound to the app database. */
export function getAuth(): Auth {
  return (g.__auth ??= createAuth(getDb()));
}

/** For tests: an auth instance on a given database. */
export const createAuthFor = createAuth;
