import { createAdminClient } from "@/lib/supabase/admin";
import { eventHasCapacity, fulfillFreeEventTicket } from "@/lib/event-tickets";
import { sendTransactionalEmail } from "@/lib/send-transactional-email";
import { appStoreEmailHtml, appStoreEmailText } from "@/lib/app-store-email";
import { getSiteUrl } from "@/lib/site-config";
import { findAccountIdByEmail, isEmailVerified } from "@/lib/email-verification";
import { emailedSaveTicketPath } from "@/lib/ticket-account";
import { formatAdmitCodeDisplay } from "@heart-and-hustle/shared";

export type CompGuestInput = {
  fullName: string;
  email: string;
};

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function parseCompGuestLines(raw: string): CompGuestInput[] {
  const guests: CompGuestInput[] = [];
  const seen = new Set<string>();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const angle = trimmed.match(/^(.*?)\s*<([^>]+)>$/);
    let fullName = "";
    let email = "";
    if (angle) {
      fullName = angle[1].trim();
      email = normalizeEmail(angle[2]);
    } else if (trimmed.includes(",")) {
      const [left, right] = trimmed.split(",", 2).map((part) => part.trim());
      if (isEmail(normalizeEmail(left))) {
        email = normalizeEmail(left);
        fullName = right;
      } else {
        fullName = left;
        email = normalizeEmail(right);
      }
    } else {
      email = normalizeEmail(trimmed);
    }
    if (!isEmail(email) || seen.has(email)) continue;
    seen.add(email);
    guests.push({
      fullName: fullName.length >= 2 ? fullName : email.split("@")[0] || "Guest",
      email,
    });
  }
  return guests;
}

/** Accounts already verified for this email get the ticket right away. Others claim it from the email. */
async function verifiedAccountFor(admin: ReturnType<typeof createAdminClient>, campaignId: string, email: string) {
  const id = await findAccountIdByEmail(email);
  if (!id) return null;
  const { data } = await admin.auth.admin.getUserById(id);
  if (!isEmailVerified(data?.user)) return null;
  const { data: held } = await admin
    .from("payment_campaign_participants")
    .select("id")
    .eq("payment_campaign_id", campaignId)
    .eq("user_id", id)
    .maybeSingle();
  if (held) throw new Error(`${email} already has a ticket on this event.`);
  return id;
}

export function compSaveUrl(token: string, email: string): string {
  return `${getSiteUrl().replace(/\/$/, "")}${emailedSaveTicketPath(token, email)}`;
}

