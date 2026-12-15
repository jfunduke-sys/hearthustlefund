"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  PROGRAM_BILL_KIND_LABEL,
  SALES_TAX_ORG_ACKNOWLEDGMENT,
  SALES_TAX_ORG_ACKNOWLEDGMENT_HEADING,
  formatProgramBillStatus,
  formatShortUsDate,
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
  createPaymentCampaign,
  ensurePaymentCampaignHasJoinCode,
  invitePaymentCampaignCoOrganizer,
  reopenPaymentCampaign,
  requestCampaignPayout,
  setPaymentCampaignLogo,
  startPaymentAccountConnectOnboarding,
  refreshPaymentAccountConnectStatus,
  updatePaymentCampaign,
} from "@/app/actions/payment-campaigns";
import { PayoutChooser } from "@/components/payout-chooser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";

/** App cap — Supabase Storage allows more; 5 MB is plenty for a logo. */
const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const MAX_LOGO_MB = 5;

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
  logoUrl: string | null;
  /** When true (default), EPF is added on top at checkout. */
  payerCoversEpf: boolean;
  joinCode: string | null;
  coOrganizers: { email: string | null }[];
  pendingInvites: { email: string }[];
  latestPayLinkToken: string | null;
  participants: {
    id: string;
    fullName: string;
    paid: number;
    billToken: string | null;
  }[];
};

type BillRow = {
  id: string;
  payment_campaign_id: string | null;
  kind: ProgramBillKind;
  status: ProgramBillStatus;
  title: string;
  payer_name: string | null;
  student_name: string | null;
  unique_link_token: string;
  due: number;
  paid: number;
};

