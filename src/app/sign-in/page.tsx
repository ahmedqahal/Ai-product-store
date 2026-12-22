import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { SignInForm } from "@/components/auth/SignInForm";
import { phoneSignInAvailable } from "@/lib/auth/phone-available";

export const metadata: Metadata = { title: "Sign in" };

async function SignIn() {
  await connection(); // read the OTP config at request time, not at build
  return <SignInForm phoneEnabled={phoneSignInAvailable()} />;
}

export default function SignInPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-zinc-50" />}>
      <SignIn />
    </Suspense>
  );
}
