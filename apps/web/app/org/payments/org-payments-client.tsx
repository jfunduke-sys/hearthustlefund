"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  formatShortUsDate,
  programPaymentCardFeeDescription,
  type PaymentAccountMemberRole,
  type PaymentCampaignStatus,
  type PayoutMethod,
} from "@heart-and-hustle/shared";
import {
  closePaymentCampaign,
  createPaymentCampaign,
  reopenPaymentCampaign,
  requestCampaignPayout,
  startPaymentAccountConnectOnboarding,
  refreshPaymentAccountConnectStatus,
} from "@/app/actions/payment-campaigns";
import { PayoutChooser } from "@/components/payout-chooser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";

type CampaignRow = {
  id: string;
  title: string;
  description: string | null;
  status: PaymentCampaignStatus;
  startDate: string | null;
  endDate: string | null;
  campaignTotal: number;
  netBalance: number;
  lastPayoutAmount: number | null;
  lastPayoutAt: string | null;
  closedAt: string | null;
  joinCode: string | null;
  coOrganizers: { email: string | null }[];
  pendingInvites: { email: string }[];
  latestPayLinkToken: string | null;
};

export default function OrgPaymentsClient({
  paymentAccountId,
  schoolName,
  teamName,
  appBase,
  brand,
  role,
  campaigns,
  connect,
}: {
  paymentAccountId: string;
  schoolName: string;
  teamName: string;
  appBase: string;
  brand: string;
  role: PaymentAccountMemberRole;
  campaigns: CampaignRow[];
  connect: {
    accountId: string | null;
    payoutsEnabled: boolean;
    detailsSubmitted: boolean;
  };
}) {
  const router = useRouter();
  const isAdmin = role === "owner";
  const showPayoutSetup = isAdmin && !connect.payoutsEnabled;
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newStartDate, setNewStartDate] = useState("");
  const [newEndDate, setNewEndDate] = useState("");
  const [newCoEmail, setNewCoEmail] = useState("");
  const [newPayerCoversEpf, setNewPayerCoversEpf] = useState(true);
  const [payoutFor, setPayoutFor] = useState<CampaignRow | null>(null);

  function payUrl(token: string) {
    return `${appBase}/pay/${encodeURIComponent(token)}`;
  }

  function campaignHref(id: string) {
    return `/org/payments/c/${encodeURIComponent(id)}`;
  }

  function run(fn: () => Promise<string>) {
    setErr(null);
    setMsg(null);
    start(async () => {
      try {
        setMsg(await fn());
      } catch (e) {
        const raw = e instanceof Error ? e.message : "Something went wrong.";
        setErr(
          raw.includes("Server Components render") || raw.includes("digest")
            ? "Something went wrong. Check that Supabase migrations for payment campaigns are applied, then try again."
            : raw
        );
      }
    });
  }

  async function copyPayLink(token: string) {
    const url = payUrl(token);
    await navigator.clipboard.writeText(url).catch(() => undefined);
    return `Pay link copied: ${url}`;
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-hh-dark text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
              Payment collection
            </p>
            <h1 className="text-2xl font-extrabold">
              {teamName} · {schoolName}
            </h1>
            <p className="mt-1 text-xs text-white/70">
              Not fundraising. {brand} does not collect sales tax. Card fee:{" "}
              {programPaymentCardFeeDescription()}.
            </p>
          </div>
          <Link
            href="/organizer"
            className="rounded-md border border-white/20 px-3 py-2 text-sm hover:bg-white/10"
          >
            ← Organizer home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
        {showPayoutSetup ? (
          <section className="rounded-xl border bg-white p-5">
            <h2 className="font-semibold text-hh-dark">Payouts</h2>
            <p className="mt-1 text-sm text-slate-600">
              Set up bank transfer once if you want electronic payouts. Check
              payouts work without it. Each campaign pays out its own current
              net only — not other campaigns, and not fundraising.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const res =
                      await startPaymentAccountConnectOnboarding(
                        paymentAccountId
                      );
                    window.location.assign(res.url);
                    return "Redirecting to Stripe…";
                  })
                }
              >
                {connect.accountId
                  ? "Continue Stripe setup"
                  : "Set up bank transfer"}
              </Button>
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
                        ? "Bank transfer enabled."
                        : "Stripe status refreshed. Finish onboarding if still off.";
                    })
                  }
                >
                  Refresh status
                </Button>
              ) : null}
            </div>
          </section>
        ) : null}

        <section className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold text-hh-dark">Current Campaigns</h2>
          <p className="mt-1 text-sm text-slate-600">
            {isAdmin
              ? "Open a campaign to see payments by student and payer, share the join link, or create a single-payee link."
              : "Open a campaign shared with you to see payments and create payment links."}
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">Campaign</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Dates</th>
                  <th className="px-2 py-2">Co-organizers</th>
                  <th className="px-2 py-2">Pay link</th>
                  <th className="px-2 py-2">Campaign total</th>
                  <th className="px-2 py-2">Current net</th>
                  <th className="px-2 py-2">Last payout</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {campaigns.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-2 py-6 text-slate-500">
                      {isAdmin
                        ? "No campaigns yet. Create one below."
                        : "No campaigns have been shared with you yet."}
                    </td>
                  </tr>
                ) : (
                  campaigns.map((c) => {
                    const coLabels = [
                      ...c.coOrganizers.map((m) => m.email).filter(Boolean),
                      ...c.pendingInvites.map((i) => `${i.email} (pending)`),
                    ];
                    return (
                      <tr key={c.id} className="border-t">
                        <td className="px-2 py-2">
                          <Link
                            href={campaignHref(c.id)}
                            className="font-medium text-hh-primary underline"
                          >
                            {c.title}
                          </Link>
                        </td>
                        <td className="px-2 py-2 capitalize">{c.status}</td>
                        <td className="px-2 py-2 text-xs text-slate-600">
                          {c.startDate || c.endDate
                            ? `${formatShortUsDate(c.startDate)} → ${formatShortUsDate(c.endDate)}`
                            : "—"}
                        </td>
                        <td className="px-2 py-2 text-xs text-slate-600">
                          {isAdmin ? (
                            <span>
                              Account admin
                              {coLabels.length > 0
                                ? `; ${coLabels.join(", ")}`
                                : ""}
                            </span>
                          ) : coLabels.length > 0 ? (
                            coLabels.join(", ")
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-2 py-2">
                          {c.status === "open" ? (
                            <div className="flex flex-wrap gap-2">
                              {c.latestPayLinkToken ? (
                                <>
                                  <button
                                    type="button"
                                    className="text-hh-primary underline"
                                    disabled={pending}
                                    onClick={() =>
                                      run(() =>
                                        copyPayLink(c.latestPayLinkToken!)
                                      )
                                    }
                                  >
                                    Copy
                                  </button>
                                  <a
                                    className="text-hh-primary underline"
                                    href={payUrl(c.latestPayLinkToken)}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    Open
                                  </a>
                                </>
                              ) : (
                                <Link
                                  href={campaignHref(c.id)}
                                  className="text-hh-primary underline"
                                >
                                  Open
                                </Link>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-2 py-2 tabular-nums">
                          ${c.campaignTotal.toFixed(2)}
                        </td>
                        <td className="px-2 py-2 tabular-nums">
                          {c.status === "closed" && c.netBalance <= 0
                            ? "—"
                            : `$${c.netBalance.toFixed(2)}`}
                        </td>
                        <td className="px-2 py-2 tabular-nums text-xs">
                          {c.lastPayoutAmount != null
                            ? `$${c.lastPayoutAmount.toFixed(2)}`
                            : "—"}
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex flex-wrap gap-2">
                            {isAdmin && c.netBalance > 0 ? (
                              <button
                                type="button"
                                className="text-hh-primary underline"
                                disabled={pending}
                                onClick={() => setPayoutFor(c)}
                              >
                                Get payout
                              </button>
                            ) : null}
                            {isAdmin && c.status === "open" ? (
                              <button
                                type="button"
                                className="text-slate-600 underline"
                                disabled={pending}
                                onClick={() =>
                                  run(async () => {
                                    await closePaymentCampaign({
                                      paymentAccountId,
                                      campaignId: c.id,
                                    });
                                    return "Campaign closed.";
                                  })
                                }
                              >
                                Close
                              </button>
                            ) : null}
                            {isAdmin && c.status === "closed" ? (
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
                                    return "Campaign reopened.";
                                  })
                                }
                              >
                                Reopen
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {isAdmin ? (
          <section className="rounded-xl border bg-white p-5">
            <h2 className="font-semibold text-hh-dark">Create a Campaign</h2>
            <p className="mt-1 text-sm text-slate-600">
              One per purpose (field trip, dues, banquet). Built for multiple
              students/payees. Optionally invite a coach as co-organizer for this
              campaign only.
            </p>
            <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto]">
              <div>
                <Label>Campaign name</Label>
                <Input
                  className="mt-1"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Spring field trip"
                />
              </div>
              <Button
                className="sm:mt-6"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const res = await createPaymentCampaign({
                      paymentAccountId,
                      title: newTitle,
                      description: newDesc,
                      startDate: newStartDate || null,
                      endDate: newEndDate || null,
                      payerCoversEpf: newPayerCoversEpf,
                      coOrganizerEmail: newCoEmail || null,
                    });
                    setNewTitle("");
                    setNewDesc("");
                    setNewStartDate("");
                    setNewEndDate("");
                    setNewCoEmail("");
                    setNewPayerCoversEpf(true);
                    if (res.inviteUrl) {
                      await navigator.clipboard
                        .writeText(res.inviteUrl)
                        .catch(() => undefined);
                    }
                    router.push(campaignHref(res.id));
                    if (res.inviteUrl) {
                      if (res.emailSent) {
                        return "Campaign created. Co-organizer invite emailed.";
                      }
                      if (res.emailSkipped) {
                        return `Campaign created. Invite email not configured — link copied.`;
                      }
                      return `Campaign created. Invite link copied.`;
                    }
                    return "Campaign created.";
                  })
                }
              >
                Create campaign
              </Button>
            </div>
            <div className="mt-2">
              <Label>Description (optional)</Label>
              <Input
                className="mt-1"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div>
                <Label>Start date (optional)</Label>
                <Input
                  className="mt-1"
                  type="date"
                  value={newStartDate}
                  onChange={(e) => setNewStartDate(e.target.value)}
                />
                <p className="mt-1 text-xs text-slate-500">
                  Opens 12:01am Central on this date.
                </p>
              </div>
              <div>
                <Label>End date (optional)</Label>
                <Input
                  className="mt-1"
                  type="date"
                  value={newEndDate}
                  onChange={(e) => setNewEndDate(e.target.value)}
                />
                <p className="mt-1 text-xs text-slate-500">
                  Closes 11:59pm Central on this date.
                </p>
              </div>
            </div>
            <div className="mt-3">
              <Label>Co-organizer email (optional)</Label>
              <Input
                className="mt-1"
                type="email"
                value={newCoEmail}
                onChange={(e) => setNewCoEmail(e.target.value)}
                placeholder="coach@school.edu"
              />
            </div>
            <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
              <Checkbox
                checked={!newPayerCoversEpf}
                onCheckedChange={(v) => setNewPayerCoversEpf(v !== true)}
                className="mt-0.5"
              />
              <span>
                Deduct the Electronic Payment Fee from the amount due
                (otherwise the payer pays the fee on top at checkout —
                recommended default).
              </span>
            </label>
          </section>
        ) : null}

        {err ? <p className="text-sm text-red-600">{err}</p> : null}
        {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}
      </main>

      <PayoutChooser
        open={payoutFor != null}
        onOpenChange={(open) => {
          if (!open) setPayoutFor(null);
        }}
        grossAmount={payoutFor?.netBalance ?? 0}
        title={
          payoutFor ? `Get payout · ${payoutFor.title}` : "Get payout"
        }
        connectReady={connect.payoutsEnabled}
        pending={pending}
        onSetupConnect={() =>
          run(async () => {
            const res =
              await startPaymentAccountConnectOnboarding(paymentAccountId);
            window.location.assign(res.url);
            return "Redirecting to Stripe…";
          })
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
