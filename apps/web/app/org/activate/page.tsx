import { Suspense } from "react";
import ActivatePaymentAccountClient from "./activate-client";

export default function ActivatePaymentAccountPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-slate-600">
          Loading…
        </div>
      }
    >
      <ActivatePaymentAccountClient />
    </Suspense>
  );
}
