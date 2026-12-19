"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  computePaymentCampaignBalance,
  type PaymentCampaignStatus,
} from "@heart-and-hustle/shared";
import {
  adminCancelProgramBill,
  adminClosePaymentCampaign,
  adminCreatePaymentCampaign,
  adminGetCampaignDetail,
  adminMarkPaymentCampaignCheckPaid,
  adminRefreshPaymentAccountConnect,
  adminReopenPaymentCampaign,
  adminRequestCampaignPayout,
  adminSetPaymentAccountStatus,
  adminUpdatePaymentCampaign,
} from "@/app/actions/admin-payment-ops";
import { PayoutChooser } from "@/components/payout-chooser";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type AdminPaymentAccountRow = {
  id: string;
  organization_name: string;
  program_name: string;
  status: string;
  stripe_connect_account_id: string | null;
  stripe_connect_payouts_enabled: boolean;
  created_at: string;
  owner_email: string | null;
  member_count: number;
};

export type AdminPaymentCampaignRow = {
  id: string;
  payment_account_id: string;
  title: string;
  description: string | null;
  status: PaymentCampaignStatus;
  last_payout_amount: number | null;
  last_payout_at: string | null;
  created_at: string;
  organization_name: string;
  program_name: string;
  account_status: string;
  campaignTotal: number;
  netBalance: number;
};

type DetailState = Awaited<ReturnType<typeof adminGetCampaignDetail>> | null;

