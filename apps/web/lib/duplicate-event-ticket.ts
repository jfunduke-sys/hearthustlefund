import { personNameFromParts } from "@heart-and-hustle/shared";
import { createAdminClient } from "@/lib/supabase/admin";

function normalizeEmail(raw: string | null | undefined): string {
  return String(raw ?? "").trim().toLowerCase();
}

function nameKey(input: {
  firstName?: string | null;
  lastName?: string | null;
  fullName?: string | null;
}): string {
  const parts = personNameFromParts(input);
  return `${parts.firstName} ${parts.lastName}`.trim().toLowerCase();
}

/** True when this unpaid event bill matches an earlier paid ticket. Never returns ticket codes. */
export async function hasPriorPaidEventTicket(input: {
  billId: string;
  token: string;
  email?: string | null;
}): Promise<boolean> {
  const email = normalizeEmail(input.email);
  if (!email) return false;

  const admin = createAdminClient();
  const { data: bill } = await admin
    .from("program_bills")
    .select(
      "id, status, kind, payment_campaign_id, payment_campaign_participant_id, student_name, student_first_name, student_last_name, payer_email, unique_link_token"
    )
    .eq("id", input.billId)
    .eq("unique_link_token", input.token)
    .maybeSingle();
  if (!bill?.payment_campaign_id) return false;
  if (bill.kind !== "event_ticket") return false;
  if (bill.status === "paid" || bill.status === "cancelled" || bill.status === "refunded") {
    return false;
  }

  const currentName = nameKey({
    firstName: bill.student_first_name as string | null,
    lastName: bill.student_last_name as string | null,
    fullName: bill.student_name as string | null,
  });
  if (!currentName) return false;

  const { data: paidBills } = await admin
    .from("program_bills")
    .select(
      "id, status, student_name, student_first_name, student_last_name, payer_email, payment_campaign_participant_id"
    )
    .eq("payment_campaign_id", bill.payment_campaign_id)
    .eq("kind", "event_ticket")
    .eq("status", "paid");

  const others = (paidBills ?? []).filter((row) => row.id !== bill.id);
  if (!others.length) return false;

  const participantIds = others
    .map((row) => row.payment_campaign_participant_id as string | null)
    .filter((id): id is string => Boolean(id));
  const { data: participants } = participantIds.length
    ? await admin
        .from("payment_campaign_participants")
        .select("id, email")
        .in("id", participantIds)
    : { data: [] as Array<{ id: string; email: string | null }> };
  const emailByParticipant = new Map(
    (participants ?? []).map((row) => [row.id as string, normalizeEmail(row.email as string | null)])
  );

  return others.some((row) => {
    const otherName = nameKey({
      firstName: row.student_first_name as string | null,
      lastName: row.student_last_name as string | null,
      fullName: row.student_name as string | null,
    });
    if (otherName !== currentName) return false;
    const otherEmails = [
      normalizeEmail(row.payer_email as string | null),
      emailByParticipant.get(String(row.payment_campaign_participant_id ?? "")) ?? "",
    ];
    return otherEmails.includes(email);
  });
}
