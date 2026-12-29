import type { SupabaseClient } from "@supabase/supabase-js";
import {
  generateRandomAdmitCode,
  generateRandomTeamJoinCode,
  parseAdmitScanPayload,
  paymentCampaignKind,
  type EventCheckInResult,
  type EventPassDetails,
  type PaymentCampaignKind,
} from "@heart-and-hustle/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  escapePassHtml,
  loadPassBy,
  loadPassesForBills,
  passDetails,
  sendDoubleTicketEmail,
} from "@/lib/event-passes";
import { loadTicketPurchase, ticketReceiptExtras } from "@/lib/ticket-receipt";

export type IssuedEventTicket = {
  id: string;
  admitCode: string;
  holderName: string;
  status: string;
  campaignId: string;
  campaignTitle: string;
};

export async function allocateAdmitCode(admin: SupabaseClient): Promise<string> {
  for (let attempt = 0; attempt < 64; attempt++) {
    const code = generateRandomAdmitCode();
    const { data } = await admin
      .from("event_tickets")
      .select("id")
      .eq("admit_code", code)
      .maybeSingle();
    if (!data) return code;
  }
  throw new Error("Could not allocate an admit code. Try again.");
}

export async function allocateLightShowJoinCode(
  admin: SupabaseClient
): Promise<string> {
  for (let attempt = 0; attempt < 64; attempt++) {
    const code = generateRandomTeamJoinCode();
    const [{ data: pay }, { data: light }] = await Promise.all([
      admin.from("payment_campaigns").select("id").eq("join_code", code).maybeSingle(),
      admin
        .from("payment_campaigns")
        .select("id")
        .eq("light_show_join_code", code)
        .maybeSingle(),
    ]);
    if (!pay && !light) return code;
  }
  throw new Error("Could not allocate a light-show join code. Try again.");
}

export async function loadCampaignKind(
  admin: SupabaseClient,
  campaignId: string
): Promise<PaymentCampaignKind> {
  const { data, error } = await admin
    .from("payment_campaigns")
    .select("kind")
    .eq("id", campaignId)
    .maybeSingle();
  if (error?.message?.includes("kind")) return "payment";
  return paymentCampaignKind(data?.kind);
}

async function billLineTotal(
  admin: SupabaseClient,
  billId: string
): Promise<number | null> {
  const { data: lines } = await admin
    .from("program_bill_lines")
    .select("quantity, unit_amount")
    .eq("bill_id", billId);
  if (!lines?.length) return null;
  return lines.reduce(
    (sum, line) => sum + Number(line.quantity) * Number(line.unit_amount),
    0
  );
}

/** Mark a $0 event bill paid and issue the admit code. Idempotent. */
export async function fulfillFreeEventTicket(
  billId: string
): Promise<IssuedEventTicket | null> {
  const admin = createAdminClient();
  const { data: bill } = await admin
    .from("program_bills")
    .select("id, status, payment_campaign_id, kind")
    .eq("id", billId)
    .maybeSingle();
  if (!bill?.payment_campaign_id) return null;
  if (bill.status === "cancelled" || bill.status === "refunded") return null;

  const { data: campaign } = await admin
    .from("payment_campaigns")
    .select("kind, amount_due")
    .eq("id", bill.payment_campaign_id)
    .maybeSingle();
  const stated = await billLineTotal(admin, billId);
  const eventBill = campaign?.kind === "event" || bill.kind === "event_ticket";
  const campaignAmount = campaign?.amount_due;
  const free =
    eventBill &&
    ((campaignAmount != null && Number(campaignAmount) === 0) || stated === 0);
  if (!free) return loadEventTicketByBillId(billId);

  const existing = await loadEventTicketByBillId(billId);
  if (!existing && !(await eventHasCapacity(bill.payment_campaign_id as string))) {
    throw new Error("This event is at capacity.");
  }

  if (bill.status !== "paid") {
    await admin.from("program_bills").update({ status: "paid" }).eq("id", billId);
  }
  return issueEventTicketForPaidBill({ billId });
}

export async function eventHasCapacity(campaignId: string): Promise<boolean> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("event_has_capacity", {
    p_campaign_id: campaignId,
  });
  if (error?.message?.includes("event_has_capacity")) return true;
  if (error) throw new Error(error.message);
  return data !== false;
}

