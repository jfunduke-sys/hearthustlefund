import { createAdminClient } from "@/lib/supabase/admin";
import { voidEventTicketForBill } from "@/lib/event-tickets";
import { refundDoubleOrderForPayment } from "@/lib/event-pass-ops";

/**
 * Marks a program payment refunded and refreshes the parent bill status.
 * Idempotent if already refunded.
 */
export async function markProgramPaymentRefunded(input: {
  paymentId: string;
  stripeRefundId?: string | null;
  refundedBy?: string | null;
  refundedAt?: string;
}): Promise<{ ok: true; alreadyRefunded: boolean } | { ok: false; error: string }> {
  const admin = createAdminClient();
  const now = input.refundedAt ?? new Date().toISOString();

  const { data: payment, error } = await admin
    .from("program_payments")
    .select("id, bill_id, amount, refunded_at")
    .eq("id", input.paymentId)
    .maybeSingle();

  if (error) {
    if (error.message.includes("refunded_at")) {
      return {
        ok: false,
        error:
          "Refund columns are missing. Run the program payment refunds migration in Supabase.",
      };
    }
    return { ok: false, error: error.message };
  }
  if (!payment) return { ok: false, error: "Payment not found." };
  if (payment.refunded_at) {
    await refundDoubleOrderForPayment(payment.id as string).catch((e) =>
      console.error("[double ticket refund]", e)
    );
    return { ok: true, alreadyRefunded: true };
  }

  const patch: Record<string, unknown> = {
    refunded_at: now,
  };
  if (input.stripeRefundId) patch.stripe_refund_id = input.stripeRefundId;
  if (input.refundedBy) patch.refunded_by = input.refundedBy;

  const { error: updErr } = await admin
    .from("program_payments")
    .update(patch)
    .eq("id", input.paymentId)
    .is("refunded_at", null);

  if (updErr) {
    if (updErr.message.includes("refunded_at") || updErr.message.includes("stripe_refund_id")) {
      return {
        ok: false,
        error:
          "Refund columns are missing. Run the program payment refunds migration in Supabase.",
      };
    }
    return { ok: false, error: updErr.message };
  }

  await refundDoubleOrderForPayment(payment.id as string).catch((e) =>
    console.error("[double ticket refund]", e)
  );

  const billId = payment.bill_id as string | null;
  if (billId) {
    await refreshProgramBillStatusAfterRefund(admin, billId);
    const { data: bill } = await admin
      .from("program_bills")
      .select("status")
      .eq("id", billId)
      .maybeSingle();
    if (bill?.status === "refunded") {
      await voidEventTicketForBill(billId);
    }
  }

  return { ok: true, alreadyRefunded: false };
}

async function refreshProgramBillStatusAfterRefund(
  admin: ReturnType<typeof createAdminClient>,
  billId: string
) {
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

  let nextStatus: string;
  if (paidTotal <= 0.009) {
    nextStatus = "refunded";
  } else if (paidTotal + 0.009 >= due && due > 0) {
    nextStatus = "paid";
  } else {
    nextStatus = "partially_paid";
  }

  await admin.from("program_bills").update({ status: nextStatus }).eq("id", billId);
}

/** Find payment by Stripe PaymentIntent / charge id and mark refunded. */
export async function markProgramPaymentRefundedByStripePaymentId(input: {
  stripePaymentId: string;
  stripeRefundId?: string | null;
}): Promise<void> {
  const admin = createAdminClient();
  const { data: row } = await admin
    .from("program_payments")
    .select("id, refunded_at")
    .eq("stripe_payment_id", input.stripePaymentId)
    .maybeSingle();
  if (!row || row.refunded_at) return;
  await markProgramPaymentRefunded({
    paymentId: row.id as string,
    stripeRefundId: input.stripeRefundId ?? null,
  });
}