export function PaymentOpsAdmin({
  accounts,
  campaigns,
  mode = "campaigns",
  campaignStatus,
  accountStatus,
}: {
  accounts: AdminPaymentAccountRow[];
  campaigns: AdminPaymentCampaignRow[];
  mode?: "campaigns" | "accounts";
  campaignStatus?: "open" | "closed";
  accountStatus?: "active" | "closed";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailState>(null);
  const [payoutFor, setPayoutFor] = useState<AdminPaymentCampaignRow | null>(
    null
  );
  const [filterAccountId, setFilterAccountId] = useState<string>("all");

  const visibleAccounts = useMemo(() => {
    if (accountStatus === "closed") {
      return accounts.filter((a) => a.status === "cancelled");
    }
    if (accountStatus === "active") {
      return accounts.filter(
        (a) => a.status === "active" || a.status === "suspended"
      );
    }
    return accounts;
  }, [accounts, accountStatus]);

  const filteredCampaigns = useMemo(() => {
    const byStatus = campaignStatus
      ? campaigns.filter((c) => c.status === campaignStatus)
      : campaigns;
    return filterAccountId === "all"
      ? byStatus
      : byStatus.filter((c) => c.payment_account_id === filterAccountId);
  }, [campaigns, campaignStatus, filterAccountId]);

  const [createAccountId, setCreateAccountId] = useState(
    accounts.find((a) => a.status === "active")?.id ?? ""
  );
  const [createTitle, setCreateTitle] = useState("");
  const [createAmountDue, setCreateAmountDue] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editAmountDue, setEditAmountDue] = useState("");
  const [editDescription, setEditDescription] = useState("");

  function run(fn: () => Promise<string>) {
    setErr(null);
    setMsg(null);
    start(async () => {
      try {
        setMsg(await fn());
        router.refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Failed");
      }
    });
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-lg font-semibold text-hh-dark">
          {mode === "accounts"
            ? accountStatus === "closed"
              ? "Closed Organization Accounts"
              : "Active Registered Organizations"
            : campaignStatus === "closed"
              ? "Closed Payment Campaigns"
              : campaignStatus === "open"
                ? "Active Payment Campaigns"
                : "Payment Campaigns"}
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          {mode === "accounts"
            ? "Assist organization setup, Connect payouts, members, and account status."
            : "Create, edit, close, reopen, or payout payment campaigns for an organization."}
        </p>
        {err ? <p className="mt-2 text-sm text-red-600">{err}</p> : null}
        {msg ? <p className="mt-2 text-sm text-emerald-700">{msg}</p> : null}
      </div>

      {mode === "campaigns" &&
      campaignStatus !== "closed" &&
      accounts.some((a) => a.status === "active") ? (
        <section className="rounded-lg border bg-white p-4">
          <h3 className="font-semibold text-hh-dark">Create payment campaign</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <label className="text-sm">
              Organization
              <select
                className="mt-1 w-full rounded-md border px-2 py-2"
                value={createAccountId}
                onChange={(e) => setCreateAccountId(e.target.value)}
              >
                <option value="">Select organization</option>
                {accounts
                  .filter((a) => a.status === "active")
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.organization_name} · {a.program_name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="text-sm">
              Campaign name
              <input
                className="mt-1 w-full rounded-md border px-2 py-2"
                value={createTitle}
                onChange={(e) => setCreateTitle(e.target.value)}
              />
            </label>
            <label className="text-sm">
              Amount due per participant
              <input
                className="mt-1 w-full rounded-md border px-2 py-2"
                value={createAmountDue}
                onChange={(e) => setCreateAmountDue(e.target.value)}
                inputMode="decimal"
              />
            </label>
          </div>
          <Button
            className="mt-3"
            disabled={pending || !createAccountId}
            onClick={() =>
              run(async () => {
                await adminCreatePaymentCampaign({
                  paymentAccountId: createAccountId,
                  title: createTitle,
                  amountDue: Number(createAmountDue),
                });
                setCreateTitle("");
                setCreateAmountDue("");
                return "Payment campaign created.";
              })
            }
          >
            Create Campaign
          </Button>
        </section>
      ) : null}

      {mode === "accounts" ? (
      <section className="overflow-x-auto rounded-lg border bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-3 py-2">Organization</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Connect</th>
              <th className="px-3 py-2">Owner / members</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {visibleAccounts.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-slate-500">
                  No organization accounts in this list.
                </td>
              </tr>
            ) : (
              visibleAccounts.map((a) => (
                <tr key={a.id} className="border-t">
                  <td className="px-3 py-2">
                    <Link
                      href={`/admin/organizations/${a.id}`}
                      className="font-medium text-hh-primary underline-offset-2 hover:underline"
                    >
                      {a.organization_name}
                    </Link>
                    <p className="text-xs text-slate-500">{a.program_name}</p>
                  </td>
                  <td className="px-3 py-2 capitalize">
                    <Badge
                      variant={
                        a.status === "active"
                          ? "approved"
                          : a.status === "suspended"
                            ? "pending"
                            : "rejected"
                      }
                    >
                      {a.status}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {a.stripe_connect_payouts_enabled
                      ? "Payouts ready"
                      : a.stripe_connect_account_id
                        ? "Onboarding incomplete"
                        : "Not connected"}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {a.owner_email ?? "—"}
                    <br />
                    {a.member_count} member{a.member_count === 1 ? "" : "s"}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/admin/organizations/${a.id}`}>Assist</Link>
                      </Button>
                      {a.stripe_connect_account_id ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() =>
                            run(async () => {
                              const res =
                                await adminRefreshPaymentAccountConnect(a.id);
                              return res.payoutsEnabled
                                ? "Connect payouts enabled."
                                : "Connect status refreshed (payouts not ready yet).";
                            })
                          }
                        >
                          Refresh Connect
                        </Button>
                      ) : null}
                      {a.status === "active" ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={pending}
                          onClick={() =>
                            run(async () => {
                              await adminSetPaymentAccountStatus(
                                a.id,
                                "suspended"
                              );
                              return "Account suspended.";
                            })
                          }
                        >
                          Suspend
                        </Button>
                      ) : a.status === "suspended" ? (
                        <Button
                          size="sm"
                          disabled={pending}
                          onClick={() =>
                            run(async () => {
                              await adminSetPaymentAccountStatus(
                                a.id,
                                "active"
                              );
                              return "Account reactivated.";
                            })
                          }
                        >
                          Reactivate
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
      ) : null}

      {mode === "campaigns" ? (
      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h4 className="font-semibold text-hh-dark">Campaigns</h4>
          <label className="text-sm text-slate-600">
            Filter account{" "}
            <select
              className="ml-2 rounded-md border px-2 py-1 text-sm"
              value={filterAccountId}
              onChange={(e) => setFilterAccountId(e.target.value)}
            >
              <option value="all">All</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.organization_name} · {a.program_name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Campaign</th>
                <th className="px-3 py-2">Organization</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Total</th>
                <th className="px-3 py-2">Net</th>
                <th className="px-3 py-2">Last Payout</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {filteredCampaigns.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-slate-500">
                    No campaigns yet.
                  </td>
                </tr>
              ) : (
                filteredCampaigns.map((c) => (
                  <tr key={c.id} className="border-t">
                    <td className="px-3 py-2 font-medium">
                      {c.title}
                      <Link
                        href={`/admin/organizations/${c.payment_account_id}`}
                        className="mt-1 block text-xs font-normal text-hh-primary underline-offset-2 hover:underline"
                      >
                        Organization assist
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {c.organization_name}
                      <br />
                      <span className="text-slate-500">{c.program_name}</span>
                    </td>
                    <td className="px-3 py-2 capitalize">
                      <Badge
                        variant={c.status === "open" ? "approved" : "secondary"}
                      >
                        {c.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 tabular-nums">
                      ${c.campaignTotal.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 tabular-nums">
                      ${c.netBalance.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-xs">
                      {c.last_payout_amount != null
                        ? `$${Number(c.last_payout_amount).toFixed(2)}`
                        : "—"}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pending}
                          onClick={() =>
                            run(async () => {
                              const d = await adminGetCampaignDetail(c.id);
                              setDetail(d);
                              setEditTitle(d.campaign.title ?? "");
                              setEditAmountDue(
                                d.campaign.amount_due != null
                                  ? String(d.campaign.amount_due)
                                  : ""
                              );
                              setEditDescription(d.campaign.description ?? "");
                              return "Campaign detail loaded.";
                            })
                          }
                        >
                          Manage
                        </Button>
                        {c.status === "open" ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={pending}
                            onClick={() =>
                              run(async () => {
                                await adminClosePaymentCampaign(c.id);
                                return "Campaign closed.";
                              })
                            }
                          >
                            Close
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={pending}
                            onClick={() =>
                              run(async () => {
                                await adminReopenPaymentCampaign(c.id);
                                return "Campaign reopened.";
                              })
                            }
                          >
                            Reopen
                          </Button>
                        )}
                        {c.netBalance > 0 ? (
                          <Button
                            size="sm"
                            disabled={pending}
                            onClick={() => setPayoutFor(c)}
                          >
                            Get Payout
                          </Button>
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

      <Dialog
        open={!!detail}
        onOpenChange={() => {
          setDetail(null);
          setEditTitle("");
          setEditAmountDue("");
          setEditDescription("");
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {detail?.campaign.title ?? "Campaign"}
            </DialogTitle>
            <DialogDescription>
              {detail?.account?.organization_name} ·{" "}
              {detail?.account?.program_name} · Campaign total $
              {detail?.balance.campaignTotal.toFixed(2)} · Net $
              {detail?.balance.netBalance.toFixed(2)}
            </DialogDescription>
          </DialogHeader>

          {detail ? (
            <div className="space-y-6 text-sm">
              <section className="rounded-md border p-3">
                <h5 className="mb-2 font-semibold">Edit campaign</h5>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label>
                    Campaign name
                    <input
                      className="mt-1 w-full rounded-md border px-2 py-2"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                    />
                  </label>
                  <label>
                    Amount due
                    <input
                      className="mt-1 w-full rounded-md border px-2 py-2"
                      value={editAmountDue}
                      onChange={(e) => setEditAmountDue(e.target.value)}
                    />
                  </label>
                </div>
                <label className="mt-3 block">
                  Description
                  <textarea
                    className="mt-1 w-full rounded-md border px-2 py-2"
                    rows={3}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />
                </label>
                <Button
                  className="mt-3"
                  size="sm"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await adminUpdatePaymentCampaign({
                        paymentAccountId: detail.campaign.payment_account_id,
                        campaignId: detail.campaign.id,
                        title: editTitle,
                        description: editDescription,
                        amountDue: Number(editAmountDue),
                      });
                      const d = await adminGetCampaignDetail(detail.campaign.id);
                      setDetail(d);
                      return "Campaign updated.";
                    })
                  }
                >
                  Save Changes
                </Button>
              </section>
              <section>
                <h5 className="mb-2 font-semibold">Bills / pay links</h5>
                <ul className="divide-y rounded-md border">
                  {detail.bills.length === 0 ? (
                    <li className="px-3 py-3 text-slate-500">None</li>
                  ) : (
                    detail.bills.map((b) => (
                      <li
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                      >
                        <div>
                          <p className="font-medium">{b.title}</p>
                          <p className="text-xs text-slate-500">
                            {b.status} · due ${b.due.toFixed(2)} / paid $
                            {b.paid.toFixed(2)}
                            {b.payer_name ? ` · ${b.payer_name}` : ""}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <a
                            className="text-hh-primary underline"
                            href={`/pay/${encodeURIComponent(b.unique_link_token)}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open
                          </a>
                          {b.status !== "cancelled" && b.status !== "paid" ? (
                            <button
                              type="button"
                              className="text-red-600 underline"
                              disabled={pending}
                              onClick={() =>
                                run(async () => {
                                  await adminCancelProgramBill(b.id);
                                  const d = await adminGetCampaignDetail(
                                    detail.campaign.id
                                  );
                                  setDetail(d);
                                  return "Bill cancelled.";
                                })
                              }
                            >
                              Cancel
                            </button>
                          ) : null}
                        </div>
                      </li>
                    ))
                  )}
                </ul>
              </section>

              <section>
                <h5 className="mb-2 font-semibold">Payments received</h5>
                <ul className="divide-y rounded-md border">
                  {detail.payments.length === 0 ? (
                    <li className="px-3 py-3 text-slate-500">None</li>
                  ) : (
                    detail.payments.map((p) => (
                      <li key={p.id} className="px-3 py-2">
                        ${Number(p.amount).toFixed(2)} org · charged $
                        {Number(p.total_charged_amount ?? p.amount).toFixed(2)}
                        {p.payer_name ? ` · ${p.payer_name}` : ""}
                        <span className="block text-xs text-slate-500">
                          {p.created_at} · {p.stripe_payment_id}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              </section>

              <section>
                <h5 className="mb-2 font-semibold">Payouts</h5>
                <ul className="divide-y rounded-md border">
                  {detail.payouts.length === 0 ? (
                    <li className="px-3 py-3 text-slate-500">None</li>
                  ) : (
                    detail.payouts.map((p) => (
                      <li key={p.id} className="px-3 py-2">
                        {(p.method as string) === "check" ? "Check" : "Bank"} ·
                        gross ${Number(p.amount).toFixed(2)}
                        {Number(p.fee_amount) > 0
                          ? ` · fee $${Number(p.fee_amount).toFixed(2)}`
                          : ""}
                        {p.net_amount != null
                          ? ` · net $${Number(p.net_amount).toFixed(2)}`
                          : ""}{" "}
                        · {p.status}
                        {p.stripe_transfer_id
                          ? ` · ${p.stripe_transfer_id}`
                          : ""}
                        {p.failure_message ? (
                          <span className="block text-xs text-red-600">
                            {p.failure_message}
                          </span>
                        ) : null}
                        {p.method === "check" && p.status === "pending" ? (
                          <Button
                            size="sm"
                            className="mt-2"
                            disabled={pending}
                            onClick={() =>
                              run(async () => {
                                await adminMarkPaymentCampaignCheckPaid(p.id);
                                const d = await adminGetCampaignDetail(
                                  detail.campaign.id
                                );
                                setDetail(d);
                                return "Check marked paid.";
                              })
                            }
                          >
                            Mark check mailed
                          </Button>
                        ) : null}
                      </li>
                    ))
                  )}
                </ul>
              </section>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <PayoutChooser
        open={payoutFor != null}
        onOpenChange={(open) => {
          if (!open) setPayoutFor(null);
        }}
        grossAmount={payoutFor?.netBalance ?? 0}
        title={
          payoutFor
            ? `Admin payout · ${payoutFor.title}`
            : "Admin payout"
        }
        connectReady={
          payoutFor
            ? Boolean(
                accounts.find((a) => a.id === payoutFor.payment_account_id)
                  ?.stripe_connect_payouts_enabled
              )
            : false
        }
        pending={pending}
        onChoose={(method) => {
          const campaign = payoutFor;
          if (!campaign) return;
          setPayoutFor(null);
          run(async () => {
            const res = await adminRequestCampaignPayout(campaign.id, method);
            if (res.method === "check") {
              return `Check pending $${res.netAmount.toFixed(2)}.`;
            }
            return `Sent $${res.netAmount.toFixed(2)} (fee $${res.feeAmount.toFixed(2)}).`;
          });
        }}
      />
    </div>
  );
}

/** Server-side helper shape used by admin page when building campaign rows. */
export function buildCampaignRowBalances(input: {
  campaignId: string;
  collected: number[];
  paidOut: number[];
  lastPayoutAmount: number | null;
  lastPayoutAt: string | null;
}) {
  return computePaymentCampaignBalance({
    collectedAmounts: input.collected,
    paidOutAmounts: input.paidOut,
    lastPayoutAmount: input.lastPayoutAmount,
    lastPayoutAt: input.lastPayoutAt,
  });
}