/** Issue one admit code after an event ticket bill is paid. Idempotent. */
export async function issueEventTicketForPaidBill(
  input: {
    billId: string;
    paymentId?: string | null;
  },
  attempt = 0
): Promise<IssuedEventTicket | null> {
  const admin = createAdminClient();
  const { data: bill } = await admin
    .from("program_bills")
    .select(
      "id, kind, status, student_name, payment_campaign_id, payment_account_id, payment_campaign_participant_id"
    )
    .eq("id", input.billId)
    .maybeSingle();
  if (!bill?.payment_campaign_id || !bill.payment_account_id) return null;
  if (
    bill.status === "cancelled" ||
    bill.status === "refunded" ||
    bill.status !== "paid"
  ) {
    return null;
  }

  const { data: existingRows } = await admin
    .from("event_tickets")
    .select("id, admit_code, holder_name, status, payment_campaign_id")
    .eq("program_bill_id", input.billId);
  const existing = existingRows?.[0] ?? null;

  if (existing) {
    // Double and student passes are issued elsewhere and are never restored.
    const passes = await loadPassesForBills([input.billId]);
    const main = passes[0];
    if (main) {
      if (main.status === "void") return null;
      if (main.pass_kind === "double_main") await sendDoubleTicketEmail(passes);
      return {
        id: main.id,
        admitCode: main.admit_code,
        holderName: main.holder_name,
        status: main.status,
        campaignId: main.payment_campaign_id,
        campaignTitle: await campaignTitle(admin, main.payment_campaign_id),
      };
    }
  }

  if (existing) {
    const title = await campaignTitle(admin, existing.payment_campaign_id as string);
    if (existing.status === "void") {
      // Re-pay after a full refund. Thank-you reloads and webhook retries
      // never reach here because the bill is no longer paid.
      await admin
        .from("event_tickets")
        .update({
          status: "issued",
          voided_at: null,
          checked_in_at: null,
          checked_in_by: null,
          checked_in_station: null,
          program_payment_id: input.paymentId ?? null,
        })
        .eq("id", existing.id)
        .eq("status", "void");
      await sendPaidEventTicketEmailIfNeeded(existing.id as string, true);
      return {
        id: existing.id as string,
        admitCode: existing.admit_code as string,
        holderName: (existing.holder_name as string) || "Guest",
        status: "issued",
        campaignId: existing.payment_campaign_id as string,
        campaignTitle: title,
      };
    }
    await sendPaidEventTicketEmailIfNeeded(existing.id as string);
    return {
      id: existing.id as string,
      admitCode: existing.admit_code as string,
      holderName: (existing.holder_name as string) || "Guest",
      status: existing.status as string,
      campaignId: existing.payment_campaign_id as string,
      campaignTitle: title,
    };
  }

  const kind = await loadCampaignKind(admin, bill.payment_campaign_id as string);
  if (kind !== "event" && bill.kind !== "event_ticket") return null;

  let holder =
    (typeof bill.student_name === "string" && bill.student_name.trim()) || "";
  if (!holder && bill.payment_campaign_participant_id) {
    const { data: part } = await admin
      .from("payment_campaign_participants")
      .select("full_name")
      .eq("id", bill.payment_campaign_participant_id)
      .maybeSingle();
    holder = (part?.full_name as string | undefined)?.trim() || "";
  }
  if (!holder) holder = "Guest";

  const admitCode = await allocateAdmitCode(admin);
  const { data: inserted, error } = await admin
    .from("event_tickets")
    .insert({
      payment_campaign_id: bill.payment_campaign_id,
      payment_account_id: bill.payment_account_id,
      payment_campaign_participant_id: bill.payment_campaign_participant_id,
      program_bill_id: bill.id,
      program_payment_id: input.paymentId ?? null,
      holder_name: holder,
      admit_code: admitCode,
      status: "issued",
    })
    .select("id, admit_code, holder_name, status, payment_campaign_id")
    .single();

  if (error) {
    if (error.code === "23505" && attempt < 3) {
      return issueEventTicketForPaidBill(input, attempt + 1);
    }
    if (error.message.includes("event_tickets")) return null;
    throw new Error(error.message);
  }
  if (!inserted) return null;

  await sendPaidEventTicketEmailIfNeeded(inserted.id as string);

  return {
    id: inserted.id as string,
    admitCode: inserted.admit_code as string,
    holderName: inserted.holder_name as string,
    status: inserted.status as string,
    campaignId: inserted.payment_campaign_id as string,
    campaignTitle: await campaignTitle(admin, inserted.payment_campaign_id as string),
  };
}

export async function voidEventTicketForBill(billId: string): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin
    .from("event_tickets")
    .update({
      status: "void",
      voided_at: new Date().toISOString(),
    })
    .eq("program_bill_id", billId)
    .neq("status", "void");
  if (error && !error.message.includes("event_tickets")) {
    console.error("[void event ticket]", error.message);
  }
}

