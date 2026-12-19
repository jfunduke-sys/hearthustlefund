import Link from "next/link";
import Stripe from "stripe";
import { BRAND } from "@/lib/brand";
import { recordProgramPaymentFromCheckoutSession } from "@/lib/record-program-payment-from-checkout";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadEventTicketByBillId } from "@/lib/event-tickets";
import { formatAdmitCodeDisplay } from "@heart-and-hustle/shared";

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
    .select("id, status")
    .eq("unique_link_token", params.token)
    .maybeSingle();
  const ticket =
    bill?.id && bill.status === "paid"
      ? await loadEventTicketByBillId(bill.id as string)
      : null;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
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
        {ticket ? (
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
          </div>
        ) : null}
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
