import type { Metadata } from "next";
import { Suspense } from "react";
import { SignInForm } from "@/components/auth/SignInForm";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-zinc-50" />}>
      <SignInForm />
    </Suspense>
  );
}
