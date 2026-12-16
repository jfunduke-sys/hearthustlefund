"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  PROGRAM_BILL_KIND_LABEL,
  SALES_TAX_ORG_ACKNOWLEDGMENT,
  SALES_TAX_ORG_ACKNOWLEDGMENT_HEADING,
  formatProgramBillStatus,
  formatShortUsDateRange,
  programPaymentCardFeeDescription,
  type PaymentAccountMemberRole,
  type PaymentCampaignStatus,
  type PayoutMethod,
  type ProgramBillKind,
  type ProgramBillStatus,
} from "@heart-and-hustle/shared";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { createClient } from "@/lib/supabase/client";
import { cancelProgramBill, createProgramBill } from "@/app/actions/program-bills";
import {
  closePaymentCampaign,
  ensurePaymentCampaignHasJoinCode,
  invitePaymentCampaignCoOrganizers,
  reopenPaymentCampaign,
  requestCampaignPayout,
  setPaymentCampaignLogo,
  startPaymentAccountConnectOnboarding,
  updatePaymentCampaign,
} from "@/app/actions/payment-campaigns";
import { PayoutChooser } from "@/components/payout-chooser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";

const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const MAX_LOGO_MB = 5;

type Campaign = {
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
  logoUrl: string | null;
  payerCoversEpf: boolean;
  /** Preset amount for student join / personal pay links. */
  amountDue: number | null;
  joinCode: string | null;
  accountAdmin: {
    name: string | null;
    email: string | null;
    role: "Account Admin";
  } | null;
  coOrganizers: {
    name: string | null;
    email: string | null;
    role: "Co-Organizer";
  }[];
  pendingInvites: { email: string }[];
  participants: {
    id: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    paid: number;
    billToken: string | null;
    createdAt: string | null;
  }[];
};

type PaymentRow = {
  id: string;
  amount: number;
  studentName: string;
  payerName: string;
  payerEmail: string | null;
  method: string | null;
  createdAt: string | null;
  billToken: string | null;
  billTitle: string | null;
};

type BillRow = {
  id: string;
  kind: ProgramBillKind;
  status: ProgramBillStatus;
  title: string;
  payer_name: string | null;
  student_name: string | null;
  unique_link_token: string;
  due: number;
  paid: number;
  /** Set when this bill belongs to a joined student (not a single-payee link). */
  participantId: string | null;
};

