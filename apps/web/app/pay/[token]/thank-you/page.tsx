import Link from "next/link";
import Stripe from "stripe";
import { BRAND } from "@/lib/brand";
import { recordProgramPaymentFromCheckoutSession } from "@/lib/record-program-payment-from-checkout";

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

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border bg-white p-8 text-center">
        <h1 className="text-2xl font-bold text-hh-dark">Payment received</h1>
        <p className="mt-2 text-sm text-slate-600">
          This was a program payment, not a charitable donation.
        </p>
        {amount != null ? (
          <p className="mt-4 text-2xl font-semibold tabular-nums">
            ${amount.toFixed(2)}
          </p>
        ) : null}
        <p className="mt-6 text-sm">
          <Link href={`/pay/${params.token}`} className="text-hh-primary underline">
            Back to payment page
          </Link>
        </p>
        <p className="mt-8 text-xs text-slate-400">{BRAND.name}</p>
      </div>
    </div>
  );
}