export async function loadEventTicketByBillId(
  billId: string
): Promise<IssuedEventTicket | null> {
  const admin = createAdminClient();
  const { data: rows, error } = await admin
    .from("event_tickets")
    .select("id, admit_code, holder_name, status, payment_campaign_id")
    .eq("program_bill_id", billId);
  let data = rows?.[0] ?? null;
  if (error || !data) return null;
  if (rows!.length > 1) {
    const main = (await loadPassesForBills([billId]))[0];
    data = rows!.find((row) => row.id === main?.id) ?? data;
  }
  return {
    id: data.id as string,
    admitCode: data.admit_code as string,
    holderName: (data.holder_name as string) || "Guest",
    status: data.status as string,
    campaignId: data.payment_campaign_id as string,
    campaignTitle: await campaignTitle(admin, data.payment_campaign_id as string),
  };
}

export async function loadEventTicketByAdmitCode(
  raw: string
): Promise<(IssuedEventTicket & { organizationName: string }) | null> {
  const code = parseAdmitScanPayload(raw);
  if (!code) return null;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("event_tickets")
    .select(
      "id, admit_code, holder_name, status, payment_campaign_id, payment_account_id"
    )
    .eq("admit_code", code)
    .maybeSingle();
  if (error || !data) return null;
  const [{ data: camp }, { data: acct }] = await Promise.all([
    admin
      .from("payment_campaigns")
      .select("title")
      .eq("id", data.payment_campaign_id)
      .maybeSingle(),
    admin
      .from("payment_accounts")
      .select("organization_name")
      .eq("id", data.payment_account_id)
      .maybeSingle(),
  ]);
  return {
    id: data.id as string,
    admitCode: data.admit_code as string,
    holderName: (data.holder_name as string) || "Guest",
    status: data.status as string,
    campaignId: data.payment_campaign_id as string,
    campaignTitle: (camp?.title as string) || "Event",
    organizationName: (acct?.organization_name as string) || "Organization",
  };
}

export type CheckInEventTicketResult = {
  result: EventCheckInResult;
  holderName: string | null;
  admitCode: string | null;
  checkedInAt: string | null;
  stationLabel: string | null;
  pass?: EventPassDetails & { ticketId: string };
};

export async function checkInEventTicket(input: {
  campaignId: string;
  rawCode: string;
  scannerUserId: string;
  stationLabel?: string | null;
  /** Staff checked the student ID for a Free Student Pass. */
  confirmStudentId?: boolean;
}): Promise<CheckInEventTicketResult> {
  const admin = createAdminClient();
  const parsed = parseAdmitScanPayload(input.rawCode);
  const rpc = input.confirmStudentId === true
    ? "confirm_student_pass_check_in"
    : "check_in_event_ticket";
  const { data, error } = await admin.rpc(rpc, {
    p_campaign_id: input.campaignId,
    p_code: parsed ?? input.rawCode,
    p_scanner_user_id: input.scannerUserId,
    p_station_label: input.stationLabel?.trim() || null,
  });
  if (error) {
    throw new Error(
      error.message.includes("check_in_event_ticket")
        ? "Event check-in is not set up yet. Run the event ticketing migration in Supabase."
        : error.message
    );
  }
  const row = (data ?? {}) as Record<string, unknown>;
  const result = String(row.result ?? "invalid") as EventCheckInResult;
  let pass: CheckInEventTicketResult["pass"];
  if (parsed && result !== "invalid" && result !== "wrong_event") {
    const special = await loadPassBy("admit_code", parsed);
    if (special && special.payment_campaign_id === input.campaignId) {
      const all = special.double_order_id
        ? await loadPassesForBills([special.program_bill_id])
        : [special];
      pass = { ...passDetails(special, all), ticketId: special.id };
    }
  }
  return {
    ...(pass ? { pass } : {}),
    result,
    holderName: (row.holderName as string | null) ?? null,
    admitCode: (row.admitCode as string | null) ?? parsed,
    checkedInAt: (row.checkedInAt as string | null) ?? null,
    stationLabel: (row.stationLabel as string | null) ?? null,
  };
}

async function campaignTitle(
  admin: SupabaseClient,
  campaignId: string
): Promise<string> {
  const { data } = await admin
    .from("payment_campaigns")
    .select("title")
    .eq("id", campaignId)
    .maybeSingle();
  return (data?.title as string) || "Event";
}

