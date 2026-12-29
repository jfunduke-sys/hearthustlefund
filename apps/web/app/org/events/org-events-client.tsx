"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  END_EVENT_CONFIRM,
  type PaymentAccountMemberRole,
  type PayoutMethod,
} from "@heart-and-hustle/shared";
import {
  closePaymentCampaign,
  reopenPaymentCampaign,
  requestCampaignPayout,
  startPaymentAccountConnectOnboarding,
} from "@/app/actions/payment-campaigns";
import { PayoutChooser } from "@/components/payout-chooser";
import { StatusBadge } from "@/components/status-badge";
import { redirectToStripeConnect } from "@/lib/connect-onboarding";

type EventRow = {
  id: string;
  title: string;
  activityName: string | null;
  status: string;
  scheduleLabel: string;
  campaignTotal: number;
  netBalance: number;
  lastPayoutAmount: number | null;
  participantCount: number;
  coOrganizersLabel: string;
  dbStatus: "open" | "closed";
  needsPayout?: boolean;
};

export default function OrgEventsClient({
  paymentAccountId,
  schoolName,
  teamName,
  role,
  events,
  connect,
}: {
  paymentAccountId: string;
  schoolName: string;
  teamName: string;
  role: PaymentAccountMemberRole;
  events: EventRow[];
  connect: {
    payoutsEnabled: boolean;
  };
}) {
  const router = useRouter();
  const isAdmin = role === "owner";
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [payoutFor, setPayoutFor] = useState<EventRow | null>(null);

  function run(fn: () => Promise<string>) {
    setErr(null);
    setMsg(null);
    start(async () => {
      try {
        setMsg(await fn());
        router.refresh();
      } catch (e) {
        const raw = e instanceof Error ? e.message : "Something went wrong.";
        setErr(
          raw.includes("Server Components render") || raw.includes("digest")
            ? "Something went wrong. Check that Supabase migrations for events are applied, then try again."
            : raw
        );
      }
    });
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-hh-dark text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
              Events
            </p>
            <h1 className="text-2xl font-extrabold">
              {teamName} · {schoolName}
            </h1>
            <p className="mt-1 text-xs text-white/70">
              Ticketed and free events. Payment campaigns and fundraisers live
              on their own pages.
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

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
        <section className="rounded-xl border bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold text-hh-dark">Events</h2>
              <p className="mt-1 text-sm text-slate-600">
                Open is before the event. Active is during the event. Closed
                means ticket sales and joining have stopped.
              </p>
            </div>
            {isAdmin ? (
              <Link
                href="/org/events/new"
                className="inline-flex items-center rounded-md bg-hh-primary px-3 py-2 text-sm font-semibold text-white hover:bg-hh-primary/90"
              >
                Create New Event
              </Link>
            ) : null}
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">Event</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Guests</th>
                  <th className="px-2 py-2">When</th>
                  <th className="px-2 py-2">Total</th>
                  <th className="px-2 py-2">Net</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {events.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-2 py-6 text-slate-500">
                      {isAdmin
                        ? "No events yet. Create one to sell tickets or run a free event."
                        : "No events have been shared with you yet."}
                    </td>
                  </tr>
                ) : (
                  events.map((c) => (
                    <tr
                      key={c.id}
                      className={`border-t ${c.needsPayout ? "bg-amber-50" : ""}`}
                    >
                      <td className="px-2 py-2">
                        <Link
                          href={`/org/payments/c/${encodeURIComponent(c.id)}`}
                          className="font-medium text-hh-primary underline"
                        >
                          {c.title}
                        </Link>
                        {c.activityName ? (
                          <p className="mt-0.5 text-xs text-slate-500">
                            {c.activityName}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={c.status} />
                          {c.needsPayout ? (
                            <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                              Payout needed
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 py-2 tabular-nums">
                        {c.participantCount}
                      </td>
                      <td className="px-2 py-2 text-xs text-slate-600">
                        {c.scheduleLabel}
                      </td>
                      <td className="px-2 py-2 tabular-nums">
                        ${c.campaignTotal.toFixed(2)}
                      </td>
                      <td className="px-2 py-2 tabular-nums">
                        {c.dbStatus === "closed" && c.netBalance <= 0
                          ? "—"
                          : `$${c.netBalance.toFixed(2)}`}
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex flex-wrap gap-2">
                          <Link
                            href={`/org/payments/c/${encodeURIComponent(c.id)}/check-in`}
                            className="text-hh-primary underline"
                          >
                            Check in
                          </Link>
                          {isAdmin && c.netBalance > 0 ? (
                            <button
                              type="button"
                              className="text-hh-primary underline"
                              disabled={pending}
                              onClick={() => setPayoutFor(c)}
                            >
                              Get Payout
                            </button>
                          ) : null}
                          {isAdmin && c.dbStatus === "open" ? (
                            <button
                              type="button"
                              className="text-slate-600 underline"
                              disabled={pending}
                              onClick={() => {
                                if (!window.confirm(END_EVENT_CONFIRM)) return;
                                run(async () => {
                                  await closePaymentCampaign({
                                    paymentAccountId,
                                    campaignId: c.id,
                                  });
                                  return "Event ended.";
                                });
                              }}
                            >
                              End Event
                            </button>
                          ) : null}
                          {isAdmin && c.dbStatus === "closed" ? (
                            <button
                              type="button"
                              className="text-slate-600 underline"
                              disabled={pending}
                              onClick={() =>
                                run(async () => {
                                  await reopenPaymentCampaign({
                                    paymentAccountId,
                                    campaignId: c.id,
                                  });
                                  return "Event reopened.";
                                })
                              }
                            >
                              Reopen
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {err ? <p className="text-sm text-red-600">{err}</p> : null}
        {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}
      </main>

      <PayoutChooser
        open={payoutFor != null}
        onOpenChange={(open) => {
          if (!open) setPayoutFor(null);
        }}
        grossAmount={payoutFor?.netBalance ?? 0}
        title={payoutFor ? `Get Payout · ${payoutFor.title}` : "Get Payout"}
        connectReady={connect.payoutsEnabled}
        pending={pending}
        error={payoutFor ? err : null}
        onSetupConnect={() =>
          run(async () =>
            redirectToStripeConnect(() =>
              startPaymentAccountConnectOnboarding(paymentAccountId)
            )
          )
        }
        onChoose={(method: PayoutMethod) => {
          const campaign = payoutFor;
          if (!campaign) return;
          setPayoutFor(null);
          run(async () => {
            const res = await requestCampaignPayout({
              paymentAccountId,
              campaignId: campaign.id,
              method,
            });
            if (res.method === "check") {
              return `Check requested for $${res.netAmount.toFixed(2)} (“${campaign.title}”). We’ll mail it in 2–3 business days.`;
            }
            return `Sent $${res.netAmount.toFixed(2)} to your bank for “${campaign.title}” (fee $${res.feeAmount.toFixed(2)}).`;
          });
        }}
      />
    </div>
  );
}
