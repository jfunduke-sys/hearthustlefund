import { cleanPassText, splitPassName } from "@heart-and-hustle/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadPassesForBills } from "@/lib/event-passes";
import { EventPassError } from "@/lib/event-pass-ops";
import { upsertParticipantProfile } from "@/lib/participant-account";
import { loadTicketPurchase } from "@/lib/ticket-receipt";

/**
 * Saving a paid web ticket to an account. Holding the private payment link
 * proves the buyer made the purchase, so only that one ticket is attached.
 */
export type SavableTicket = {
  token: string;
  participantId: string;
  campaignId: string;
  eventTitle: string;
  holderName: string;
  admitCode: string | null;
  isDouble: boolean;
  userId: string | null;
  prefill: { firstName: string; lastName: string; email: string };
};

const UNAVAILABLE = "This ticket can't be saved to an account.";
const TAKEN = "This ticket is already saved to another account.";
const HAS_TICKET =
  "Your account already holds a ticket for this event, and each account can hold one. Keep this ticket's receipt email to use it at the door.";

export async function loadSavableTicket(token: string): Promise<SavableTicket | null> {
  if (!token || token.length < 8 || token.length > 100) return null;
  const admin = createAdminClient();
  const { data: bill } = await admin
    .from("program_bills")
    .select("id, status, payment_campaign_id, payment_campaign_participant_id")
    .eq("unique_link_token", token)
    .maybeSingle();
  if (!bill || bill.status !== "paid" || !bill.payment_campaign_id || !bill.payment_campaign_participant_id) {
    return null;
  }
  const billId = bill.id as string;
  const [{ data: tickets }, passes, purchase, { data: camp }] = await Promise.all([
    admin.from("event_tickets").select("id, holder_name, admit_code, status").eq("program_bill_id", billId),
    loadPassesForBills([billId]),
    loadTicketPurchase(admin, { billId, participantId: bill.payment_campaign_participant_id as string }),
    admin.from("payment_campaigns").select("title").eq("id", bill.payment_campaign_id).maybeSingle(),
  ]);
  const main = passes[0] ?? tickets?.[0];
  if (!main || main.status === "void" || passes[0]?.pass_kind === "student") return null;
  if (!purchase.hasPayment || !purchase.participantId) return null;

  const holderName = cleanPassText(main.holder_name);
  const name = splitPassName(purchase.payerName || purchase.attendeeName || (holderName === "Guest" ? "" : holderName));
  return {
    token,
    participantId: purchase.participantId,
    campaignId: bill.payment_campaign_id as string,
    eventTitle: (camp?.title as string) || "Event",
    holderName: holderName || "Guest",
    admitCode: passes.length ? null : (main.admit_code as string),
    isDouble: passes.length > 1,
    userId: purchase.userId,
    prefill: { ...name, email: purchase.email ?? "" },
  };
}

export async function saveTicketToAccount(token: string, userId: string): Promise<void> {
  const ticket = await loadSavableTicket(token);
  if (!ticket) throw new EventPassError(UNAVAILABLE, 404);
  if (ticket.userId === userId) return;
  if (ticket.userId) throw new EventPassError(TAKEN, 409);

  const admin = createAdminClient();
  const { data: other } = await admin
    .from("payment_campaign_participants")
    .select("id, program_bill_id")
    .eq("payment_campaign_id", ticket.campaignId)
    .eq("user_id", userId)
    .maybeSingle();

  if (other) {
    // An abandoned, unpaid signup on this account makes room for the paid ticket.
    const [{ data: held }, { data: paid }, { data: oldBill }] = await Promise.all([
      admin.from("event_tickets").select("id").eq("payment_campaign_participant_id", other.id),
      admin.from("program_payments").select("id").eq("payment_campaign_participant_id", other.id),
      other.program_bill_id
        ? admin.from("program_bills").select("status").eq("id", other.program_bill_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    if (held?.length || paid?.length || oldBill?.status === "paid" || oldBill?.status === "partially_paid") {
      throw new EventPassError(HAS_TICKET, 409);
    }
    await admin
      .from("payment_campaign_participants")
      .update({ user_id: null })
      .eq("id", other.id)
      .eq("user_id", userId);
  }

  const { data: linked, error } = await admin
    .from("payment_campaign_participants")
    .update({ user_id: userId })
    .eq("id", ticket.participantId)
    .is("user_id", null)
    .select("id");
  if (error) {
    if (error.code === "23505") throw new EventPassError(HAS_TICKET, 409);
    throw new Error(error.message);
  }
  if (!linked?.length) {
    const again = await loadSavableTicket(token);
    if (again?.userId !== userId) throw new EventPassError(TAKEN, 409);
  }
}

export async function createAccountForTicket(input: {
  token: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}): Promise<void> {
  const firstName = cleanPassText(input.firstName);
  const lastName = cleanPassText(input.lastName);
  if (!firstName || !lastName) throw new EventPassError("Enter your first and last name.");
  const ticket = await loadSavableTicket(input.token);
  if (!ticket) throw new EventPassError(UNAVAILABLE, 404);
  if (ticket.userId) throw new EventPassError(TAKEN, 409);

  const admin = createAdminClient();
  const fullName = `${firstName} ${lastName}`;
  const { data, error } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: fullName, name: fullName, first_name: firstName, last_name: lastName },
    // This email was never confirmed, so it must not pull in other purchases.
    app_metadata: { ticket_link_only: true },
  });
  if (error || !data.user) {
    if (/already|registered|exists/i.test(error?.message ?? "")) {
      throw new EventPassError("This email already has an account. Sign in to save your ticket.", 409);
    }
    throw new EventPassError(error?.message ?? "Could not create your account.");
  }
  try {
    await saveTicketToAccount(input.token, data.user.id);
  } catch (e) {
    await admin.auth.admin.deleteUser(data.user.id).catch(() => undefined);
    throw e;
  }
  await upsertParticipantProfile(data.user.id, { firstName, lastName }).catch((e) =>
    console.error("[ticket account profile]", e)
  );
}
