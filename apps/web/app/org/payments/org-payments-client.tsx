"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  PROGRAM_BILL_KIND_LABEL,
  SALES_TAX_ORG_ACKNOWLEDGMENT,
  SALES_TAX_ORG_ACKNOWLEDGMENT_HEADING,
  formatShortUsDateRange,
  type PaymentAccountMemberRole,
  type PaymentCampaignStatus,
  type PayoutMethod,
  type ProgramBillKind,
  type ProgramBillStatus,
} from "@heart-and-hustle/shared";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import {
  closePaymentCampaign,
  createPaymentCampaign,
  reopenPaymentCampaign,
  requestCampaignPayout,
  startPaymentAccountConnectOnboarding,
  refreshPaymentAccountConnectStatus,
} from "@/app/actions/payment-campaigns";
import {
  cancelProgramBill,
  createStandaloneProgramBill,
} from "@/app/actions/program-bills";
import { PayoutChooser } from "@/components/payout-chooser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ToggleSwitch } from "@/components/ui/toggle-switch";

type StandaloneBillRow = {
  id: string;
  kind: ProgramBillKind;
  status: ProgramBillStatus;
  title: string;
  payerName: string | null;
  uniqueLinkToken: string;
  due: number;
  paid: number;
  statusLabel: string;
};

type CampaignRow = {
  id: string;
  title: string;
  description: string | null;
  activityName: string | null;
  status: PaymentCampaignStatus;
  startDate: string | null;
  endDate: string | null;
  campaignTotal: number;
  netBalance: number;
  lastPayoutAmount: number | null;
  lastPayoutAt: string | null;
  closedAt: string | null;
  joinCode: string | null;
  participantCount: number;
  coOrganizers: { email: string | null }[];
  pendingInvites: { email: string }[];
  latestPayLinkToken: string | null;
  kind?: "payment" | "event";
};

