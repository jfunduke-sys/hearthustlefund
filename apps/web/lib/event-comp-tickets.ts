import { createAdminClient } from "@/lib/supabase/admin";
import { eventHasCapacity, fulfillFreeEventTicket } from "@/lib/event-tickets";
import { sendTransactionalEmail } from "@/lib/send-transactional-email";
import { appStoreEmailHtml, appStoreEmailText } from "@/lib/app-store-email";
import { getSiteUrl } from "@/lib/site-config";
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

async function findAuthUserIdByEmail(
  admin: ReturnType<typeof createAdminClient>,
  email: string
): Promise<string | null> {
  const generated = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  const id = generated.data.user?.id;
  return id ?? null;
}

export async function ensureParticipantAuthUser(input: {
  email: string;
  fullName: string;
}): Promise<{ userId: string; magicLink: string | null }> {
  const admin = createAdminClient();
  const email = normalizeEmail(input.email);
  const site = getSiteUrl().replace(/\/$/, "");
  const redirectTo = `${site}/auth/app-signin`;

  const created = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: {
      full_name: input.fullName,
      name: input.fullName,
    },
  });

  let userId = created.data.user?.id ?? null;
  if (!userId) {
    userId = await findAuthUserIdByEmail(admin, email);
  }
  if (!userId) {
    throw new Error(
      created.error?.message || "Could not create a login for this guest."
    );
  }

  const link = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
    options: { redirectTo },
  });
  return {
    userId,
    magicLink: link.data.properties?.action_link ?? null,
  };
}

export async function sendCompTicketEmail(input: {
  to: string;
  guestName: string;
  eventTitle: string;
  organizationName: string;
  admitCode: string;
  admitUrl: string;
  magicLink: string | null;
}): Promise<{ sent: boolean; skipped: boolean; error: string | null }> {
  const display = formatAdmitCodeDisplay(input.admitCode);
  const signInHint = input.magicLink
    ? `Open this sign-in link on your phone:\n${input.magicLink}\n\nOr open the Heart & Hustle app, tap Sign In, enter this email, and use Email code.`
    : "Open the Heart & Hustle app, tap Sign In, enter this email, and use Email code. Your ticket will appear in My Events.";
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
      input.magicLink
        ? `<p><a href="${escapeHtml(input.magicLink)}">Sign in to My Events</a></p>`
        : ""
    }
    <p>Or open the Heart &amp; Hustle app, tap Sign In, enter this email, and use Email code.</p>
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

  const { userId, magicLink } = await ensureParticipantAuthUser({
    email,
    fullName,
  });

  const insertRow: Record<string, unknown> = {
    payment_campaign_id: input.campaignId,
    payment_account_id: input.paymentAccountId,
    full_name: fullName,
    email,
    user_id: userId,
    complimentary: true,
  };
  let participant: { id: string } | null = null;
  {
    const inserted = await admin
      .from("payment_campaign_participants")
      .insert(insertRow)
      .select("id")
      .single();
    if (inserted.error?.message?.includes("complimentary")) {
      const fallback = await admin
        .from("payment_campaign_participants")
        .insert({
          payment_campaign_id: input.campaignId,
          payment_account_id: input.paymentAccountId,
          full_name: fullName,
          email,
          user_id: userId,
        })
        .select("id")
        .single();
      if (fallback.error || !fallback.data) {
        throw new Error(fallback.error?.message ?? "Could not add this guest.");
      }
      participant = fallback.data as { id: string };
    } else if (inserted.error || !inserted.data) {
      throw new Error(inserted.error?.message ?? "Could not add this guest.");
    } else {
      participant = inserted.data as { id: string };
    }
  }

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
    magicLink,
  });

  return {
    participantId: participant.id,
    admitCode: ticket.admitCode,
    emailSent: emailed.sent,
    emailSkipped: emailed.skipped,
    emailError: emailed.error,
  };
}
