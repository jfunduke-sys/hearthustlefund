"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { activatePaymentAccount } from "@/app/actions/payment-accounts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ActivatePaymentAccountPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await activatePaymentAccount({ code });
      router.replace("/org/payments");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not activate.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <form
        onSubmit={(e) => void onSubmit(e)}
        className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6"
      >
        <h1 className="text-xl font-bold text-hh-dark">
          Activate payment collection
        </h1>
        <p className="text-sm text-slate-600">
          Sign in with the email on the request, then enter the{" "}
          <span className="font-mono">PP-</span> code. You become the account
          admin and can invite co-organizers.
        </p>
        <div>
          <Label>Setup code</Label>
          <Input
            className="mt-1"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="PP-XXXX-XXXX"
            required
          />
        </div>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <Button className="w-full bg-hh-primary text-white" disabled={loading}>
          {loading ? "Activating…" : "Activate"}
        </Button>
        <p className="text-xs text-slate-500">
          Not signed in?{" "}
          <Link
            href="/coach/login?next=/org/activate"
            className="text-hh-primary underline"
          >
            Organizer login
          </Link>
        </p>
      </form>
    </div>
  );
}
