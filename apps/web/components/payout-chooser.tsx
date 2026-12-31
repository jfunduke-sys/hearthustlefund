"use client";

import {
  computePayoutOptions,
  formatPayoutMethodLabel,
  type PayoutMethod,
} from "@heart-and-hustle/shared";
import { InfoTip } from "@/components/ui/info-tip";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type PayoutChooserProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Available balance (gross) for this payout. */
  grossAmount: number;
  title?: string;
  connectReady: boolean;
  pending?: boolean;
  onChoose: (method: PayoutMethod) => void;
  onSetupConnect?: () => void;
  error?: string | null;
};

/**
 * One-screen chooser: check (full amount) vs Connect (fee taken out).
 * Clicking a method button submits — no multi-step wizard.
 */
export function PayoutChooser({
  open,
  onOpenChange,
  grossAmount,
  title = "Get Payout",
  connectReady,
  pending,
  onChoose,
  onSetupConnect,
  error,
}: PayoutChooserProps) {
  const quote = computePayoutOptions(grossAmount);
  const disabled = pending || quote.grossAmount <= 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Available:{" "}
            <span className="font-semibold tabular-nums text-hh-dark">
              ${quote.grossAmount.toFixed(2)}
            </span>
            . Pick how you want it — one click.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="rounded-lg border border-slate-200 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-hh-dark">
                  {formatPayoutMethodLabel("check")}
                  <InfoTip className="ml-1.5" text="We mail a check for the full balance. No bank setup needed." />
                </p>
                <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-hh-dark">
                  ${quote.check.netAmount.toFixed(2)}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {quote.check.timingLabel}
                </p>
                <p className="text-sm text-emerald-700">{quote.check.feeLabel}</p>
              </div>
              <Button
                type="button"
                disabled={disabled}
                variant="secondary"
                onClick={() => onChoose("check")}
              >
                Request check
              </Button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-hh-dark">
                  Bank Transfer
                  <InfoTip className="ml-1.5" text="Sends the balance to your bank after a one-time Stripe setup. A small transfer fee applies." />
                </p>
                <p className="mt-0.5 text-2xl font-extrabold tabular-nums text-hh-dark">
                  ${quote.connect.netAmount.toFixed(2)}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {quote.connect.timingLabel}
                </p>
                <p className="text-sm text-slate-600">{quote.connect.feeLabel}</p>
                {!connectReady ? (
                  <p className="mt-1 text-xs text-amber-800">
                    Connect Stripe once, then use bank transfer anytime.
                  </p>
                ) : null}
              </div>
              {connectReady ? (
                <Button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChoose("connect")}
                >
                  Send to bank
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={pending}
                  variant="secondary"
                  onClick={() => onSetupConnect?.()}
                >
                  {pending ? "Opening Stripe…" : "Set up Stripe"}
                </Button>
              )}
            </div>
          </div>
        </div>
        {error ? (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