export async function sendCompTicketEmail(input: {
  to: string;
  guestName: string;
  eventTitle: string;
  organizationName: string;
  admitCode: string;
  admitUrl: string;
  /** Null when the ticket is already in the guest's account. */
  saveUrl: string | null;
}): Promise<{ sent: boolean; skipped: boolean; error: string | null }> {
  const display = formatAdmitCodeDisplay(input.admitCode);
  const savedHint = "This ticket is in your Heart & Hustle account. Sign in to find it in My Events.";
  const signInHint = input.saveUrl
    ? `Save to my account (optional):\n${input.saveUrl}`
    : savedHint;
  const text = [
    `Hi ${input.guestName},`,
    "",
    `${input.organizationName} gave you free admission to ${input.eventTitle}.`,
    "",
    `Admit code: ${display}`,
    `Ticket: ${input.admitUrl}`,
    "",
    "Show this code at the door. It works once.",
    "",
    signInHint,
    "",
    appStoreEmailText(),
  ].join("\n");
  const html = `
    <p>Hi ${escapeHtml(input.guestName)},</p>
    <p>${escapeHtml(input.organizationName)} gave you free admission to <strong>${escapeHtml(input.eventTitle)}</strong>.</p>
    <p>Admit code: <strong>${escapeHtml(display)}</strong></p>
    <p><a href="${escapeHtml(input.admitUrl)}">Open your ticket</a></p>
    <p>Show this code at the door. It works once.</p>
    ${
      input.saveUrl
        ? `<p><a href="${escapeHtml(input.saveUrl)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:bold">Save to my account</a></p><p>Saving is optional. Your ticket works without an account.</p>`
        : `<p>${savedHint.replace("&", "&amp;")}</p>`
    }
    ${appStoreEmailHtml()}
  `;
  const result = await sendTransactionalEmail({
    to: input.to,
    subject: `Your free ticket for ${input.eventTitle}`,
    text,
    html,
  });
  if (result.ok) return { sent: true, skipped: false, error: null };
  return {
    sent: false,
    skipped: Boolean(result.skipped),
    error: result.error,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function issueComplimentaryEventTicket(input: {
  campaignId: string;
  paymentAccountId: string;
  createdBy: string;
  campaignTitle: string;
  organizationName: string;
  guest: CompGuestInput;
}): Promise<{
  participantId: string;
  admitCode: string;
  emailSent: boolean;
  emailSkipped: boolean;
  emailError: string | null;
}> {
  const admin = createAdminClient();
  const email = normalizeEmail(input.guest.email);
  const fullName = input.guest.fullName.trim();
  if (!(await eventHasCapacity(input.campaignId))) {
    throw new Error("This event is at capacity.");
  }

  const existing = await admin
    .from("payment_campaign_participants")
    .select("id, program_bill_id")
    .eq("payment_campaign_id", input.campaignId)
    .eq("email", email)
    .maybeSingle();
  if (existing.data) {
    throw new Error(`${email} already has a ticket on this event.`);
  }

  const userId = await verifiedAccountFor(admin, input.campaignId, email);

  const insertRow: Record<string, unknown> = {
    payment_campaign_id: input.campaignId,
    payment_account_id: input.paymentAccountId,
    full_name: fullName,
    email,
    user_id: userId,
    complimentary: true,
  };
  const inserted = await admin
    .from("payment_campaign_participants")
    .insert(insertRow)
    .select("id")
    .single();
  if (inserted.error || !inserted.data) {
    throw new Error(inserted.error?.message ?? "Could not add this guest.");
  }
  const participant = inserted.data as { id: string };

  const title = `${input.campaignTitle} · ${fullName}`;
  const { data: bill, error: billErr } = await admin
    .from("program_bills")
    .insert({
      payment_account_id: input.paymentAccountId,
      payment_campaign_id: input.campaignId,
      fundraiser_id: null,
      coach_id: input.createdBy,
      athlete_id: null,
      payment_campaign_participant_id: participant.id,
      student_name: fullName,
      kind: "event_ticket",
      status: "open",
      title,
      payer_name: null,
      payer_email: email,
      sales_tax_org_acknowledged: true,
    })
    .select("id, unique_link_token")
    .single();
  if (billErr || !bill) {
    await admin
      .from("payment_campaign_participants")
      .delete()
      .eq("id", participant.id);
    throw new Error(billErr?.message ?? "Could not create the comp ticket.");
  }

  const { error: lineErr } = await admin.from("program_bill_lines").insert({
    bill_id: bill.id,
    description: title,
    quantity: 1,
    unit_amount: 0,
    sort_order: 0,
  });
  if (lineErr) {
    await admin.from("program_bills").delete().eq("id", bill.id);
    await admin
      .from("payment_campaign_participants")
      .delete()
      .eq("id", participant.id);
    throw new Error(lineErr.message);
  }

  await admin
    .from("payment_campaign_participants")
    .update({ program_bill_id: bill.id })
    .eq("id", participant.id);

  const ticket = await fulfillFreeEventTicket(bill.id as string);
  if (!ticket) {
    throw new Error("Could not issue the admit code.");
  }

  const site = getSiteUrl().replace(/\/$/, "");
  const admitUrl = `${site}/admit/${encodeURIComponent(ticket.admitCode)}`;
  const emailed = await sendCompTicketEmail({
    to: email,
    guestName: fullName,
    eventTitle: input.campaignTitle,
    organizationName: input.organizationName,
    admitCode: ticket.admitCode,
    admitUrl,
    saveUrl: userId ? null : compSaveUrl(bill.unique_link_token as string, email),
  });

  return {
    participantId: participant.id,
    admitCode: ticket.admitCode,
    emailSent: emailed.sent,
    emailSkipped: emailed.skipped,
    emailError: emailed.error,
  };
}
