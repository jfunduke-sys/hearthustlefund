"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BRAND } from "@/lib/brand";
import { joinPaymentCampaignAndCreatePayLink } from "@/app/actions/payment-campaign-participants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppStoreLinks } from "@/components/app-store-links";

type Props = {
  joinCode: string;
  error: string | null;
  campaignTitle: string | null;
  organizationName: string | null;
  programName: string | null;
  amountDue: number | null;
  kind?: "payment" | "event";
  doublePrice?: number | null;
  studentPassOffered?: boolean;
};

export default function JoinPaymentCampaignForm({
  joinCode,
  error: initialError,
  campaignTitle,
  organizationName,
  programName,
  amountDue,
  kind = "payment",
  doublePrice = null,
  studentPassOffered = false,
}: Props) {
  const router = useRouter();
  const [studentName, setStudentName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const closed = Boolean(initialError) || !campaignTitle || amountDue == null;
  const freeEvent = kind === "event" && amountDue === 0;
  const paidEvent = kind === "event" && amountDue != null && amountDue > 0;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (closed) return;
    setLoading(true);
    try {
      const res = await joinPaymentCampaignAndCreatePayLink({
        joinCode,
        studentName,
        email: email.trim() || null,
        phone: phone.trim() || null,
      });
      const tokenPath = `/pay/${encodeURIComponent(res.token)}`;
      // Paid events go straight to checkout so joining is not mistaken for a ticket.
      // Free events and dues still land on the share / ticket page.
      router.push(paidEvent ? tokenPath : `${tokenPath}/share`);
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
        {amountDue != null && !closed ? (
          <p className="text-lg font-semibold tabular-nums text-hh-dark">
            {freeEvent
              ? "Free event"
              : `${kind === "event" ? "Ticket price" : "Amount due"}: $${amountDue.toFixed(2)}`}
          </p>
        ) : null}
        {doublePrice != null && !closed ? (
          <p className="text-sm text-slate-700">
            Double ticket for two: ${doublePrice.toFixed(2)}. Choose Single or Double on the next page.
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
              {freeEvent
                ? "Enter the guest name to get a free ticket and a one-time admit code for the door."
                : kind === "event"
                  ? "Enter the guest name, then pay for the ticket. The one-time admit code is issued after payment."
                  : "Enter the participant name to get a personal pay link and QR code for the preset amount. Send that link to a parent or payer — payment is credited to this participant on the campaign."}
            </p>
            <div>
              <Label htmlFor="studentName">Participant name</Label>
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
              <Label>{freeEvent ? "Ticket" : "Amount due"}</Label>
              <p className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold tabular-nums text-hh-dark">
                {freeEvent ? "Free" : `$${amountDue!.toFixed(2)}`}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Set by the organizer for every participant on this campaign.
              </p>
            </div>
            {paidEvent ? (
              <p className="text-sm text-slate-600">
                You will enter an email for your ticket receipt on the next page.
              </p>
            ) : (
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
            )}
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
              {loading
                ? paidEvent
                  ? "Continuing to payment…"
                  : "Creating pay link…"
                : freeEvent
                  ? "Get Free Ticket"
                  : kind === "event"
                    ? "Continue to Payment"
                    : "Get My Link & QR"}
            </Button>
          </form>
        )}
        {studentPassOffered && !closed ? (
          <p className="text-sm text-slate-700">
            Have a Free Student Pass code?{" "}
            <Link href="/student-pass" className="text-hh-primary underline">
              Enter it here
            </Link>
          </p>
        ) : null}
        {kind === "event" ? (
          <p className="text-sm text-slate-700">
            Already have a ticket saved to your account?{" "}
            <Link href="/my/events" className="text-hh-primary underline">
              Open My Events
            </Link>
          </p>
        ) : null}
        <AppStoreLinks
          description={
            kind === "event"
              ? "Download the app to keep this event ticket with your payments and fundraising."
              : "Download the app to keep this payment with your tickets, events, and fundraising."
          }
        />
      </main>
    </div>
  );
}
