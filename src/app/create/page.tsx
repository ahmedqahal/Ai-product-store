import { connection } from "next/server";
import { Suspense } from "react";
import { CreateForm } from "@/components/editor/CreateForm";
import { requireMerchant } from "@/lib/auth/session";

async function Gate() {
  await connection();
  await requireMerchant("/create");
  return <CreateForm />;
}

export default function CreatePage() {
  return (
    <Suspense fallback={<div className="min-h-dvh animate-pulse bg-zinc-50" />}>
      <Gate />
    </Suspense>
  );
}
