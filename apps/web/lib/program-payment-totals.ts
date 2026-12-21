import type { SupabaseClient } from "@supabase/supabase-js";

/** Sum payments that have not been refunded. */
export async function sumActiveProgramPayments(
  admin: SupabaseClient,
  billId: string
): Promise<number> {
  const paidFull = await admin
    .from("program_payments")
    .select("amount, refunded_at")
    .eq("bill_id", billId);
  if (paidFull.error?.message.includes("refunded_at")) {
    const basic = await admin
      .from("program_payments")
      .select("amount")
      .eq("bill_id", billId);
    return (basic.data ?? []).reduce((s, r) => s + Number(r.amount), 0);
  }
  return (paidFull.data ?? []).reduce((s, r) => {
    if (r.refunded_at) return s;
    return s + Number(r.amount);
  }, 0);
}