export default function OrgPaymentsClient({
  paymentAccountId,
  schoolName,
  teamName,
  appBase = "",
  role,
  campaigns,
  standaloneBills,
  connect,
}: {
  paymentAccountId: string;
  schoolName: string;
  teamName: string;
  appBase?: string;
  brand?: string;
  role: PaymentAccountMemberRole;
  campaigns: CampaignRow[];
  standaloneBills: StandaloneBillRow[];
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
  const [newActivityName, setNewActivityName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newAmountDue, setNewAmountDue] = useState("");
  const [newStartDate, setNewStartDate] = useState("");
  const [newEndDate, setNewEndDate] = useState("");
  const [newCoEmails, setNewCoEmails] = useState("");
  const [newPayerCoversEpf, setNewPayerCoversEpf] = useState(true);
  const [newKind, setNewKind] = useState<"payment" | "event">("payment");
  const [newFreeEvent, setNewFreeEvent] = useState(false);
  const [newMaxTickets, setNewMaxTickets] = useState("");
  const [payoutFor, setPayoutFor] = useState<CampaignRow | null>(null);
  const [taxOk, setTaxOk] = useState(false);
  const [billKind, setBillKind] =
    useState<ProgramBillKind>("payment_request");
  const [billTitle, setBillTitle] = useState("");
  const [billPayerName, setBillPayerName] = useState("");
  const [billAmount, setBillAmount] = useState("");
  const [createdStandalone, setCreatedStandalone] = useState<{
    token: string;
    title: string;
  } | null>(null);

  function payUrl(token: string) {
    const base = appBase.replace(/\/$/, "");
    return base
      ? `${base}/pay/${encodeURIComponent(token)}`
      : `/pay/${encodeURIComponent(token)}`;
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

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-hh-dark text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
              Payment Collection
            </p>
            <h1 className="text-2xl font-extrabold">
              {teamName} · {schoolName}
            </h1>
            <p className="mt-1 text-xs text-white/70">
              Payment collection — not fundraising.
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
                        ? "Bank Transfer enabled."
                        : "Stripe status refreshed. Finish onboarding if still off.";
                    })
                  }
                >
                  Refresh Status
                </Button>
              ) : null}
            </div>
          </section>
        ) : null}

        <section className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold text-hh-dark">Current Campaigns</h2>
          <p className="mt-1 text-sm text-slate-600">
            {isAdmin
              ? "Open a campaign to see participant payments, share the join link, and track who’s paid."
              : "Open a campaign shared with you to see payments and participant links."}
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">Campaign</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Participants</th>
                  <th className="px-2 py-2">Co-Organizers</th>
                  <th className="px-2 py-2">Dates</th>
                  <th className="px-2 py-2">Campaign total</th>
                  <th className="px-2 py-2">Current net</th>
                  <th className="px-2 py-2">Last Payout</th>
                  <th className="px-2 py-2">Records</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {campaigns.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-2 py-6 text-slate-500">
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
                          {c.kind === "event" ? (
                            <p className="mt-0.5 text-xs font-semibold uppercase tracking-wide text-hh-primary">
                              Event
                            </p>
                          ) : null}
                          {c.activityName ? (
                            <p className="mt-0.5 text-xs text-slate-500">
                              {c.activityName}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-2 py-2 capitalize">{c.status}</td>
                        <td className="px-2 py-2 tabular-nums">
                          {c.participantCount}
                        </td>
                        <td className="px-2 py-2 text-xs text-slate-600">
                          {coLabels.length > 0 ? coLabels.join(", ") : "—"}
                        </td>
                        <td className="px-2 py-2 text-xs text-slate-600">
                          {c.startDate || c.endDate
                            ? formatShortUsDateRange(c.startDate, c.endDate)
                            : "—"}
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
                          <a
                            className="text-hh-primary underline"
                            href={`/api/org/payment-campaign-export?campaignId=${encodeURIComponent(c.id)}`}
                          >
                            CSV
                          </a>
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex flex-wrap gap-2">
                            {c.kind === "event" ? (
                              <Link
                                href={`/org/payments/c/${encodeURIComponent(c.id)}/check-in`}
                                className="text-hh-primary underline"
                              >
                                Check in
                              </Link>
                            ) : null}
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
            <h2 className="font-semibold text-hh-dark">
              Create a Single Payment Link
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              One-off link with a custom amount — not a multi-participant
              campaign. Payers can optionally note who the payment is for at
              checkout.
            </p>
            {createdStandalone ? (
              <div className="mt-4 space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
                <p className="text-sm font-medium text-emerald-900">
                  Pay link created
                  {createdStandalone.title
                    ? ` · ${createdStandalone.title}`
                    : ""}
                </p>
                <p className="break-all font-mono text-sm text-slate-800">
                  {payUrl(createdStandalone.token)}
                </p>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    className="text-hh-primary underline"
                    disabled={pending}
                    onClick={() =>
                      run(async () => {
                        await navigator.clipboard.writeText(
                          payUrl(createdStandalone.token)
                        );
                        return "Pay link copied.";
                      })
                    }
                  >
                    Copy
                  </button>
                  <a
                    className="text-hh-primary underline"
                    href={payUrl(createdStandalone.token)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open
                  </a>
                  <a
                    className="text-hh-primary underline"
                    href={`/pay/${encodeURIComponent(createdStandalone.token)}/print`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Flyer / QR
                  </a>
                </div>
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() => {
                    setCreatedStandalone(null);
                    setBillTitle("");
                    setBillPayerName("");
                    setBillAmount("");
                    setTaxOk(false);
                  }}
                >
                  Create Another Link
                </Button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>Type</Label>
                    <select
                      className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
                      value={billKind}
                      onChange={(e) =>
                        setBillKind(e.target.value as ProgramBillKind)
                      }
                    >
                      <option value="payment_request">Payment request</option>
                      <option value="invoice">Invoice</option>
                      <option value="team_dues">Team dues</option>
                    </select>
                  </div>
                  <div>
                    <Label>Title</Label>
                    <Input
                      className="mt-1"
                      value={billTitle}
                      onChange={(e) => setBillTitle(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label>Payer name (optional)</Label>
                    <Input
                      className="mt-1"
                      value={billPayerName}
                      onChange={(e) => setBillPayerName(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label>Amount (USD)</Label>
                    <div className="relative mt-1">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
                        $
                      </span>
                      <Input
                        className="pl-7"
                        inputMode="decimal"
                        value={billAmount}
                        onChange={(e) =>
                          setBillAmount(e.target.value.replace(/[^0-9.]/g, ""))
                        }
                        placeholder="0.00"
                      />
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-medium text-slate-800">
                    {SALES_TAX_ORG_ACKNOWLEDGMENT_HEADING}
                  </p>
                  <label className="flex items-start gap-2 text-sm text-slate-700">
                    <Checkbox
                      checked={taxOk}
                      onCheckedChange={(v) => setTaxOk(v === true)}
                      className="mt-0.5"
                    />
                    <span>{SALES_TAX_ORG_ACKNOWLEDGMENT}</span>
                  </label>
                </div>
                <Button
                  className="bg-hh-primary text-white"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      if (!taxOk) {
                        throw new Error(
                          "Check the sales tax box before creating a pay link."
                        );
                      }
                      const title = billTitle.trim();
                      if (!title) {
                        throw new Error("Enter a title for this payment link.");
                      }
                      const unitAmount = Number(billAmount);
                      if (!Number.isFinite(unitAmount) || unitAmount <= 0) {
                        throw new Error(
                          "Enter a dollar amount (for example 25)."
                        );
                      }
                      if (unitAmount < MIN_DONATION_DOLLARS) {
                        throw new Error(
                          `Amount must be at least $${MIN_DONATION_DOLLARS}.`
                        );
                      }
                      const res = await createStandaloneProgramBill({
                        paymentAccountId,
                        kind: billKind,
                        title,
                        payerName: billPayerName,
                        salesTaxOrgAcknowledged: taxOk,
                        lines: [
                          {
                            description: title,
                            quantity: 1,
                            unitAmount,
                          },
                        ],
                      });
                      setCreatedStandalone({ token: res.token, title });
                      router.refresh();
                      return "Pay link created.";
                    })
                  }
                >
                  Create Pay Link
                </Button>
              </div>
            )}

            <div className="mt-6 overflow-x-auto">
              <h3 className="mb-2 text-sm font-semibold">
                Single Payment Links
              </h3>
              <table className="w-full text-left text-sm">
                <thead className="border-b text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-2 py-2">Bill</th>
                    <th className="px-2 py-2">Type</th>
                    <th className="px-2 py-2">Status</th>
                    <th className="px-2 py-2">Due / paid</th>
                    <th className="px-2 py-2">Link</th>
                  </tr>
                </thead>
                <tbody>
                  {standaloneBills.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-2 py-4 text-slate-500">
                        No single payment links yet.
                      </td>
                    </tr>
                  ) : (
                    standaloneBills.map((b) => (
                      <tr key={b.id} className="border-t">
                        <td className="px-2 py-2">
                          <p className="font-medium">{b.title}</p>
                          <p className="text-xs text-slate-500">
                            {b.payerName ? `Payer: ${b.payerName}` : "—"}
                          </p>
                        </td>
                        <td className="px-2 py-2">
                          {PROGRAM_BILL_KIND_LABEL[b.kind]}
                        </td>
                        <td className="px-2 py-2 capitalize">
                          {b.statusLabel}
                        </td>
                        <td className="px-2 py-2 tabular-nums">
                          ${b.due.toFixed(2)} / ${b.paid.toFixed(2)}
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex flex-wrap gap-2">
                            <a
                              className="text-hh-primary underline"
                              href={payUrl(b.uniqueLinkToken)}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open
                            </a>
                            <a
                              className="text-hh-primary underline"
                              href={`/pay/${encodeURIComponent(b.uniqueLinkToken)}/print`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Flyer / QR
                            </a>
                            {b.status !== "cancelled" && b.status !== "paid" ? (
                              <button
                                type="button"
                                className="text-red-600 underline"
                                disabled={pending}
                                onClick={() =>
                                  run(async () => {
                                    await cancelProgramBill({
                                      paymentAccountId,
                                      billId: b.id,
                                    });
                                    router.refresh();
                                    return "Cancelled.";
                                  })
                                }
                              >
                                Cancel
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
        ) : null}

        {isAdmin ? (
          <section className="rounded-xl border bg-white p-5">
            <h2 className="font-semibold text-hh-dark">Create a Campaign</h2>
            <p className="mt-1 text-sm text-slate-600">
              One per purpose (field trip, uniforms, banquet meals, or a ticketed
              event). Participants join with a shared link and each get a
              personal pay link for the preset amount due.
            </p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                className={`rounded-lg border px-3 py-3 text-left text-sm ${
                  newKind === "payment"
                    ? "border-hh-primary bg-red-50"
                    : "border-slate-200 bg-white"
                }`}
                onClick={() => {
                  setNewKind("payment");
                  setNewFreeEvent(false);
                }}
              >
                <span className="font-semibold text-hh-dark">Payment campaign</span>
                <span className="mt-1 block text-slate-600">
                  Dues, fees, trips, and other program payments.
                </span>
              </button>
              <button
                type="button"
                className={`rounded-lg border px-3 py-3 text-left text-sm ${
                  newKind === "event"
                    ? "border-hh-primary bg-red-50"
                    : "border-slate-200 bg-white"
                }`}
                onClick={() => setNewKind("event")}
              >
                <span className="font-semibold text-hh-dark">Event</span>
                <span className="mt-1 block text-slate-600">
                  Sell tickets, then scan admit codes at the door.
                </span>
              </button>
            </div>
            {newKind === "event" ? (
              <ToggleSwitch
                className="mt-4"
                id="free-event-create"
                checked={newFreeEvent}
                onCheckedChange={setNewFreeEvent}
                label="Free Event"
                description={
                  newFreeEvent
                    ? "On — guests get an admit code when they join. No ticket payment."
                    : "Off — guests pay the ticket price before they receive an admit code."
                }
              />
            ) : null}
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <div>
                <Label>{newKind === "event" ? "Event name" : "Campaign name"}</Label>
                <Input
                  className="mt-1"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Spring field trip"
                />
              </div>
              <div>
                <Label>Team / club / activity (optional)</Label>
                <Input
                  className="mt-1"
                  value={newActivityName}
                  onChange={(e) => setNewActivityName(e.target.value)}
                  placeholder="Varsity Soccer"
                />
              </div>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div>
                <Label>
                  {newKind === "event"
                    ? "Ticket price per person ($)"
                    : "Amount due per participant ($)"}
                </Label>
                {newKind === "event" && newFreeEvent ? (
                  <p className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-hh-dark">
                    Free — $0.00
                  </p>
                ) : (
                  <div className="relative mt-1">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
                      $
                    </span>
                    <Input
                      className="pl-7"
                      inputMode="decimal"
                      value={newAmountDue}
                      onChange={(e) =>
                        setNewAmountDue(e.target.value.replace(/[^0-9.]/g, ""))
                      }
                      placeholder="75.00"
                      required
                    />
                  </div>
                )}
                <p className="mt-1 text-xs text-slate-500">
                  {newKind === "event" && newFreeEvent
                    ? "Guests join and receive a one-time admit code. No checkout."
                    : "Locked on every participant join / personal pay link."}
                </p>
              </div>
              {newKind === "event" ? (
                <div>
                  <Label>Ticket limit (optional)</Label>
                  <Input
                    className="mt-1"
                    inputMode="numeric"
                    value={newMaxTickets}
                    onChange={(e) =>
                      setNewMaxTickets(e.target.value.replace(/[^0-9]/g, ""))
                    }
                    placeholder="No limit"
                  />
                </div>
              ) : null}
              <div>
                <Label>Description (optional)</Label>
                <Input
                  className="mt-1"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                />
              </div>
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
              <Label>Co-Organizer Emails (optional)</Label>
              <textarea
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                rows={3}
                value={newCoEmails}
                onChange={(e) => setNewCoEmails(e.target.value)}
                placeholder={"coach@school.edu\nteacher@school.edu"}
              />
              <p className="mt-1 text-xs text-slate-500">
                One or more emails, separated by commas or new lines. Each gets
                access to this campaign only. For events, invite door staff so
                they can scan tickets at each entrance.
              </p>
            </div>
            {!(newKind === "event" && newFreeEvent) ? (
            <ToggleSwitch
              className="mt-4"
              id="epf-create-campaign"
              checked={newPayerCoversEpf}
              onCheckedChange={setNewPayerCoversEpf}
              label="Add checkout processing to the payer's total"
              description={
                newPayerCoversEpf
                  ? "On — payer's checkout total includes processing (standard)."
                  : "Off — processing is taken from the amount due."
              }
            />
            ) : null}
            <Button
              className="mt-4"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const amountDue =
                    newKind === "event" && newFreeEvent ? 0 : Number(newAmountDue);
                  if (
                    !(newKind === "event" && newFreeEvent) &&
                    (!Number.isFinite(amountDue) || amountDue <= 0)
                  ) {
                    throw new Error(
                      newKind === "event"
                        ? "Enter a ticket price, or turn on Free Event."
                        : "Enter the amount due per participant."
                    );
                  }
                  const res = await createPaymentCampaign({
                    paymentAccountId,
                    title: newTitle,
                    activityName: newActivityName || null,
                    description: newDesc,
                    amountDue,
                    freeEvent: newKind === "event" && newFreeEvent,
                    maxTickets:
                      newKind === "event" && newMaxTickets.trim()
                        ? Number(newMaxTickets)
                        : null,
                    startDate: newStartDate || null,
                    endDate: newEndDate || null,
                    payerCoversEpf: newPayerCoversEpf,
                    coOrganizerEmails: newCoEmails
                      ? newCoEmails.split(/[\n,;]+/)
                      : [],
                    kind: newKind,
                  });
                  setNewTitle("");
                  setNewActivityName("");
                  setNewDesc("");
                  setNewAmountDue("");
                  setNewStartDate("");
                  setNewEndDate("");
                  setNewCoEmails("");
                  setNewPayerCoversEpf(true);
                  setNewKind("payment");
                  setNewFreeEvent(false);
                  setNewMaxTickets("");
                  router.push(campaignHref(res.id));
                  if (res.inviteCount && res.inviteCount > 0) {
                    if (res.emailSent) {
                      return `Campaign created. Invited ${res.invitesSent ?? res.inviteCount} co-organizer(s).`;
                    }
                    if (res.emailSkipped) {
                      return "Campaign created. Co-Organizer invites created (email not configured on server).";
                    }
                    return "Campaign created. Co-Organizer invites created.";
                  }
                  return "Campaign created.";
                })
              }
            >
              {newKind === "event" ? "Create Event" : "Create Campaign"}
            </Button>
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
          payoutFor ? `Get Payout · ${payoutFor.title}` : "Get Payout"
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