export default function CampaignDetailClient({
  paymentAccountId,
  schoolName,
  teamName,
  appBase,
  brand,
  role,
  connect,
  campaign,
  payments,
  bills,
}: {
  paymentAccountId: string;
  schoolName: string;
  teamName: string;
  appBase: string;
  brand: string;
  role: PaymentAccountMemberRole;
  connect: {
    accountId: string | null;
    payoutsEnabled: boolean;
    detailsSubmitted: boolean;
  };
  campaign: Campaign;
  payments: PaymentRow[];
  bills: BillRow[];
}) {
  const router = useRouter();
  const isAdmin = role === "owner";
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState(campaign.title);
  const [editActivityName, setEditActivityName] = useState(
    campaign.activityName ?? ""
  );
  const [editDesc, setEditDesc] = useState(campaign.description ?? "");
  const [editStartDate, setEditStartDate] = useState(campaign.startDate ?? "");
  const [editEndDate, setEditEndDate] = useState(campaign.endDate ?? "");
  const [editPayerCoversEpf, setEditPayerCoversEpf] = useState(
    campaign.payerCoversEpf !== false
  );
  const [editAmountDue, setEditAmountDue] = useState(
    campaign.amountDue != null ? String(campaign.amountDue) : ""
  );
  const [shareEmails, setShareEmails] = useState("");
  const [taxOk, setTaxOk] = useState(false);
  const [kind, setKind] = useState<ProgramBillKind>("payment_request");
  const [billTitle, setBillTitle] = useState("");
  const [payerName, setPayerName] = useState("");
  const [amount, setAmount] = useState("");
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [logoErr, setLogoErr] = useState<string | null>(null);
  const [logoMsg, setLogoMsg] = useState<string | null>(null);
  const [createdPayLink, setCreatedPayLink] = useState<{
    token: string;
    title: string;
  } | null>(null);
  const [payLinkCopied, setPayLinkCopied] = useState(false);
  const [joinCopied, setJoinCopied] = useState(false);
  const [copiedParticipantId, setCopiedParticipantId] = useState<string | null>(
    null
  );

  const singlePayeeBills = bills.filter((b) => !b.participantId);
  const studentsPaidCount = campaign.participants.filter((p) => {
    if (campaign.amountDue != null && campaign.amountDue > 0) {
      return p.paid + 1e-9 >= campaign.amountDue;
    }
    return p.paid > 0;
  }).length;

  useEffect(() => {
    setEditTitle(campaign.title);
    setEditActivityName(campaign.activityName ?? "");
    setEditDesc(campaign.description ?? "");
    setEditStartDate(campaign.startDate ?? "");
    setEditEndDate(campaign.endDate ?? "");
    setEditPayerCoversEpf(campaign.payerCoversEpf !== false);
    setEditAmountDue(
      campaign.amountDue != null ? String(campaign.amountDue) : ""
    );
  }, [
    campaign.id,
    campaign.title,
    campaign.activityName,
    campaign.description,
    campaign.amountDue,
    campaign.startDate,
    campaign.endDate,
    campaign.payerCoversEpf,
  ]);

  function payUrl(token: string) {
    return `${appBase}/pay/${encodeURIComponent(token)}`;
  }

  function joinUrl(code: string) {
    return `${appBase}/pay/join/${encodeURIComponent(code)}`;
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

  function runLogo(fn: () => Promise<string>) {
    setLogoErr(null);
    setLogoMsg(null);
    start(async () => {
      try {
        setLogoMsg(await fn());
      } catch (e) {
        setLogoErr(e instanceof Error ? e.message : "Could not update logo.");
      }
    });
  }

  function resetPayLinkForm() {
    setBillTitle("");
    setPayerName("");
    setAmount("");
    setTaxOk(false);
    setCreatedPayLink(null);
    setPayLinkCopied(false);
    setErr(null);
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
              Payment campaign
            </p>
            <h1 className="text-2xl font-extrabold">{campaign.title}</h1>
            {campaign.activityName ? (
              <p className="mt-1 text-base text-white/90">
                {campaign.activityName}
              </p>
            ) : null}
            <p className="mt-1 text-sm text-white/80">
              {teamName} · {schoolName}
            </p>
            <p className="mt-1 text-xs text-white/70">
              Not fundraising. {brand} does not collect sales tax. Card fee:{" "}
              {programPaymentCardFeeDescription()}.
            </p>
          </div>
          <Link
            href="/org/payments"
            className="rounded-md border border-white/20 px-3 py-2 text-sm hover:bg-white/10"
          >
            ← All Campaigns
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
        <section className="rounded-xl border bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm text-slate-600">
                Campaign total ${campaign.campaignTotal.toFixed(2)} · Current
                net ${campaign.netBalance.toFixed(2)}
                {campaign.status === "closed" ? " · Closed" : ""}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {campaign.startDate || campaign.endDate
                  ? formatShortUsDateRange(campaign.startDate, campaign.endDate)
                  : "No start/end dates"}
              </p>
              {campaign.description ? (
                <p className="mt-2 text-sm text-slate-700">
                  {campaign.description}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                className="inline-flex items-center rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-hh-dark hover:bg-slate-50"
                href={`/api/org/payment-campaign-export?campaignId=${encodeURIComponent(campaign.id)}`}
              >
                Download CSV
              </a>
              {isAdmin && campaign.netBalance > 0 ? (
                <Button
                  className="bg-hh-primary text-white"
                  disabled={pending}
                  onClick={() => setPayoutOpen(true)}
                >
                  Get Payout
                </Button>
              ) : null}
              {isAdmin && campaign.status === "open" ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await closePaymentCampaign({
                        paymentAccountId,
                        campaignId: campaign.id,
                      });
                      router.refresh();
                      return "Campaign closed.";
                    })
                  }
                >
                  Close Campaign
                </Button>
              ) : null}
              {isAdmin && campaign.status === "closed" ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await reopenPaymentCampaign({
                        paymentAccountId,
                        campaignId: campaign.id,
                      });
                      router.refresh();
                      return "Campaign reopened.";
                    })
                  }
                >
                  Reopen Campaign
                </Button>
              ) : null}
            </div>
          </div>

          <div className="mt-5 border-t border-slate-100 pt-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              Organizers
            </p>
            <ul className="mt-3 flex flex-wrap gap-x-10 gap-y-4">
              {campaign.accountAdmin ? (
                <li className="min-w-[12rem]">
                  <p className="text-xs font-medium text-hh-primary">
                    {campaign.accountAdmin.role}
                  </p>
                  <p className="mt-0.5 text-base font-semibold text-hh-dark">
                    {campaign.accountAdmin.name ||
                      campaign.accountAdmin.email ||
                      "Account Admin"}
                  </p>
                  {campaign.accountAdmin.email ? (
                    <a
                      href={`mailto:${campaign.accountAdmin.email}`}
                      className="mt-0.5 block text-sm text-slate-600 hover:text-hh-primary hover:underline"
                    >
                      {campaign.accountAdmin.email}
                    </a>
                  ) : null}
                </li>
              ) : null}
              {campaign.coOrganizers.map((m, i) => (
                <li key={`co-${m.email ?? i}`} className="min-w-[12rem]">
                  <p className="text-xs font-medium text-slate-500">{m.role}</p>
                  <p className="mt-0.5 text-base font-semibold text-hh-dark">
                    {m.name || m.email || "Co-Organizer"}
                  </p>
                  {m.email ? (
                    <a
                      href={`mailto:${m.email}`}
                      className="mt-0.5 block text-sm text-slate-600 hover:text-hh-primary hover:underline"
                    >
                      {m.email}
                    </a>
                  ) : null}
                </li>
              ))}
              {campaign.pendingInvites.map((inv, i) => (
                <li key={`pending-${inv.email}-${i}`} className="min-w-[12rem]">
                  <p className="text-xs font-medium text-amber-700">
                    Invite Pending
                  </p>
                  <p className="mt-0.5 text-base font-semibold text-hh-dark">
                    {inv.email}
                  </p>
                  <p className="mt-0.5 text-sm text-slate-500">
                    Waiting to accept
                  </p>
                </li>
              ))}
              {!campaign.accountAdmin &&
              campaign.coOrganizers.length === 0 &&
              campaign.pendingInvites.length === 0 ? (
                <li className="text-sm text-slate-500">
                  No co-organizers on this campaign yet.
                </li>
              ) : null}
            </ul>
          </div>
        </section>

        <section className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold text-hh-dark">Student Join Link</h2>
          <p className="mt-1 text-sm text-slate-600">
            Share this so each student/parent gets a personal pay link for the
            preset amount due, credited to their name on this campaign.
          </p>
          {campaign.amountDue != null ? (
            <p className="mt-2 text-sm font-semibold tabular-nums text-hh-dark">
              Amount due per student: ${campaign.amountDue.toFixed(2)}
            </p>
          ) : (
            <p className="mt-2 text-sm text-amber-800">
              Set an amount due in Edit Campaign before students can join.
            </p>
          )}
          {campaign.joinCode ? (
            <div className="mt-3 space-y-2">
              <p className="font-mono text-lg font-semibold tracking-wider text-hh-dark">
                {campaign.joinCode}
              </p>
              <p className="break-all text-sm text-slate-700">
                {joinUrl(campaign.joinCode)}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(joinUrl(campaign.joinCode!))
                      .then(() => {
                        setJoinCopied(true);
                        setTimeout(() => setJoinCopied(false), 2000);
                      })
                  }
                >
                  {joinCopied ? "Copied" : "Copy Join Link"}
                </Button>
                <a
                  className="inline-flex items-center text-sm text-hh-primary underline"
                  href={joinUrl(campaign.joinCode)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open
                </a>
              </div>
            </div>
          ) : (
            <Button
              className="mt-3"
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  await ensurePaymentCampaignHasJoinCode({
                    paymentAccountId,
                    campaignId: campaign.id,
                  });
                  router.refresh();
                  return "Join Code created.";
                })
              }
            >
              Generate join code
            </Button>
          )}
        </section>

        <section className="rounded-xl border bg-white p-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-semibold text-hh-dark">
                Student Payment Links
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Students who joined via the campaign link, with their personal
                pay link and payment status.
              </p>
            </div>
            <p className="text-sm tabular-nums text-slate-600">
              {campaign.participants.length}{" "}
              {campaign.participants.length === 1 ? "student" : "students"}
              {" · "}
              Paid ({studentsPaidCount})
            </p>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">Student</th>
                  <th className="px-2 py-2">Contact</th>
                  <th className="px-2 py-2">Paid ({studentsPaidCount})</th>
                  <th className="px-2 py-2">Personal pay link</th>
                </tr>
              </thead>
              <tbody>
                {campaign.participants.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-2 py-5 text-slate-500">
                      No students have joined yet. Share the student join link
                      above.
                    </td>
                  </tr>
                ) : (
                  campaign.participants.map((p) => (
                    <tr key={p.id} className="border-t align-top">
                      <td className="px-2 py-3">
                        <p className="font-medium text-hh-dark">{p.fullName}</p>
                        {p.createdAt ? (
                          <p className="mt-0.5 text-xs text-slate-500">
                            Joined {new Date(p.createdAt).toLocaleDateString()}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-2 py-3 text-xs text-slate-600">
                        {p.email || p.phone ? (
                          <>
                            {p.email ? <p>{p.email}</p> : null}
                            {p.phone ? <p>{p.phone}</p> : null}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-2 py-3 tabular-nums">
                        ${p.paid.toFixed(2)}
                      </td>
                      <td className="px-2 py-3">
                        {p.billToken ? (
                          <div className="space-y-1.5">
                            <p className="max-w-xs break-all font-mono text-xs text-slate-700">
                              {payUrl(p.billToken)}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                className="text-hh-primary underline"
                                disabled={pending}
                                onClick={() =>
                                  void navigator.clipboard
                                    .writeText(payUrl(p.billToken!))
                                    .then(() => {
                                      setCopiedParticipantId(p.id);
                                      setTimeout(
                                        () => setCopiedParticipantId(null),
                                        2000
                                      );
                                    })
                                }
                              >
                                {copiedParticipantId === p.id
                                  ? "Copied"
                                  : "Copy"}
                              </button>
                              <a
                                className="text-hh-primary underline"
                                href={`/pay/${encodeURIComponent(p.billToken)}/share`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Share / QR
                              </a>
                              <a
                                className="text-hh-primary underline"
                                href={`/pay/${encodeURIComponent(p.billToken)}/print`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Flyer
                              </a>
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">No link</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold text-hh-dark">Payments</h2>
          <p className="mt-1 text-sm text-slate-600">
            Each payment shows the student and who paid. Multiple students can
            pay into this campaign.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">Student</th>
                  <th className="px-2 py-2">Payer</th>
                  <th className="px-2 py-2">Amount</th>
                  <th className="px-2 py-2">When</th>
                  <th className="px-2 py-2">Method</th>
                  <th className="px-2 py-2">Link</th>
                </tr>
              </thead>
              <tbody>
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-2 py-6 text-slate-500">
                      No payments yet. Share the student join link, or create a
                      single-payee pay link below.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr key={p.id} className="border-t">
                      <td className="px-2 py-2 font-medium">{p.studentName}</td>
                      <td className="px-2 py-2">
                        <p>{p.payerName}</p>
                        {p.payerEmail ? (
                          <p className="text-xs text-slate-500">{p.payerEmail}</p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 tabular-nums">
                        ${p.amount.toFixed(2)}
                      </td>
                      <td className="px-2 py-2 text-xs text-slate-600">
                        {p.createdAt
                          ? new Date(p.createdAt).toLocaleString()
                          : "—"}
                      </td>
                      <td className="px-2 py-2 text-xs capitalize text-slate-600">
                        {p.method === "us_bank_account"
                          ? "Bank (ACH)"
                          : p.method === "card"
                            ? "Card"
                            : p.method ?? "—"}
                      </td>
                      <td className="px-2 py-2">
                        {p.billToken ? (
                          <a
                            className="text-hh-primary underline"
                            href={payUrl(p.billToken)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold text-hh-dark">
            Single-Payee Payment Link
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Create one link with a custom amount for a specific payee. For many
            students at the same preset amount, use the student join link above.
          </p>
          {campaign.status === "open" ? (
            <div className="mt-4 space-y-3">
              {createdPayLink ? (
                <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
                  <p className="text-sm font-medium text-emerald-900">
                    Pay link created
                    {createdPayLink.title ? ` · ${createdPayLink.title}` : ""}
                  </p>
                  <p className="break-all font-mono text-sm text-slate-800">
                    {payUrl(createdPayLink.token)}
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      className="text-hh-primary underline"
                      disabled={pending}
                      onClick={() =>
                        run(async () => {
                          await copyPayLink(createdPayLink.token);
                          setPayLinkCopied(true);
                          return "Pay link copied.";
                        })
                      }
                    >
                      {payLinkCopied ? "Copied" : "Copy"}
                    </button>
                    <a
                      className="text-hh-primary underline"
                      href={payUrl(createdPayLink.token)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open
                    </a>
                    <a
                      className="text-hh-primary underline"
                      href={`/pay/${encodeURIComponent(createdPayLink.token)}/print`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Flyer / QR
                    </a>
                  </div>
                  <Button
                    variant="secondary"
                    disabled={pending}
                    onClick={() => resetPayLinkForm()}
                  >
                    Create Another Pay Link
                  </Button>
                </div>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>Type</Label>
                      <select
                        className="mt-1 w-full rounded-md border px-3 py-2 text-sm"
                        value={kind}
                        onChange={(e) =>
                          setKind(e.target.value as ProgramBillKind)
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
                        value={payerName}
                        onChange={(e) => setPayerName(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>Amount (USD)</Label>
                      <div className="relative mt-1">
                        <span
                          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                          aria-hidden
                        >
                          $
                        </span>
                        <Input
                          className="pl-7"
                          inputMode="decimal"
                          placeholder="0.00"
                          value={amount}
                          onChange={(e) =>
                            setAmount(e.target.value.replace(/[^0-9.]/g, ""))
                          }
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
                          throw new Error(
                            "Enter a title for this payment link."
                          );
                        }
                        const unitAmount = Number(amount);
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
                        const res = await createProgramBill({
                          paymentAccountId,
                          paymentCampaignId: campaign.id,
                          kind,
                          title,
                          payerName,
                          salesTaxOrgAcknowledged: taxOk,
                          lines: [
                            {
                              description: title,
                              quantity: 1,
                              unitAmount,
                            },
                          ],
                        });
                        setCreatedPayLink({
                          token: res.token,
                          title,
                        });
                        setPayLinkCopied(false);
                        router.refresh();
                        return "Pay link created.";
                      })
                    }
                  >
                    Create Pay Link
                  </Button>
                </>
              )}
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-600">
              Closed campaigns cannot add new payment links. Reopen to collect
              more.
            </p>
          )}

          <div className="mt-6 overflow-x-auto">
            <h3 className="mb-2 text-sm font-semibold">
              Single-Payee Payment Links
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
                {singlePayeeBills.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-2 py-4 text-slate-500">
                      No single-payee links yet. Student join links appear in
                      Student Payment Links above.
                    </td>
                  </tr>
                ) : (
                  singlePayeeBills.map((b) => (
                    <tr key={b.id} className="border-t">
                      <td className="px-2 py-2">
                        <p className="font-medium">{b.title}</p>
                        <p className="text-xs text-slate-500">
                          {b.payer_name
                            ? `Payer: ${b.payer_name}`
                            : "—"}
                        </p>
                      </td>
                      <td className="px-2 py-2">
                        {PROGRAM_BILL_KIND_LABEL[b.kind]}
                      </td>
                      <td className="px-2 py-2 capitalize">
                        {formatProgramBillStatus(b.status)}
                      </td>
                      <td className="px-2 py-2 tabular-nums">
                        ${b.due.toFixed(2)} / ${b.paid.toFixed(2)}
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex flex-wrap gap-2">
                          <a
                            className="text-hh-primary underline"
                            href={payUrl(b.unique_link_token)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open
                          </a>
                          <a
                            className="text-hh-primary underline"
                            href={`/pay/${encodeURIComponent(b.unique_link_token)}/print`}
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

        {isAdmin ? (
          <section className="rounded-xl border bg-white p-5">
            <h2 className="font-semibold text-hh-dark">Edit Campaign</h2>
            <div className="mt-4 space-y-3">
              <div>
                <Label>Campaign name</Label>
                <Input
                  className="mt-1"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                />
              </div>
              <div>
                <Label>Team / club / activity (optional)</Label>
                <Input
                  className="mt-1"
                  value={editActivityName}
                  onChange={(e) => setEditActivityName(e.target.value)}
                  placeholder="Varsity Soccer"
                />
              </div>
              <div>
                <Label>Description (optional)</Label>
                <Input
                  className="mt-1"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                />
              </div>
              <div>
                <Label>Amount due per student ($)</Label>
                <div className="relative mt-1">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
                    $
                  </span>
                  <Input
                    className="pl-7"
                    inputMode="decimal"
                    value={editAmountDue}
                    onChange={(e) =>
                      setEditAmountDue(e.target.value.replace(/[^0-9.]/g, ""))
                    }
                    placeholder="75.00"
                  />
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Applies to new student join links. Existing personal links keep
                  the amount they were created with.
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <Label>Start date (optional)</Label>
                  <Input
                    className="mt-1"
                    type="date"
                    value={editStartDate}
                    onChange={(e) => setEditStartDate(e.target.value)}
                  />
                </div>
                <div>
                  <Label>End date (optional)</Label>
                  <Input
                    className="mt-1"
                    type="date"
                    value={editEndDate}
                    onChange={(e) => setEditEndDate(e.target.value)}
                  />
                </div>
              </div>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <Checkbox
                  checked={!editPayerCoversEpf}
                  onCheckedChange={(v) => setEditPayerCoversEpf(v !== true)}
                  className="mt-0.5"
                />
                <span>
                  Deduct the Electronic Payment Fee from the amount due
                  (otherwise the payer pays the fee on top at checkout —
                  default).
                </span>
              </label>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const amountDue = Number(editAmountDue);
                    if (!Number.isFinite(amountDue) || amountDue <= 0) {
                      throw new Error("Enter the amount due per student.");
                    }
                    await updatePaymentCampaign({
                      paymentAccountId,
                      campaignId: campaign.id,
                      title: editTitle,
                      activityName: editActivityName || null,
                      description: editDesc,
                      amountDue,
                      startDate: editStartDate || null,
                      endDate: editEndDate || null,
                      payerCoversEpf: editPayerCoversEpf,
                    });
                    router.refresh();
                    return "Campaign updated.";
                  })
                }
              >
                Save Changes
              </Button>
            </div>
          </section>
        ) : null}

        <section className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold text-hh-dark">Campaign Logo</h2>
          <p className="mt-1 text-xs text-slate-600">
            Optional. Shown on pay links and flyers. PNG, JPG, or WebP up to{" "}
            {MAX_LOGO_MB} MB.
          </p>
          {campaign.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={campaign.logoUrl}
              alt=""
              className="mt-3 h-20 w-auto max-w-[220px] object-contain"
            />
          ) : (
            <p className="mt-3 text-sm text-slate-500">No logo yet.</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={pending}
              className="max-w-xs text-sm"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = "";
                if (!file) return;
                runLogo(async () => {
                  if (!file.type.startsWith("image/")) {
                    throw new Error("Choose an image file (PNG, JPG, or WebP).");
                  }
                  if (file.size > MAX_LOGO_BYTES) {
                    throw new Error(
                      `Logo must be ${MAX_LOGO_MB} MB or smaller. Try a compressed PNG or JPG.`
                    );
                  }
                  const supabase = createClient();
                  const {
                    data: { user },
                  } = await supabase.auth.getUser();
                  if (!user) throw new Error("Not signed in.");
                  const safeName = file.name.replace(/[^\w.-]/g, "");
                  const path = `${user.id}/payment-campaigns/${campaign.id}-${Date.now()}-${safeName}`;
                  const { error: upErr } = await supabase.storage
                    .from("logos")
                    .upload(path, file, {
                      upsert: false,
                      contentType: file.type || undefined,
                    });
                  if (upErr) throw new Error(upErr.message);
                  const { data: pub } = supabase.storage
                    .from("logos")
                    .getPublicUrl(path);
                  await setPaymentCampaignLogo({
                    paymentAccountId,
                    campaignId: campaign.id,
                    logoUrl: pub.publicUrl,
                  });
                  router.refresh();
                  return "Campaign Logo updated.";
                });
              }}
            />
            {campaign.logoUrl ? (
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  runLogo(async () => {
                    await setPaymentCampaignLogo({
                      paymentAccountId,
                      campaignId: campaign.id,
                      logoUrl: null,
                    });
                    router.refresh();
                    return "Campaign Logo removed.";
                  })
                }
              >
                Remove Logo
              </Button>
            ) : null}
          </div>
          {logoErr ? (
            <p className="mt-2 text-sm text-red-600" role="alert">
              {logoErr}
            </p>
          ) : null}
          {logoMsg ? (
            <p className="mt-2 text-sm text-emerald-700">{logoMsg}</p>
          ) : null}
        </section>

        {isAdmin ? (
          <section className="rounded-xl border bg-white p-5">
            <h2 className="font-semibold text-hh-dark">
              Share with a Co-Organizer
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Account Admin is always a co-organizer. Invite a coach, teacher,
              or staff for this campaign only.
            </p>
            {(campaign.coOrganizers.length > 0 ||
              campaign.pendingInvites.length > 0) && (
              <ul className="mt-3 text-sm text-slate-700">
                {campaign.coOrganizers.map((m, i) => (
                  <li key={`m-${i}`}>
                    {m.name ? `${m.name} · ` : ""}
                    {m.email ?? "Member"} · Co-Organizer
                  </li>
                ))}
                {campaign.pendingInvites.map((inv, i) => (
                  <li key={`p-${i}`}>{inv.email} · Invite Pending</li>
                ))}
              </ul>
            )}
            <div className="mt-3 space-y-2">
              <div>
                <Label>Emails</Label>
                <textarea
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                  rows={3}
                  value={shareEmails}
                  onChange={(e) => setShareEmails(e.target.value)}
                  placeholder={"coach@school.edu\nteacher@school.edu"}
                />
                <p className="mt-1 text-xs text-slate-500">
                  Invite multiple people at once — commas or new lines.
                </p>
              </div>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const emails = shareEmails
                      .split(/[\n,;]+/)
                      .map((e) => e.trim())
                      .filter(Boolean);
                    if (emails.length < 1) {
                      throw new Error("Enter at least one email.");
                    }
                    const res = await invitePaymentCampaignCoOrganizers({
                      paymentAccountId,
                      campaignId: campaign.id,
                      emails,
                    });
                    if (res.inviteUrls[0]) {
                      await navigator.clipboard
                        .writeText(res.inviteUrls[0])
                        .catch(() => undefined);
                    }
                    setShareEmails("");
                    router.refresh();
                    const failed =
                      res.failedEmails.length > 0
                        ? ` Failed: ${res.failedEmails.join(", ")}.`
                        : "";
                    if (res.emailSent) {
                      return `Invited ${res.invitedCount} co-organizer(s).${failed}`;
                    }
                    if (res.emailSkipped) {
                      return `Created ${res.invitedCount} invite(s) (email not configured on server).${failed}`;
                    }
                    return `Created ${res.invitedCount} invite(s).${failed}`;
                  })
                }
              >
                Send invite emails
              </Button>
            </div>
          </section>
        ) : null}

        {err ? <p className="text-sm text-red-600">{err}</p> : null}
        {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}
      </main>

      <PayoutChooser
        open={payoutOpen}
        onOpenChange={setPayoutOpen}
        grossAmount={campaign.netBalance}
        title={`Get Payout · ${campaign.title}`}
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
          setPayoutOpen(false);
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
