import { NextResponse } from "next/server";
import Stripe from "stripe";
import { HH_PRODUCT_PROGRAM_PAYMENT } from "@heart-and-hustle/shared";
import { recordDonationFromCheckoutSession } from "@/lib/record-donation-from-checkout";
import { recordProgramPaymentFromCheckoutSession } from "@/lib/record-program-payment-from-checkout";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const sk = process.env.STRIPE_SECRET_KEY;
  if (!secret || !sk) {
    return NextResponse.json({ error: "Not configured" }, { status: 500 });
  }

  const sig = request.headers.get("stripe-signature");
  if (!sig) {
    return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  }

  const stripe = new Stripe(sk);
  const raw = await request.text();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(raw, sig, secret);
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data.object as Stripe.Checkout.Session;
    const product = session.metadata?.hh_product;
    const result =
      product === HH_PRODUCT_PROGRAM_PAYMENT
        ? await recordProgramPaymentFromCheckoutSession(session, stripe)
        : await recordDonationFromCheckoutSession(session, stripe);
    if (result.error) {
      console.error("checkout insert", result.error);
      return NextResponse.json({ error: result.error }, { status: 500 });
    }
  }

  if (
    event.type === "charge.refunded" ||
    event.type === "refund.updated"
  ) {
    const { markProgramPaymentRefundedByStripePaymentId } = await import(
      "@/lib/mark-program-payment-refunded"
    );
    if (event.type === "charge.refunded") {
      const charge = event.data.object as Stripe.Charge;
      const pi =
        typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : charge.payment_intent?.id;
      if (pi && charge.refunded) {
        const refundId =
          typeof charge.refunds?.data?.[0]?.id === "string"
            ? charge.refunds.data[0].id
            : null;
        await markProgramPaymentRefundedByStripePaymentId({
          stripePaymentId: pi,
          stripeRefundId: refundId,
        });
      }
    } else {
      const refund = event.data.object as Stripe.Refund;
      if (refund.status === "succeeded") {
        const pi =
          typeof refund.payment_intent === "string"
            ? refund.payment_intent
            : refund.payment_intent?.id;
        if (pi) {
          const intent = await stripe.paymentIntents.retrieve(pi, {
            expand: ["latest_charge"],
          });
          const charge =
            intent.latest_charge && typeof intent.latest_charge !== "string"
              ? intent.latest_charge
              : null;
          if (charge?.refunded) {
            await markProgramPaymentRefundedByStripePaymentId({
              stripePaymentId: pi,
              stripeRefundId: refund.id,
            });
          }
        }
      }
    }
  }

  if (event.type === "account.updated") {
    const acct = event.data.object as Stripe.Account;
    const paymentAccountId = acct.metadata?.payment_account_id;
    const fundraiserId = acct.metadata?.fundraiser_id;
    if (paymentAccountId || fundraiserId) {
      const { createAdminClient } = await import("@/lib/supabase/admin");
      const admin = createAdminClient();
      const connectFields = {
        stripe_connect_details_submitted: Boolean(acct.details_submitted),
        stripe_connect_charges_enabled: Boolean(acct.charges_enabled),
        stripe_connect_payouts_enabled: Boolean(acct.payouts_enabled),
      };
      if (paymentAccountId) {
        await admin
          .from("payment_accounts")
          .update(connectFields)
          .eq("id", paymentAccountId)
          .eq("stripe_connect_account_id", acct.id);
      }
      if (fundraiserId) {
        await admin
          .from("fundraisers")
          .update(connectFields)
          .eq("id", fundraiserId)
          .eq("stripe_connect_account_id", acct.id);
      }
    }
  }

  return NextResponse.json({ received: true });
}
