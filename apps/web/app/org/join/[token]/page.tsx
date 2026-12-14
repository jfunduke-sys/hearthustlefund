"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { acceptPaymentInvite } from "@/app/actions/payment-accounts";
import { Button } from "@/components/ui/button";

export default function JoinPaymentAccountPage({
  params,
}: {
  params: { token: string };
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function join() {
    setError(null);
    setLoading(true);
    try {
      await acceptPaymentInvite(params.token);
      router.replace("/org/payments");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not join.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6 text-center">
        <h1 className="text-xl font-bold text-hh-dark">
          Join as campaign co-organizer
        </h1>
        <p className="text-sm text-slate-600">
          Sign in with the invited email, then accept. You will get access to
          that payment campaign only — not fundraising, and not every campaign
          on the account.
        </p>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <Button
          className="w-full bg-hh-primary text-white"
          disabled={loading}
          onClick={() => void join()}
        >
          {loading ? "Joining…" : "Accept invite"}
        </Button>
        <p className="text-xs text-slate-500">
          <Link
            href={`/coach/login?next=/org/join/${encodeURIComponent(params.token)}`}
            className="text-hh-primary underline"
          >
            Organizer login
          </Link>
        </p>
      </div>
    </div>
  );
}