export default function OrgPaymentsClient({
  paymentAccountId,
  schoolName,
  teamName,
  appBase,
  brand,
  role,
  initialCampaignId,
  campaigns,
  bills,
  connect,
}: {
  paymentAccountId: string;
  schoolName: string;
  teamName: string;
  appBase: string;
  brand: string;
  role: PaymentAccountMemberRole;
  initialCampaignId?: string | null;
  campaigns: CampaignRow[];
  bills: BillRow[];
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
  /** Closed on load unless deep-linked; opens when the organizer clicks a campaign. */
  const [selectedId, setSelectedId] = useState<string | null>(
    initialCampaignId ?? null
  );
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newStartDate, setNewStartDate] = useState("");
  const [newEndDate, setNewEndDate] = useState("");
  const [newCoEmail, setNewCoEmail] = useState("");
  /** Default true = fee added on top. Uncheck to deduct from amount due. */
  const [newPayerCoversEpf, setNewPayerCoversEpf] = useState(true);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editStartDate, setEditStartDate] = useState("");
  const [editEndDate, setEditEndDate] = useState("");
  const [editPayerCoversEpf, setEditPayerCoversEpf] = useState(true);
  const [shareEmail, setShareEmail] = useState("");
  const [taxOk, setTaxOk] = useState(false);
  const [kind, setKind] = useState<ProgramBillKind>("payment_request");
  const [billTitle, setBillTitle] = useState("");
  const [payerName, setPayerName] = useState("");
  const [amount, setAmount] = useState("");
  const [payoutFor, setPayoutFor] = useState<CampaignRow | null>(null);
  const [logoErr, setLogoErr] = useState<string | null>(null);
  const [logoMsg, setLogoMsg] = useState<string | null>(null);
  const [createdPayLink, setCreatedPayLink] = useState<{
    token: string;
    title: string;
  } | null>(null);
  const [payLinkCopied, setPayLinkCopied] = useState(false);
  const [joinCopied, setJoinCopied] = useState(false);

  const selected = useMemo(
    () => campaigns.find((c) => c.id === selectedId) ?? null,
    [campaigns, selectedId]
  );
  const campaignBills = useMemo(
    () => bills.filter((b) => b.payment_campaign_id === selectedId),
    [bills, selectedId]
  );

  useEffect(() => {
    if (!selected) return;
    setEditTitle(selected.title);
    setEditDesc(selected.description ?? "");
    setEditStartDate(selected.startDate ?? "");
    setEditEndDate(selected.endDate ?? "");
    setEditPayerCoversEpf(selected.payerCoversEpf !== false);
    setLogoErr(null);
    setLogoMsg(null);
    // Only reset pay-link success when switching campaigns (not on refresh).
    setCreatedPayLink(null);
    setPayLinkCopied(false);
    setJoinCopied(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync edit fields when campaign id changes
  }, [selected?.id]);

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
            ? "Something went wrong creating the pay link. Check that Supabase migrations for payment campaigns are applied, then try again."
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

  function openCampaign(id: string) {
    setErr(null);
    setMsg(null);
    setLogoErr(null);
    setLogoMsg(null);
    if (id !== selectedId) {
      setCreatedPayLink(null);
      setPayLinkCopied(false);
    }
    setSelectedId(id);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("c", id);
      window.history.replaceState({}, "", url.toString());
    }
  }

  function closeCampaignDetails() {
    setSelectedId(null);
    setCreatedPayLink(null);
    setPayLinkCopied(false);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("c");
      window.history.replaceState({}, "", url.toString());
    }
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
              ? "Open and closed campaigns. Click a name to open details, edit, or create pay links."
              : "Campaigns shared with you. Click a name to open details and create payment links."}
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
                      <tr
                        key={c.id}
                        className={`border-t ${
                          selectedId === c.id ? "bg-slate-50" : ""
                        }`}
                      >
                        <td className="px-2 py-2">
                          <button
                            type="button"
                            className="text-left font-medium text-hh-primary underline"
                            onClick={() => openCampaign(c.id)}
                          >
                            {c.title}
                          </button>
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
                                <button
                                  type="button"
                                  className="text-hh-primary underline"
                                  onClick={() => openCampaign(c.id)}
                                >
                                  Create
                                </button>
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

        {selected ? (
          <section className="rounded-xl border border-hh-primary/30 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold text-hh-dark">{selected.title}</h2>
                <p className="text-sm text-slate-600">
                  Campaign total ${selected.campaignTotal.toFixed(2)} · Current
                  net ${selected.netBalance.toFixed(2)}
                  {selected.status === "closed" ? " · Closed" : ""}
                </p>
              </div>
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => closeCampaignDetails()}
              >
                Close details
              </Button>
            </div>

            <div className="mt-4 space-y-3 border-t pt-4">
              <h3 className="text-sm font-semibold">Student join link</h3>
              <p className="text-xs text-slate-600">
                Share this so each student/parent can create a personal pay link
                credited to this campaign.
              </p>
              {selected.joinCode ? (
                <div className="space-y-2">
                  <p className="font-mono text-lg font-semibold tracking-wider text-hh-dark">
                    {selected.joinCode}
                  </p>
                  <p className="break-all text-sm text-slate-700">
                    {joinUrl(selected.joinCode)}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={pending}
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(joinUrl(selected.joinCode!))
                          .then(() => {
                            setJoinCopied(true);
                            setTimeout(() => setJoinCopied(false), 2000);
                          })
                      }
                    >
                      {joinCopied ? "Copied" : "Copy join link"}
                    </Button>
                    <a
                      className="inline-flex items-center text-sm text-hh-primary underline"
                      href={joinUrl(selected.joinCode)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open
                    </a>
                  </div>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await ensurePaymentCampaignHasJoinCode({
                        paymentAccountId,
                        campaignId: selected.id,
                      });
                      router.refresh();
                      return "Join code created.";
                    })
                  }
                >
                  Generate join code
                </Button>
              )}
            </div>

            {(selected.participants?.length ?? 0) > 0 ? (
              <div className="mt-4 space-y-3 border-t pt-4">
                <h3 className="text-sm font-semibold">Participants</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-2 py-2">Student</th>
                        <th className="px-2 py-2">Paid</th>
                        <th className="px-2 py-2">Link</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selected.participants.map((p) => (
                        <tr key={p.id} className="border-t">
                          <td className="px-2 py-2 font-medium">{p.fullName}</td>
                          <td className="px-2 py-2 tabular-nums">
                            ${p.paid.toFixed(2)}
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
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {isAdmin ? (
              <div className="mt-4 space-y-3 border-t pt-4">
                <h3 className="text-sm font-semibold">Edit campaign</h3>
                <div>
                  <Label>Campaign name</Label>
                  <Input
                    className="mt-1"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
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
                      await updatePaymentCampaign({
                        paymentAccountId,
                        campaignId: selected.id,
                        title: editTitle,
                        description: editDesc,
                        startDate: editStartDate || null,
                        endDate: editEndDate || null,
                        payerCoversEpf: editPayerCoversEpf,
                      });
                      router.refresh();
                      return "Campaign updated.";
                    })
                  }
                >
                  Save changes
                </Button>
              </div>
            ) : null}

            <div className="mt-4 space-y-3 border-t pt-4">
              <h3 className="text-sm font-semibold">Campaign logo</h3>
              <p className="text-xs text-slate-600">
                Optional. Shown on pay links and flyers so it looks like your
                organization is collecting — Heart &amp; Hustle stays as a small
                powered-by note. PNG, JPG, or WebP up to {MAX_LOGO_MB} MB.
              </p>
              {selected.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selected.logoUrl}
                  alt=""
                  className="h-20 w-auto max-w-[220px] object-contain"
                />
              ) : (
                <p className="text-sm text-slate-500">No logo yet.</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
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
                      const path = `${user.id}/payment-campaigns/${selected.id}-${Date.now()}-${safeName}`;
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
                        campaignId: selected.id,
                        logoUrl: pub.publicUrl,
                      });
                      router.refresh();
                      return "Campaign logo updated.";
                    });
                  }}
                />
                {selected.logoUrl ? (
                  <Button
                    variant="secondary"
                    disabled={pending}
                    onClick={() =>
                      runLogo(async () => {
                        await setPaymentCampaignLogo({
                          paymentAccountId,
                          campaignId: selected.id,
                          logoUrl: null,
                        });
                        router.refresh();
                        return "Campaign logo removed.";
                      })
                    }
                  >
                    Remove logo
                  </Button>
                ) : null}
              </div>
              {logoErr ? (
                <p className="text-sm text-red-600" role="alert">
                  {logoErr}
                </p>
              ) : null}
              {logoMsg ? (
                <p className="text-sm text-emerald-700">{logoMsg}</p>
              ) : null}
            </div>

            {isAdmin ? (
              <div className="mt-4 space-y-3 border-t pt-4">
                <h3 className="text-sm font-semibold">Share with a co-organizer</h3>
                <p className="text-xs text-slate-600">
                  Account admin is always a co-organizer. Enter a coach,
                  teacher, or staff email and we&apos;ll email them an invite
                  with instructions for this campaign only.
                </p>
                {(selected.coOrganizers.length > 0 ||
                  selected.pendingInvites.length > 0) && (
                  <ul className="text-sm text-slate-700">
                    {selected.coOrganizers.map((m, i) => (
                      <li key={`m-${i}`}>{m.email ?? "Member"} · Co-organizer</li>
                    ))}
                    {selected.pendingInvites.map((inv, i) => (
                      <li key={`p-${i}`}>{inv.email} · Invite pending</li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap items-end gap-2">
                  <div className="grow">
                    <Label>Email</Label>
                    <Input
                      className="mt-1"
                      type="email"
                      value={shareEmail}
                      onChange={(e) => setShareEmail(e.target.value)}
                      placeholder="coach@school.edu"
                    />
                  </div>
                  <Button
                    variant="secondary"
                    disabled={pending}
                    onClick={() =>
                      run(async () => {
                        const email = shareEmail.trim();
                        if (!email) {
                          throw new Error("Enter an email to send the invite.");
                        }
                        const res = await invitePaymentCampaignCoOrganizer({
                          paymentAccountId,
                          campaignId: selected.id,
                          email,
                        });
                        await navigator.clipboard
                          .writeText(res.inviteUrl)
                          .catch(() => undefined);
                        setShareEmail("");
                        router.refresh();
                        if (res.emailSent) {
                          return `Invite emailed to ${email}. Link also copied.`;
                        }
                        if (res.emailSkipped) {
                          return `Invite created (email not configured on server). Link copied: ${res.inviteUrl}`;
                        }
                        return `Invite created. Link copied: ${res.inviteUrl}`;
                      })
                    }
                  >
                    Send invite email
                  </Button>
                </div>
              </div>
            ) : null}

            {selected.status === "open" ? (
              <div className="mt-4 space-y-3 border-t pt-4">
                <h3 className="text-sm font-semibold">New payment link</h3>
                {createdPayLink ? (
                  <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
                    <p className="text-sm font-medium text-emerald-900">
                      Pay link created
                      {createdPayLink.title
                        ? ` · ${createdPayLink.title}`
                        : ""}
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
                      Create another pay link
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
                    {err ? (
                      <p className="text-sm text-red-600" role="alert">
                        {err}
                      </p>
                    ) : null}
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
                          const campaignId = selected.id;
                          const res = await createProgramBill({
                            paymentAccountId,
                            paymentCampaignId: campaignId,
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
                          if (selectedId !== campaignId) {
                            openCampaign(campaignId);
                          }
                          router.refresh();
                          return "Pay link created.";
                        })
                      }
                    >
                      Create pay link
                    </Button>
                  </>
                )}
              </div>
            ) : (
              <p className="mt-4 text-sm text-slate-600">
                Closed campaigns cannot add new payment links. Reopen to collect
                more, or create a new campaign.
              </p>
            )}

            <div className="mt-6 overflow-x-auto">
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
                  {campaignBills.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-2 py-4 text-slate-500">
                        No payment links in this campaign yet.
                      </td>
                    </tr>
                  ) : (
                    campaignBills.map((b) => (
                      <tr key={b.id} className="border-t">
                        <td className="px-2 py-2">
                          <p className="font-medium">{b.title}</p>
                          <p className="text-xs text-slate-500">
                            {b.student_name
                              ? `Student: ${b.student_name}`
                              : b.payer_name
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
        ) : null}

        {isAdmin ? (
          <section className="rounded-xl border bg-white p-5">
            <h2 className="font-semibold text-hh-dark">Create a Campaign</h2>
            <p className="mt-1 text-sm text-slate-600">
              One per purpose (field trip, dues, banquet). Optionally invite a
              coach, teacher, or staff as co-organizer for this campaign only.
              Start/end dates are optional (Central Time).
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
                    router.refresh();
                    if (res.inviteUrl) {
                      await navigator.clipboard
                        .writeText(res.inviteUrl)
                        .catch(() => undefined);
                      if (res.emailSent) {
                        return "Campaign created. Co-organizer invite emailed (link also copied).";
                      }
                      if (res.emailSkipped) {
                        return `Campaign created. Invite email not configured on server — link copied: ${res.inviteUrl}`;
                      }
                      return `Campaign created. Invite link copied: ${res.inviteUrl}${
                        res.emailError ? ` (email: ${res.emailError})` : ""
                      }`;
                    }
                    return "Campaign created. Click it under Current Campaigns to open.";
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
              <p className="mt-1 text-xs text-slate-500">
                They only get access to this campaign — not your whole payment
                account. We email them invite instructions when you create.
              </p>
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
