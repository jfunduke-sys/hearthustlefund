import { cleanPassText } from "@heart-and-hustle/shared";
import { createAdminClient } from "@/lib/supabase/admin";

export type CheckoutTicketChoice = "single" | "double";

export type CheckoutGuestDraft = {
  firstName: string;
  lastName: string;
  outsideSchool: boolean;
  school: string;
};

export type CheckoutDraft = {
  ticketChoice: CheckoutTicketChoice;
  guest: CheckoutGuestDraft;
};

const EMPTY_GUEST: CheckoutGuestDraft = {
  firstName: "",
  lastName: "",
  outsideSchool: false,
  school: "",
};

export function checkoutDraftFromBill(bill: {
  checkout_ticket_choice?: string | null;
  checkout_guest_first_name?: string | null;
  checkout_guest_last_name?: string | null;
  checkout_guest_outside?: boolean | null;
  checkout_guest_school?: string | null;
}): CheckoutDraft {
  return {
    ticketChoice: bill.checkout_ticket_choice === "double" ? "double" : "single",
    guest: {
      firstName: cleanPassText(bill.checkout_guest_first_name),
      lastName: cleanPassText(bill.checkout_guest_last_name),
      outsideSchool: bill.checkout_guest_outside === true,
      school: cleanPassText(bill.checkout_guest_school),
    },
  };
}

export async function saveCheckoutDraft(input: {
  billId: string;
  token: string;
  ticketChoice: CheckoutTicketChoice;
  guest?: Partial<CheckoutGuestDraft> | null;
}): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const admin = createAdminClient();
  const { data: bill } = await admin
    .from("program_bills")
    .select("id, status, unique_link_token, kind, payment_campaign_id")
    .eq("id", input.billId)
    .eq("unique_link_token", input.token)
    .maybeSingle();
  if (!bill) return { ok: false, error: "Invalid payment link.", status: 400 };
  if (!["open", "viewed", "overdue"].includes(String(bill.status))) {
    return { ok: false, error: "This payment is no longer open.", status: 400 };
  }

  const guest = input.guest ?? EMPTY_GUEST;
  const outside = guest.outsideSchool === true;
  const { error } = await admin
    .from("program_bills")
    .update({
      checkout_ticket_choice: input.ticketChoice,
      checkout_guest_first_name: cleanPassText(guest.firstName) || null,
      checkout_guest_last_name: cleanPassText(guest.lastName) || null,
      checkout_guest_outside: outside,
      checkout_guest_school: outside ? cleanPassText(guest.school) || null : null,
    })
    .eq("id", bill.id);
  if (error) {
    return { ok: false, error: "Could not save the ticket choice.", status: 500 };
  }
  return { ok: true };
}
