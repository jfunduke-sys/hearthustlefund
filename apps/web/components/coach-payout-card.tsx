"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PayoutMethod } from "@heart-and-hustle/shared";
import {
  refreshFundraiserConnectStatus,
  requestFundraiserPayout,
  startFundraiserConnectOnboarding,
} from "@/app/actions/fundraiser-payouts";
import { PayoutChooser } from "@/components/payout-chooser";
import { Button } from "@/components/ui/button";
import { redirectToStripeConnect } from "@/lib/connect-onboarding";

export function CoachPayoutCard({
  fundraiserId,
  available,
  campaignTotal,
  connectReady,
  hasConnectAccount,
  payoutAllowed,
}: {
  fundraiserId: string;
  available: number;
  campaignTotal: number;
  connectReady: boolean;
  hasConnectAccount: boolean;
  payoutAllowed: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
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

  if (available <= 0 && campaignTotal <= 0) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-semibold text-hh-dark">Payout</h3>
          <p className="mt-1 text-sm text-slate-600">
            Available{" "}
            <span className="font-semibold tabular-nums text-hh-dark">
              ${available.toFixed(2)}
            </span>
            {campaignTotal > 0 ? (
              <span className="text-slate-500">
                {" "}
                · raised ${campaignTotal.toFixed(2)}
              </span>
            ) : null}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Check (2–3 days, no fee) or bank transfer (fee taken from payout).
          </p>
        </div>
        {available > 0 && payoutAllowed ? (
          <Button disabled={pending} onClick={() => setOpen(true)}>
            Get Payout
          </Button>
        ) : available > 0 ? (
          <p className="text-sm text-slate-500">Payout opens after the fundraiser ends.</p>
        ) : (
          <p className="text-sm text-slate-500">Nothing left to payout.</p>
        )}
      </div>
      {!connectReady ? (
        <div className="mt-3">
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              run(async () =>
                redirectToStripeConnect(() =>
                  startFundraiserConnectOnboarding(fundraiserId)
                )
              )
            }
          >
            {hasConnectAccount
              ? "Continue bank setup"
              : "Optional: set up bank transfer"}
          </Button>
          {hasConnectAccount ? (
            <Button
              size="sm"
              variant="secondary"
              className="ml-2"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const res = await refreshFundraiserConnectStatus(fundraiserId);
                  return res.ok && res.payoutsEnabled
                    ? "Bank Transfer enabled."
                    : "Finish Stripe onboarding if still off.";
                })
              }
            >
              Refresh Status
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="mt-2 text-sm text-emerald-700">Bank Transfer ready.</p>
      )}
      {err ? <p className="mt-2 text-sm text-red-600">{err}</p> : null}
      {msg ? <p className="mt-2 text-sm text-emerald-700">{msg}</p> : null}

      <PayoutChooser
        open={open}
        onOpenChange={setOpen}
        grossAmount={available}
        connectReady={connectReady}
        pending={pending}
        error={open ? err : null}
        onSetupConnect={() =>
          run(async () =>
            redirectToStripeConnect(() =>
              startFundraiserConnectOnboarding(fundraiserId)
            )
          )
        }
        onChoose={(method: PayoutMethod) => {
          setOpen(false);
          run(async () => {
            const res = await requestFundraiserPayout({
              fundraiserId,
              method,
            });
            if (res.method === "check") {
              return `Check requested for $${res.netAmount.toFixed(2)}. We’ll mail it in 2–3 business days.`;
            }
            return `Sent $${res.netAmount.toFixed(2)} to your bank (fee $${res.feeAmount.toFixed(2)}).`;
          });
        }}
      />
    </div>
  );
}
