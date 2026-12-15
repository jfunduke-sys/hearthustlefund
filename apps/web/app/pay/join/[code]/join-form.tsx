"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BRAND, MIN_DONATION_DOLLARS } from "@/lib/brand";
import { joinPaymentCampaignAndCreatePayLink } from "@/app/actions/payment-campaign-participants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  joinCode: string;
  error: string | null;
  campaignTitle: string | null;
  organizationName: string | null;
  programName: string | null;
};

export default function JoinPaymentCampaignForm({
  joinCode,
  error: initialError,
  campaignTitle,
  organizationName,
  programName,
}: Props) {
  const router = useRouter();
  const [studentName, setStudentName] = useState("");
  const [amount, setAmount] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const closed = Boolean(initialError) || !campaignTitle;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (closed) return;
    setLoading(true);
    try {
      const res = await joinPaymentCampaignAndCreatePayLink({
        joinCode,
        studentName,
        amount: Number(amount),
        email: email.trim() || null,
        phone: phone.trim() || null,
      });
      router.push(`/pay/${encodeURIComponent(res.token)}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not join.");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-4">
          <Link href="/" className="text-sm text-hh-primary">
            ← {BRAND.name}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-lg space-y-5 px-4 py-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
          Program payment — not a donation
        </p>
        <h1 className="text-2xl font-extrabold text-hh-dark">
          {campaignTitle ?? "Join campaign"}
        </h1>
        {organizationName ? (
          <p className="text-slate-600">
            {programName ? `${programName} · ` : ""}
            {organizationName}
          </p>
        ) : null}
        <p className="text-xs text-slate-500">Powered by {BRAND.name}</p>

        {closed ? (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700">
            {error ?? "This join link is not available."}
          </p>
        ) : (
          <form
            onSubmit={(e) => void onSubmit(e)}
            className="space-y-4 rounded-xl border bg-white p-5"
          >
            <p className="text-sm text-slate-600">
              Enter the student name and amount due. You&apos;ll get a personal
              pay link credited to this campaign.
            </p>
            <div>
              <Label htmlFor="studentName">Student name</Label>
              <Input
                id="studentName"
                className="mt-1"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                required
                autoComplete="name"
              />
            </div>
            <div>
              <Label htmlFor="amount">Amount due ($)</Label>
              <div className="relative mt-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
                  $
                </span>
                <Input
                  id="amount"
                  className="pl-7"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) =>
                    setAmount(e.target.value.replace(/[^0-9.]/g, ""))
                  }
                  placeholder={String(MIN_DONATION_DOLLARS)}
                  required
                />
              </div>
            </div>
            <div>
              <Label htmlFor="email">Email (optional)</Label>
              <Input
                id="email"
                type="email"
                className="mt-1"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="phone">Mobile phone (optional)</Label>
              <Input
                id="phone"
                className="mt-1"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(555) 123-4567"
              />
            </div>
            {error ? (
              <p className="text-sm text-red-600" role="alert">
                {error}
              </p>
            ) : null}
            <Button
              type="submit"
              className="w-full bg-hh-primary text-white hover:bg-hh-primary/90"
              disabled={loading}
            >
              {loading ? "Creating pay link…" : "Create my pay link"}
            </Button>
          </form>
        )}
      </main>
    </div>
  );
}
