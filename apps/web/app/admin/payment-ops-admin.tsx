"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  computePaymentCampaignBalance,
  type PaymentCampaignStatus,
} from "@heart-and-hustle/shared";
import {
  adminClosePaymentCampaign,
  adminCreatePaymentCampaign,
  adminRefreshPaymentAccountConnect,
  adminReopenPaymentCampaign,
  adminRequestCampaignPayout,
  adminSetPaymentAccountStatus,
} from "@/app/actions/admin-payment-ops";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { PayoutChooser } from "@/components/payout-chooser";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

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

export function PaymentOpsAdmin({
  accounts,
  campaigns,
  mode = "campaigns",
  campaignStatus,
  accountStatus,
  hideCreate = false,
}: {
  accounts: AdminPaymentAccountRow[];
  campaigns: AdminPaymentCampaignRow[];
  mode?: "campaigns" | "accounts";
  campaignStatus?: "open" | "closed";
  accountStatus?: "active" | "closed";
  hideCreate?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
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
            ? "Assist organization setup, Connect payouts, members, and account status. Open Assist to create a payment campaign, event, or fundraiser."
            : "Create, edit, close, reopen, or payout payment campaigns for an organization."}
        </p>
        {err ? <p className="mt-2 text-sm text-red-600">{err}</p> : null}
        {msg ? <p className="mt-2 text-sm text-emerald-700">{msg}</p> : null}
      </div>

      {mode === "campaigns" &&
      !hideCreate &&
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
              <span className="mt-1 block text-xs text-slate-500">
                Minimum ${MIN_DONATION_DOLLARS.toFixed(2)}
              </span>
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
                      {a.status === "active" ? (
                        <Button size="sm" variant="outline" asChild>
                          <Link href={`/admin/organizations/${a.id}#create`}>
                            Create
                          </Link>
                        </Button>
                      ) : null}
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
                <th className="px-3 py-2">Collected</th>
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
                        <Button size="sm" variant="outline" asChild>
                          <Link href={`/admin/payments/${c.id}`}>Open</Link>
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
