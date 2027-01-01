import Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { HH_PRODUCT_PROGRAM_PAYMENT, personNameFromParts } from "@heart-and-hustle/shared";
import {
  fetchStripeFeeCentsForPaymentIntent,
  isStripePaymentIntentId,
} from "@/lib/stripe-donation-fee";
import { issueEventTicketForPaidBill } from "@/lib/event-tickets";
import { fulfillDoubleOrder } from "@/lib/event-pass-ops";

export async function recordProgramPaymentFromCheckoutSession(
  session: Stripe.Checkout.Session,
  stripe?: Stripe
): Promise<{ inserted: boolean; skipped: boolean; error?: string }> {
  const md = session.metadata ?? {};
  if (md.hh_product !== HH_PRODUCT_PROGRAM_PAYMENT) {
    return { inserted: false, skipped: true };
  }

  const billId = md.bill_id;
  const fundraiserId = md.fundraiser_id || null;
  const paymentAccountId = md.payment_account_id || null;
  if (!billId || (!fundraiserId && !paymentAccountId)) {
    return { inserted: false, skipped: true };
  }

  const paid =
    session.payment_status === "paid" ||
    session.payment_status === "no_payment_required";
  if (!paid) {
    return { inserted: false, skipped: true };
  }

  const paymentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? session.id;

  const admin = createAdminClient();
  const existingFull = await admin
    .from("program_payments")
    .select("id, bill_id, refunded_at")
    .eq("stripe_payment_id", paymentId)
    .maybeSingle();
  const existing = existingFull.error?.message.includes("refunded_at")
    ? (
        await admin
          .from("program_payments")
          .select("id, bill_id")
          .eq("stripe_payment_id", paymentId)
          .maybeSingle()
      ).data
    : existingFull.data;
  if (existing) {
    if ("refunded_at" in existing && existing.refunded_at) {
      return { inserted: false, skipped: false };
    }
    const existingBillId = (existing.bill_id as string | null) || billId;
    if (existingBillId) {
      try {
        if (md.double_order_id) {
          await fulfillDoubleOrder({
            orderId: md.double_order_id,
            billId: existingBillId,
            paymentId: existing.id as string,
          });
          return { inserted: false, skipped: false };
        }
        await issueEventTicketForPaidBill({
          billId: existingBillId,
          paymentId: existing.id as string,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Could not issue ticket.";
        console.error("[event ticket]", message);
        return { inserted: false, skipped: false, error: message };
      }
    }
    return { inserted: false, skipped: false };
  }

  const { data: bill } = await admin
    .from("program_bills")
    .select(
      "id, status, fundraiser_id, payment_account_id, payment_campaign_id, payment_campaign_participant_id, student_name, student_first_name, student_last_name"
    )
    .eq("id", billId)
    .maybeSingle();
  if (!bill) {
    return { inserted: false, skipped: true, error: "Unknown bill." };
  }
  if (paymentAccountId && bill.payment_account_id !== paymentAccountId) {
    return { inserted: false, skipped: true, error: "Unknown bill." };
  }
  if (
    !paymentAccountId &&
    fundraiserId &&
    bill.fundraiser_id !== fundraiserId
  ) {
    return { inserted: false, skipped: true, error: "Unknown bill." };
  }
  if (bill.status === "cancelled") {
    return { inserted: false, skipped: true, error: "Bill was cancelled." };
  }

  const stripeForFees =
    stripe ??
    (process.env.STRIPE_SECRET_KEY
      ? new Stripe(process.env.STRIPE_SECRET_KEY)
      : null);

  let feeCents: number | null = null;
  if (stripeForFees && isStripePaymentIntentId(paymentId)) {
    feeCents = await fetchStripeFeeCentsForPaymentIntent(
      stripeForFees,
      paymentId
    );
  }

  const orgCents = Number(md.org_allocation_cents || md.amount_cents || 0);
  const statedCents = Number(md.stated_amount_cents || orgCents);
  const epfCents = Number(md.electronic_payment_fee_cents || 0);
  const totalCents = Number(
    md.total_charged_cents || session.amount_total || orgCents
  );

  const studentName =
    (md.student_name || "").trim() ||
    (typeof bill.student_name === "string" ? bill.student_name.trim() : "") ||
    null;
  const studentParts = personNameFromParts({
    firstName: md.student_first_name || bill.student_first_name,
    lastName: md.student_last_name || bill.student_last_name,
    fullName: studentName,
  });
  const payerParts = personNameFromParts({
    firstName: md.payer_first_name,
    lastName: md.payer_last_name,
    fullName: md.payer_name,
  });
  const participantId =
    (md.payment_campaign_participant_id || "").trim() ||
    (typeof bill.payment_campaign_participant_id === "string"
      ? bill.payment_campaign_participant_id
      : null) ||
    null;

  const paymentRow = {
    bill_id: billId,
    fundraiser_id: bill.fundraiser_id || fundraiserId || null,
    payment_account_id: bill.payment_account_id || paymentAccountId || null,
    payment_campaign_id: bill.payment_campaign_id || md.payment_campaign_id || null,
    payment_campaign_participant_id: participantId,
    student_name: studentName,
    student_first_name: studentParts.firstName || null,
    student_last_name: studentParts.lastName || null,
    stripe_payment_id: paymentId,
    stripe_fee_cents: feeCents,
    amount: orgCents / 100,
    stated_amount: statedCents / 100,
    electronic_payment_fee_amount: epfCents / 100,
    fee_payment_mode: md.fee_payment_mode || null,
    total_charged_amount: totalCents / 100,
    checkout_payment_method: md.checkout_payment_method || null,
    payer_name: payerParts.fullName || (md.payer_name || "").trim() || null,
    payer_first_name: payerParts.firstName || null,
    payer_last_name: payerParts.lastName || null,
    payer_email: (md.payer_email || "").trim() || null,
    payer_phone: (md.payer_phone || "").trim() || null,
  };

  let insErr = (await admin.from("program_payments").insert(paymentRow)).error;
  if (
    insErr &&
    (insErr.message.includes("student_first_name") ||
      insErr.message.includes("student_last_name") ||
      insErr.message.includes("payer_first_name") ||
      insErr.message.includes("payer_last_name"))
  ) {
    insErr = (
      await admin.from("program_payments").insert({
        ...paymentRow,
        student_first_name: undefined,
        student_last_name: undefined,
        payer_first_name: undefined,
        payer_last_name: undefined,
      })
    ).error;
  }
  if (
    insErr &&
    (insErr.message.includes("student_name") ||
      insErr.message.includes("payment_campaign_participant_id"))
  ) {
    const legacyRow = {
      bill_id: paymentRow.bill_id,
      fundraiser_id: paymentRow.fundraiser_id,
      payment_account_id: paymentRow.payment_account_id,
      payment_campaign_id: paymentRow.payment_campaign_id,
      stripe_payment_id: paymentRow.stripe_payment_id,
      stripe_fee_cents: paymentRow.stripe_fee_cents,
      amount: paymentRow.amount,
      stated_amount: paymentRow.stated_amount,
      electronic_payment_fee_amount: paymentRow.electronic_payment_fee_amount,
      fee_payment_mode: paymentRow.fee_payment_mode,
      total_charged_amount: paymentRow.total_charged_amount,
      checkout_payment_method: paymentRow.checkout_payment_method,
      payer_name: paymentRow.payer_name,
      payer_email: paymentRow.payer_email,
      payer_phone: paymentRow.payer_phone,
    };
    insErr = (await admin.from("program_payments").insert(legacyRow)).error;
  }

  if (insErr) {
    if (insErr.code === "23505") {
      return { inserted: false, skipped: false };
    }
    return { inserted: false, skipped: false, error: insErr.message };
  }

  if (md.double_order_id) {
    // One payment covers the whole double order and issues both passes.
    try {
      const { data: saved, error: savedErr } = await admin
        .from("program_payments")
        .select("id")
        .eq("stripe_payment_id", paymentId)
        .single();
      if (savedErr || !saved) throw new Error(savedErr?.message ?? "Payment not found.");
      await fulfillDoubleOrder({
        orderId: md.double_order_id,
        billId,
        paymentId: saved.id as string,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Could not issue ticket.";
      console.error("[double ticket]", message);
      return { inserted: true, skipped: false, error: message };
    }
    return { inserted: true, skipped: false };
  }

  const paidFull = await admin
    .from("program_payments")
    .select("amount, refunded_at")
    .eq("bill_id", billId);
  let paidTotal = 0;
  if (paidFull.error?.message.includes("refunded_at")) {
    const basic = await admin
      .from("program_payments")
      .select("amount")
      .eq("bill_id", billId);
    paidTotal = (basic.data ?? []).reduce((s, r) => s + Number(r.amount), 0);
  } else {
    paidTotal = (paidFull.data ?? []).reduce((s, r) => {
      if (r.refunded_at) return s;
      return s + Number(r.amount);
    }, 0);
  }
  const { data: lines } = await admin
    .from("program_bill_lines")
    .select("quantity, unit_amount")
    .eq("bill_id", billId);
  const due = (lines ?? []).reduce(
    (s, l) => s + Number(l.quantity) * Number(l.unit_amount),
    0
  );
  const nextStatus =
    paidTotal + 0.009 >= due ? "paid" : paidTotal > 0 ? "partially_paid" : bill.status;

  await admin
    .from("program_bills")
    .update({ status: nextStatus })
    .eq("id", billId);

  if (nextStatus === "paid") {
    const { data: paymentRowSaved } = await admin
      .from("program_payments")
      .select("id")
      .eq("stripe_payment_id", paymentId)
      .maybeSingle();
    try {
      await issueEventTicketForPaidBill({
        billId,
        paymentId: (paymentRowSaved?.id as string | undefined) ?? null,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Could not issue ticket.";
      console.error("[event ticket]", message);
      return { inserted: true, skipped: false, error: message };
    }
  }

  return { inserted: true, skipped: false };
}
