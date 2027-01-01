"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  adminCancelProgramBill,
  adminClosePaymentCampaign,
  adminGetCampaignDetail,
  adminGetProgramPaymentStripeRecord,
  adminMarkPaymentCampaignCheckPaid,
  adminRefundProgramPayment,
  adminReopenPaymentCampaign,
  adminRequestCampaignPayout,
  adminUpdatePaymentCampaign,
} from "@/app/actions/admin-payment-ops";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { PayoutChooser } from "@/components/payout-chooser";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Detail = Awaited<ReturnType<typeof adminGetCampaignDetail>>;
type StripeRecord = Awaited<
  ReturnType<typeof adminGetProgramPaymentStripeRecord>
>;

function statusBadge(label: string) {
  if (label === "Complete") return <Badge variant="approved">Complete</Badge>;
  if (label === "Refunded") return <Badge variant="rejected">Refunded</Badge>;
  if (label === "Cancelled") return <Badge variant="secondary">Cancelled</Badge>;
  return <Badge variant="pending">Pending</Badge>;
}

export default function AdminPaymentCampaignClient({
  initialDetail,
}: {
  initialDetail: Detail;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [detail, setDetail] = useState(initialDetail);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState(initialDetail.campaign.title ?? "");
  const [editAmountDue, setEditAmountDue] = useState(
    initialDetail.campaign.amount_due != null
      ? String(initialDetail.campaign.amount_due)
      : ""
  );
  const [editDescription, setEditDescription] = useState(
    initialDetail.campaign.description ?? ""
  );
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(
    null
  );
  const [stripeRecord, setStripeRecord] = useState<StripeRecord | null>(null);
  const [payoutOpen, setPayoutOpen] = useState(false);

  const selectedPayment =
    detail.payments.find((p) => p.id === selectedPaymentId) ?? null;

  function run(fn: () => Promise<string>) {
    setErr(null);
    setMsg(null);
    start(async () => {
      try {
        setMsg(await fn());
        const next = await adminGetCampaignDetail(detail.campaign.id);
        setDetail(next);
        router.refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Failed");
      }
    });
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-hh-primary">SuperAdmin</p>
            <h1 className="text-2xl font-semibold text-hh-dark">
              {detail.campaign.title}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {detail.account?.organization_name} · {detail.account?.program_name}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link
                href={
                  detail.campaign.status === "closed"
                    ? "/admin/payments?status=closed"
                    : "/admin/payments?status=open"
                }
              >
                Back to campaigns
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/admin/organizations/${detail.campaign.payment_account_id}`}>
                Organization assist
              </Link>
            </Button>
          </div>
        </div>

        {err ? <p className="text-sm text-red-600">{err}</p> : null}
        {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-slate-600">
                Collected
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold tabular-nums text-hh-dark">
                ${detail.balance.campaignTotal.toFixed(2)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Active payments, refunds excluded
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-slate-600">
                Refunded
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold tabular-nums text-hh-dark">
                ${detail.refundedTotal.toFixed(2)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-slate-600">
                Paid out
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold tabular-nums text-hh-dark">
                ${detail.balance.totalPaidOut.toFixed(2)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-slate-600">
                Net balance
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold tabular-nums text-hh-dark">
                ${detail.balance.netBalance.toFixed(2)}
              </p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              Campaign
              <Badge
                variant={
                  detail.campaign.status === "open" ? "approved" : "secondary"
                }
              >
                {detail.campaign.status}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="campaign-title">Campaign name</Label>
                <Input
                  id="campaign-title"
                  className="mt-1"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="campaign-amount">Amount due</Label>
                <Input
                  id="campaign-amount"
                  className="mt-1"
                  value={editAmountDue}
                  onChange={(e) => setEditAmountDue(e.target.value)}
                />
                {detail.campaign.kind !== "event" ? (
                  <p className="mt-1 text-xs text-slate-500">
                    Minimum ${MIN_DONATION_DOLLARS.toFixed(2)}
                  </p>
                ) : null}
              </div>
            </div>
            <div>
              <Label htmlFor="campaign-description">Description</Label>
              <Textarea
                id="campaign-description"
                className="mt-1"
                rows={3}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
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
                    return "Campaign updated.";
                  })
                }
              >
                Save changes
              </Button>
              {detail.campaign.status === "open" ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await adminClosePaymentCampaign(detail.campaign.id);
                      return "Campaign closed.";
                    })
                  }
                >
                  Close campaign
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await adminReopenPaymentCampaign(detail.campaign.id);
                      return "Campaign reopened.";
                    })
                  }
                >
                  Reopen campaign
                </Button>
              )}
              {detail.balance.netBalance > 0 ? (
                <Button disabled={pending} onClick={() => setPayoutOpen(true)}>
                  Get payout
                </Button>
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Payment links</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">Participant</th>
                  <th className="px-2 py-2">Link</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Due / paid</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {detail.bills.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-2 py-6 text-slate-500">
                      No payment links yet.
                    </td>
                  </tr>
                ) : (
                  detail.bills.map((b) => (
                    <tr key={b.id} className="border-t">
                      <td className="px-2 py-2 font-medium">
                        {b.participantName}
                      </td>
                      <td className="px-2 py-2">{b.title}</td>
                      <td className="px-2 py-2">{statusBadge(b.statusLabel)}</td>
                      <td className="px-2 py-2 tabular-nums">
                        ${b.due.toFixed(2)} / ${b.paid.toFixed(2)}
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex flex-wrap gap-2">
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
                                  return "Payment link cancelled.";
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
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Payments</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">Participant</th>
                  <th className="px-2 py-2">Payer</th>
                  <th className="px-2 py-2">Amount</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">When</th>
                </tr>
              </thead>
              <tbody>
                {detail.payments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-2 py-6 text-slate-500">
                      No payments yet.
                    </td>
                  </tr>
                ) : (
                  detail.payments.map((p) => (
                    <tr
                      key={p.id}
                      className="cursor-pointer border-t hover:bg-slate-50"
                      onClick={() => {
                        setSelectedPaymentId(p.id);
                        setStripeRecord(null);
                        start(async () => {
                          try {
                            setStripeRecord(
                              await adminGetProgramPaymentStripeRecord(p.id)
                            );
                          } catch (e) {
                            setErr(
                              e instanceof Error
                                ? e.message
                                : "Could not load the Stripe record."
                            );
                          }
                        });
                      }}
                    >
                      <td className="px-2 py-2 font-medium">
                        {p.participantName}
                      </td>
                      <td className="px-2 py-2">
                        <p>{p.payerName}</p>
                        {p.payer_email ? (
                          <p className="text-xs text-slate-500">{p.payer_email}</p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 tabular-nums">
                        ${Number(p.amount).toFixed(2)}
                        <span className="block text-xs text-slate-500">
                          charged $
                          {Number(p.total_charged_amount ?? p.amount).toFixed(2)}
                        </span>
                      </td>
                      <td className="px-2 py-2">{statusBadge(p.statusLabel)}</td>
                      <td className="px-2 py-2 text-xs text-slate-600">
                        {p.created_at
                          ? new Date(p.created_at).toLocaleString()
                          : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <p className="mt-3 text-xs text-slate-500">
              Click a payment to open the Stripe record and refund options.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Payouts</CardTitle>
          </CardHeader>
          <CardContent>
            {detail.payouts.length === 0 ? (
              <p className="text-sm text-slate-500">No payouts yet.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {detail.payouts.map((p) => (
                  <li key={p.id} className="px-3 py-2 text-sm">
                    {(p.method as string) === "check" ? "Check" : "Bank"} · gross $
                    {Number(p.amount).toFixed(2)}
                    {Number(p.fee_amount) > 0
                      ? ` · fee $${Number(p.fee_amount).toFixed(2)}`
                      : ""}
                    {p.net_amount != null
                      ? ` · net $${Number(p.net_amount).toFixed(2)}`
                      : ""}{" "}
                    · {p.status}
                    {p.stripe_transfer_id ? ` · ${p.stripe_transfer_id}` : ""}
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
                            return "Check marked paid.";
                          })
                        }
                      >
                        Mark check mailed
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </main>

      <Dialog
        open={!!selectedPayment}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedPaymentId(null);
            setStripeRecord(null);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Payment record</DialogTitle>
            <DialogDescription>
              {selectedPayment
                ? `${selectedPayment.participantName} · ${selectedPayment.payerName}`
                : "Stripe payment"}
            </DialogDescription>
          </DialogHeader>
          {selectedPayment ? (
            <div className="space-y-3 text-sm">
              <p>
                Status: {selectedPayment.statusLabel} · $
                {Number(selectedPayment.amount).toFixed(2)} to the organization
              </p>
              {stripeRecord ? (
                <div className="space-y-1 rounded-md border p-3">
                  <p>Stripe status: {stripeRecord.status ?? "—"}</p>
                  <p>
                    Charged: $
                    {Number(stripeRecord.amount ?? 0).toFixed(2)}{" "}
                    {stripeRecord.currency?.toUpperCase()}
                  </p>
                  <p>PaymentIntent: {stripeRecord.paymentIntentId ?? "—"}</p>
                  <p>Charge: {stripeRecord.chargeId ?? "—"}</p>
                  <p>Receipt email: {stripeRecord.receiptEmail ?? "—"}</p>
                  {stripeRecord.refunds.length > 0 ? (
                    <p>
                      Stripe refunds:{" "}
                      {stripeRecord.refunds
                        .map(
                          (r) =>
                            `${r.id} $${r.amount.toFixed(2)} (${r.status ?? "—"})`
                        )
                        .join(", ")}
                    </p>
                  ) : (
                    <p>Stripe refunds: none</p>
                  )}
                  {stripeRecord.failureMessage ? (
                    <p className="text-red-600">{stripeRecord.failureMessage}</p>
                  ) : null}
                  <a
                    className="inline-block text-hh-primary underline"
                    href={stripeRecord.dashboardUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open in Stripe
                  </a>
                </div>
              ) : (
                <p className="text-slate-500">Loading Stripe record…</p>
              )}
              {selectedPayment.canRefund ? (
                <Button
                  disabled={pending}
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Refund the full amount charged to the payer ($${Number(
                          selectedPayment.amount
                        ).toFixed(2)} plus any electronic payment fees)?`
                      )
                    ) {
                      return;
                    }
                    run(async () => {
                      await adminRefundProgramPayment(selectedPayment.id);
                      setSelectedPaymentId(null);
                      setStripeRecord(null);
                      return "Refund issued. The full amount charged was returned to the payer.";
                    });
                  }}
                >
                  Refund
                </Button>
              ) : selectedPayment.refunded_at ? (
                <p className="text-slate-500">This payment was already refunded.</p>
              ) : (
                <p className="text-slate-500">
                  Refund is not available because this amount is already in a
                  payout.
                </p>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <PayoutChooser
        open={payoutOpen}
        onOpenChange={setPayoutOpen}
        grossAmount={detail.balance.netBalance}
        title={`Admin payout · ${detail.campaign.title}`}
        connectReady={Boolean(detail.account?.stripe_connect_payouts_enabled)}
        pending={pending}
        onChoose={(method) => {
          setPayoutOpen(false);
          run(async () => {
            const res = await adminRequestCampaignPayout(
              detail.campaign.id,
              method
            );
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
