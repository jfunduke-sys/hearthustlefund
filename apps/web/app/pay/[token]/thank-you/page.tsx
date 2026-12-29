import Link from "next/link";
import Stripe from "stripe";
import { BRAND } from "@/lib/brand";
import { AppStoreLinks } from "@/components/app-store-links";
import { recordProgramPaymentFromCheckoutSession } from "@/lib/record-program-payment-from-checkout";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadEventTicketByBillId } from "@/lib/event-tickets";
import { publicLightShowStateForCampaign } from "@/lib/light-show-server";
import { formatAdmitCodeDisplay } from "@heart-and-hustle/shared";
import { loadPublicPassesForBill } from "@/lib/event-passes";
import { EventPassCards } from "@/components/event-pass-cards";
import { saveTicketPrompt } from "@/components/save-ticket-prompt";
import { loadTicketPurchase } from "@/lib/ticket-receipt";

export default async function PayThankYouPage({
  params,
  searchParams,
}: {
  params: { token: string };
  searchParams: { session_id?: string };
}) {
  let amount: number | null = null;
  if (searchParams.session_id && process.env.STRIPE_SECRET_KEY) {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    try {
      const session = await stripe.checkout.sessions.retrieve(
        searchParams.session_id
      );
      if (session.amount_total != null) amount = session.amount_total / 100;
      const recorded = await recordProgramPaymentFromCheckoutSession(
        session,
        stripe
      );
      if (recorded.error) {
        console.error("[pay thank-you]", recorded.error);
      }
    } catch {
      /* ignore */
    }
  }

  const admin = createAdminClient();
  const { data: bill } = await admin
    .from("program_bills")
    .select("id, status, payment_campaign_id")
    .eq("unique_link_token", params.token)
    .maybeSingle();
  const loadedTicket =
    bill?.id && bill.status === "paid"
      ? await loadEventTicketByBillId(bill.id as string)
      : null;
  const ticket =
    loadedTicket && loadedTicket.status !== "void" ? loadedTicket : null;
  const lightShow = bill?.payment_campaign_id
    ? await publicLightShowStateForCampaign(bill.payment_campaign_id as string)
    : null;

  const passes = ticket ? await loadPublicPassesForBill(bill!.id as string) : null;
  const accountPrompt = ticket ? await saveTicketPrompt(params.token) : null;
  let receiptEmail: string | null = null;
  if (ticket) {
    const { data: sent } = await admin
      .from("event_tickets")
      .select("ticket_email_sent_at")
      .eq("id", ticket.id)
      .maybeSingle();
    if (sent?.ticket_email_sent_at) {
      receiptEmail = (await loadTicketPurchase(admin, { billId: bill!.id as string })).email;
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border bg-white p-8 text-center">
        <h1 className="text-2xl font-bold text-hh-dark">Payment Received</h1>
        <p className="mt-2 text-sm text-slate-600">
          This was a program payment, not a charitable donation.
        </p>
        {amount != null ? (
          <p className="mt-4 text-2xl font-semibold tabular-nums">
            ${amount.toFixed(2)}
          </p>
        ) : null}
        {passes ? (
          <div className="mt-6">
            <EventPassCards initial={passes} />
          </div>
        ) : ticket ? (
          <div className="mt-6 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
            <p className="text-sm font-semibold text-emerald-900">
              Your admit code
            </p>
            <p className="font-mono text-2xl font-bold tracking-wider text-hh-dark">
              {formatAdmitCodeDisplay(ticket.admitCode)}
            </p>
            <p className="text-sm text-slate-600">
              Show this at the door. It can be scanned once.
            </p>
            <Link
              href={`/admit/${encodeURIComponent(ticket.admitCode)}`}
              className="inline-block text-sm text-hh-primary underline"
            >
              Open ticket QR
            </Link>
            {lightShow?.enabled ? (
              <>
                <p className="text-sm text-slate-600">
                  Save this ticket on your phone for the door and the flashlight
                  show.
                </p>
                <Link
                  href={`/show/${encodeURIComponent(lightShow.joinCode)}`}
                  className="block text-sm text-hh-primary underline"
                >
                  Join the flashlight show
                </Link>
              </>
            ) : null}
          </div>
        ) : null}
        {receiptEmail ? (
          <p className="mt-4 break-words text-sm text-slate-600">
            We emailed your ticket receipt to <strong>{receiptEmail}</strong>.
          </p>
        ) : null}
        {accountPrompt ? <div className="mt-6">{accountPrompt}</div> : null}
        <div className="mt-6">
          <AppStoreLinks description="Download the app to keep this payment, ticket, and event details in one place." />
        </div>
        <p className="mt-6 text-sm">
          <Link href={`/pay/${params.token}`} className="text-hh-primary underline">
            Back to Payment Page
          </Link>
        </p>
        <p className="mt-8 text-xs text-slate-400">{BRAND.name}</p>
      </div>
    </div>
  );
}
