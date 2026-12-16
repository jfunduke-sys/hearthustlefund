"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { acceptPaymentInvite } from "@/app/actions/payment-accounts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function JoinPaymentAccountPage({
  params,
}: {
  params: { token: string };
}) {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function join() {
    setError(null);
    setLoading(true);
    try {
      const res = await acceptPaymentInvite({
        token: params.token,
        firstName,
        lastName,
      });
      const dest = res.campaignId
        ? `/org/payments/c/${encodeURIComponent(res.campaignId)}`
        : "/organizer";
      router.replace(dest);
      router.refresh();
    } catch (e) {
      const raw = e instanceof Error ? e.message : "Could not join.";
      setError(
        raw.includes("Server Components render") || raw.includes("digest")
          ? "Could not accept invite. Sign in with the invited email, confirm name columns migration ran, then try again."
          : raw
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6">
        <div className="text-center">
          <h1 className="text-xl font-bold text-hh-dark">
            Join as campaign co-organizer
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Sign in with the invited email, enter your name, then accept. You
            get access to that payment campaign only — not fundraising, and not
            every campaign on the account.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="first_name">First name</Label>
            <Input
              id="first_name"
              className="mt-1"
              autoComplete="given-name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="last_name">Last name</Label>
            <Input
              id="last_name"
              className="mt-1"
              autoComplete="family-name"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              required
            />
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Use the same email the invite was sent to. Your name is shown to the
          account admin on the organizer dashboard.
        </p>
        {error ? (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        ) : null}
        <Button
          className="w-full bg-hh-primary text-white"
          disabled={loading || !firstName.trim() || !lastName.trim()}
          onClick={() => void join()}
        >
          {loading ? "Joining…" : "Accept invite"}
        </Button>
        <p className="text-center text-xs text-slate-500">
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