export async function sendPaidEventTicketEmailIfNeeded(
  ticketId: string,
  force = false
): Promise<{ sent: boolean; skipped: boolean; error: string | null }> {
  const { sendTransactionalEmail } = await import("@/lib/send-transactional-email");
  const { formatAdmitCodeDisplay } = await import("@heart-and-hustle/shared");
  const admin = createAdminClient();
  const { data: ticket } = await admin
    .from("event_tickets")
    .select(
      "id, admit_code, holder_name, status, payment_campaign_id, payment_campaign_participant_id, program_bill_id, program_payment_id, ticket_email_sent_at"
    )
    .eq("id", ticketId)
    .maybeSingle();
  if (!ticket || ticket.status === "void") {
    return { sent: false, skipped: true, error: "Ticket is not available." };
  }
  if (!force && ticket.ticket_email_sent_at) {
    return { sent: false, skipped: true, error: null };
  }
  const passes = await loadPassesForBills([ticket.program_bill_id as string]);
  if (passes[0]?.pass_kind === "double_main") {
    return sendDoubleTicketEmail(passes, force);
  }

  const stated = ticket.program_bill_id
    ? await billLineTotal(admin, ticket.program_bill_id as string)
    : null;
  if (stated === 0) {
    const { data: freeParticipant } = ticket.payment_campaign_participant_id
      ? await admin
          .from("payment_campaign_participants")
          .select("user_id")
          .eq("id", ticket.payment_campaign_participant_id)
          .maybeSingle()
      : { data: null };
    const { maybeSendAdmitCopy } = await import("@/lib/participant-copy-email");
    await maybeSendAdmitCopy({
      userId: (freeParticipant?.user_id as string | null) ?? null,
      eventTitle: await campaignTitle(admin, ticket.payment_campaign_id as string),
      admitCode: ticket.admit_code as string,
    }).catch(() => undefined);
    return { sent: false, skipped: true, error: null };
  }

  if (passes[0]?.pass_kind === "student") {
    return { sent: false, skipped: true, error: null };
  }
  const [{ data: campaign }, purchase] = await Promise.all([
    admin
      .from("payment_campaigns")
      .select("title, payment_account_id")
      .eq("id", ticket.payment_campaign_id)
      .maybeSingle(),
    loadTicketPurchase(admin, {
      billId: ticket.program_bill_id as string,
      participantId: ticket.payment_campaign_participant_id as string | null,
      paymentId: ticket.program_payment_id as string | null,
    }),
  ]);
  // A paid ticket receipt always goes out. Tickets with no payment keep the
  // account holder's email copies setting.
  if (!purchase.hasPayment && purchase.userId && !force) {
    const { participantEmailCopiesEnabled } = await import(
      "@/lib/participant-account"
    );
    if (!(await participantEmailCopiesEnabled(purchase.userId))) {
      return { sent: false, skipped: true, error: null };
    }
  }

  const to = purchase.email;
  if (!to) {
    return { sent: false, skipped: true, error: "No email on this ticket." };
  }

  // Claim the send so a webhook and the thank-you page cannot both email.
  const stamp = new Date().toISOString();
  if (!force) {
    const { data: claimed } = await admin
      .from("event_tickets")
      .update({ ticket_email_sent_at: stamp })
      .eq("id", ticketId)
      .is("ticket_email_sent_at", null)
      .select("id");
    if (!claimed?.length) return { sent: false, skipped: true, error: null };
  }

  const { data: account } = campaign?.payment_account_id
    ? await admin
        .from("payment_accounts")
        .select("organization_name")
        .eq("id", campaign.payment_account_id)
        .maybeSingle()
    : { data: null };

  const base =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
    "https://www.hearthustlefund.com";
  const admitUrl = `${base}/admit/${encodeURIComponent(ticket.admit_code as string)}`;
  const display = formatAdmitCodeDisplay(ticket.admit_code as string);
  const eventTitle = (campaign?.title as string) || "Event";
  const orgName = (account?.organization_name as string) || "the organizer";
  const guestName = (ticket.holder_name as string) || "Guest";
  const { appStoreEmailHtml, appStoreEmailText } = await import(
    "@/lib/app-store-email"
  );
  const extras = ticketReceiptExtras(purchase, base);
  const e = escapePassHtml;
  const result = await sendTransactionalEmail({
    to,
    subject: `Your ticket receipt for ${eventTitle}`,
    text: `Hi ${guestName},\n\nYour ticket for ${eventTitle} from ${orgName} is ready.\nAdmit code: ${display}\n${admitUrl}\n\nShow this code at the door. It works once.\n\n${extras.text}${appStoreEmailText()}`,
    html: `<p>Hi ${e(guestName)},</p><p>Your ticket for <strong>${e(eventTitle)}</strong> from ${e(orgName)} is ready.</p><p>Admit code: <strong>${display}</strong></p><p><a href="${admitUrl}">Open your ticket</a></p><p>Show this code at the door. It works once.</p>${extras.html}${appStoreEmailHtml()}`,
  });
  if (!result.ok) {
    if (!force) {
      await admin.from("event_tickets").update({ ticket_email_sent_at: null }).eq("id", ticketId);
    }
    return { sent: false, skipped: Boolean(result.skipped), error: result.error };
  }
  await admin
    .from("event_tickets")
    .update({ ticket_email_sent_at: stamp })
    .eq("id", ticketId);
  return { sent: true, skipped: false, error: null };
}
