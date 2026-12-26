"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  refreshPaymentAccountConnectStatus,
  startPaymentAccountConnectOnboarding,
} from "@/app/actions/payment-campaigns";
import { Button } from "@/components/ui/button";
import { redirectToStripeConnect } from "@/lib/connect-onboarding";

export default function OrgPayoutsClient({
  paymentAccountId,
  schoolName,
  teamName,
  isAdmin,
  connect,
}: {
  paymentAccountId: string;
  schoolName: string;
  teamName: string;
  isAdmin: boolean;
  connect: {
    accountId: string | null;
    payoutsEnabled: boolean;
    detailsSubmitted: boolean;
  };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  function run(fn: () => Promise<string>) {
    setErr(null);
    setMsg(null);
    start(async () => {
      try {
        setMsg(await fn());
        router.refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Something went wrong.");
      }
    });
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-hh-dark text-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
              Account
            </p>
            <h1 className="text-2xl font-extrabold">Payouts</h1>
            <p className="mt-1 text-sm text-white/80">
              {teamName} · {schoolName}
            </p>
          </div>
          <Link
            href="/organizer"
            className="rounded-md border border-white/20 px-3 py-2 text-sm hover:bg-white/10"
          >
            ← Organizer Home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
        <section className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold text-hh-dark">How payouts work</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
            <li>
              Collect money on a payment campaign or event. Fundraising payouts
              are separate and stay on the fundraiser dashboard.
            </li>
            <li>
              Open that campaign or event and choose Get Payout when you have a
              current net balance.
            </li>
            <li>
              Choose Check, or Bank Transfer if Stripe bank setup is complete.
              If bank transfer is not ready, click Set up Stripe and finish
              connecting the bank account.
            </li>
            <li>
              Each campaign or event pays out its own current net only. It does
              not pull money from other campaigns.
            </li>
          </ol>
          <p className="mt-3 text-sm text-slate-600">
            Step-by-step help is on the{" "}
            <Link
              href="/organizer/tutorials#payouts"
              className="font-medium text-hh-primary underline"
            >
              Tutorials
            </Link>{" "}
            page.
          </p>
        </section>

        <section className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold text-hh-dark">Bank transfer setup</h2>
          <p className="mt-1 text-sm text-slate-600">
            Set up bank transfer once if you want electronic payouts. Check
            payouts work without it.
          </p>
          <p className="mt-3 text-sm">
            Status:{" "}
            <span className="font-semibold">
              {connect.payoutsEnabled
                ? "Bank transfer is ready"
                : connect.accountId
                  ? "Stripe setup started — finish onboarding"
                  : "Bank transfer is not set up"}
            </span>
          </p>
          {isAdmin ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {!connect.payoutsEnabled ? (
                <Button
                  className="bg-hh-primary text-white"
                  disabled={pending}
                  onClick={() =>
                    run(async () =>
                      redirectToStripeConnect(() =>
                        startPaymentAccountConnectOnboarding(paymentAccountId)
                      )
                    )
                  }
                >
                  {connect.accountId
                    ? "Continue Stripe setup"
                    : "Set up bank transfer"}
                </Button>
              ) : null}
              {connect.accountId ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      const res =
                        await refreshPaymentAccountConnectStatus(
                          paymentAccountId
                        );
                      return res.ok && res.payoutsEnabled
                        ? "Bank Transfer enabled."
                        : "Stripe status refreshed. Finish onboarding if still off.";
                    })
                  }
                >
                  Refresh Status
                </Button>
              ) : null}
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-600">
              Only the account admin can set up bank transfer.
            </p>
          )}
          {err ? <p className="mt-3 text-sm text-red-600">{err}</p> : null}
          {msg ? <p className="mt-3 text-sm text-emerald-700">{msg}</p> : null}
        </section>
      </main>
    </div>
  );
}
