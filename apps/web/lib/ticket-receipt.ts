import type { SupabaseClient } from "@supabase/supabase-js";
import { MY_EVENTS_PATH, saveTicketPath } from "@heart-and-hustle/shared";

export type TicketPurchase = {
  /** Address given at checkout, then the one saved on the link or participant. */
  email: string | null;
  payerName: string | null;
  attendeeName: string | null;
  userId: string | null;
  participantId: string | null;
  billToken: string | null;
  hasPayment: boolean;
  totalPaid: number;
  fee: number;
  paidAt: string | null;
};

function pick(...values: unknown[]): string | null {
  return values.map((v) => (typeof v === "string" ? v.trim() : "")).find(Boolean) ?? null;
}

/** Who paid for a ticket, where the receipt goes, and what was charged. */
export async function loadTicketPurchase(
  admin: SupabaseClient,
  input: { billId: string; participantId?: string | null; paymentId?: string | null }
): Promise<TicketPurchase> {
  const [{ data: payments }, { data: bill }] = await Promise.all([
    admin
      .from("program_payments")
      .select("id, amount, total_charged_amount, electronic_payment_fee_amount, payer_email, payer_name, created_at")
      .eq("bill_id", input.billId)
      .is("refunded_at", null)
      .order("created_at", { ascending: false }),
    admin
      .from("program_bills")
      .select("payer_email, payer_name, student_name, unique_link_token, payment_campaign_participant_id")
      .eq("id", input.billId)
      .maybeSingle(),
  ]);
  const participantId =
    input.participantId ?? (bill?.payment_campaign_participant_id as string | null) ?? null;
  const { data: part } = participantId
    ? await admin
        .from("payment_campaign_participants")
        .select("email, user_id, full_name")
        .eq("id", participantId)
        .maybeSingle()
    : { data: null };

  const rows = [...(payments ?? [])].sort(
    (a, b) => Number(b.id === input.paymentId) - Number(a.id === input.paymentId)
  );
  const sum = (fn: (r: (typeof rows)[number]) => number) =>
    Math.round(rows.reduce((s, r) => s + (fn(r) || 0), 0) * 100) / 100;

  return {
    email: pick(...rows.map((r) => r.payer_email), part?.email, bill?.payer_email),
    payerName: pick(...rows.map((r) => r.payer_name), bill?.payer_name),
    attendeeName: pick(bill?.student_name, part?.full_name),
    userId: (part?.user_id as string | null) ?? null,
    participantId: part ? participantId : null,
    billToken: pick(bill?.unique_link_token),
    hasPayment: rows.length > 0,
    totalPaid: sum((r) => Number(r.total_charged_amount ?? r.amount)),
    fee: sum((r) => Number(r.electronic_payment_fee_amount)),
    paidAt: (rows[0]?.created_at as string | undefined) ?? null,
  };
}

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Receipt lines and the account link shared by single and double ticket emails. */
export function ticketReceiptExtras(purchase: TicketPurchase, site: string) {
  const lines: string[] = [];
  if (purchase.hasPayment && purchase.totalPaid > 0) {
    const fee = purchase.fee > 0 ? ` (includes $${purchase.fee.toFixed(2)} Electronic Payment Fee)` : "";
    lines.push(`Total paid: $${purchase.totalPaid.toFixed(2)}${fee}`);
    const paid = purchase.paidAt ? new Date(purchase.paidAt) : null;
    if (paid && !Number.isNaN(paid.getTime())) {
      lines.push(
        `Paid on ${paid.toLocaleDateString("en-US", { dateStyle: "long", timeZone: "America/Chicago" })}`
      );
    }
  }

  let account: { lead: string; label: string; url: string } | null = null;
  if (purchase.participantId && purchase.billToken && purchase.hasPayment) {
    account = purchase.userId
      ? { lead: "This ticket is saved in My Events.", label: "Open My Events", url: `${site}${MY_EVENTS_PATH}` }
      : {
          lead: "Keep this ticket where you can find it again.",
          label: "Save it to a free Heart & Hustle account",
          url: `${site}${saveTicketPath(purchase.billToken)}`,
        };
  }

  const text = [
    ...(lines.length ? [...lines, ""] : []),
    ...(account ? [`${account.lead} ${account.label}: ${account.url}`, ""] : []),
  ].join("\n");
  const html =
    (lines.length ? `<p>${lines.map(esc).join("<br/>")}</p>` : "") +
    (account ? `<p>${esc(account.lead)} <a href="${esc(account.url)}">${esc(account.label)}</a></p>` : "");
  return { text: text ? `${text}\n` : "", html };
}
