"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireEventCheckInAccess } from "@/lib/event-check-in-access";
import {
  issueComplimentaryEventTicket,
  parseCompGuestLines,
  sendCompTicketEmail,
  compSaveUrl,
} from "@/lib/event-comp-tickets";
import {
  loadEventTicketByBillId,
  sendPaidEventTicketEmailIfNeeded,
  voidEventTicketForBill,
} from "@/lib/event-tickets";
import { getSiteUrl } from "@/lib/site-config";
import { paymentCampaignAcceptsNewPayments } from "@heart-and-hustle/shared";

async function requireUser() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

export async function addEventCompTickets(input: {
  campaignId: string;
  guestsText: string;
  fullName?: string;
  email?: string;
}) {
  const user = await requireUser();
  const access = await requireEventCheckInAccess({
    userId: user.id,
    campaignId: input.campaignId,
  });

  const guests = parseCompGuestLines(input.guestsText);
  if (input.email?.trim()) {
    const email = input.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("Enter a valid guest email.");
    }
    guests.push({
      fullName: (input.fullName ?? "").trim() || email.split("@")[0] || "Guest",
      email,
    });
  }
  const unique = new Map(guests.map((g) => [g.email.toLowerCase(), g]));
  const list = Array.from(unique.values());
  if (list.length < 1) {
    throw new Error("Enter a guest name and email.");
  }
  if (list.length > 50) {
    throw new Error("Add up to 50 comp tickets at a time.");
  }

  const admin = createAdminClient();
  const { data: campaign } = await admin
    .from("payment_campaigns")
    .select(
      "id, title, status, start_date, end_date, created_by, amount_due, kind, event_date, event_start_time, event_finish_time"
    )
    .eq("id", input.campaignId)
    .maybeSingle();
  if (!campaign) throw new Error("Event not found.");
  if (
    !paymentCampaignAcceptsNewPayments({
      status: campaign.status as string,
      startDate: campaign.start_date as string | null,
      endDate: campaign.end_date as string | null,
      kind: campaign.kind as string | null,
      eventDate: (campaign as { event_date?: string | null }).event_date,
      eventStartTime: (campaign as { event_start_time?: string | null })
        .event_start_time,
      eventFinishTime: (campaign as { event_finish_time?: string | null })
        .event_finish_time,
    })
  ) {
    throw new Error("This event is closed or outside its dates.");
  }

  const results = [];
  for (const guest of list) {
    if (guest.fullName.trim().length < 2) {
      throw new Error(`Enter a name for ${guest.email}.`);
    }
    results.push(
      await issueComplimentaryEventTicket({
        campaignId: access.campaignId,
        paymentAccountId: access.paymentAccountId,
        createdBy: (campaign.created_by as string) || user.id,
        campaignTitle: access.campaignTitle,
        organizationName: access.organizationName,
        guest,
      })
    );
  }

  revalidatePath(`/org/payments/c/${input.campaignId}`);
  const emailed = results.filter((r) => r.emailSent).length;
  const skipped = results.some((r) => r.emailSkipped);
  return {
    added: results.length,
    emailed,
    emailSkipped: skipped,
    message:
      results.length === 1
        ? emailed
          ? "Comp ticket issued and emailed."
          : "Comp ticket issued. Copy the admit link if the email did not send."
        : `${results.length} comp tickets issued. ${emailed} emailed.`,
  };
}

export async function resendPaidEventTicket(input: {
  campaignId: string;
  participantId: string;
}) {
  const user = await requireUser();
  await requireEventCheckInAccess({
    userId: user.id,
    campaignId: input.campaignId,
  });
  const admin = createAdminClient();
  // "*" tolerates databases without the optional complimentary column.
  const { data: part } = await admin
    .from("payment_campaign_participants")
    .select("*")
    .eq("id", input.participantId)
    .eq("payment_campaign_id", input.campaignId)
    .maybeSingle();
  if (!part?.program_bill_id) throw new Error("This guest does not have a ticket yet.");
  if (part.complimentary) throw new Error("Use Resend on the comp ticket list.");
  const ticket = await loadEventTicketByBillId(part.program_bill_id as string);
  if (!ticket || ticket.status === "void") {
    throw new Error("This ticket is no longer valid.");
  }
  const emailed = await sendPaidEventTicketEmailIfNeeded(ticket.id, true);
  if (!emailed.sent) {
    throw new Error(emailed.error || "Could not send the email.");
  }
  revalidatePath(`/org/payments/c/${input.campaignId}`);
  return "Ticket email sent.";
}

export async function resendEventCompTicket(input: {
  campaignId: string;
  participantId: string;
}) {
  const user = await requireUser();
  const access = await requireEventCheckInAccess({
    userId: user.id,
    campaignId: input.campaignId,
  });
  const admin = createAdminClient();
  let part:
    | {
        id: string;
        full_name: string | null;
        email: string | null;
        program_bill_id: string | null;
        complimentary?: boolean | null;
      }
    | null = null;
  {
    const full = await admin
      .from("payment_campaign_participants")
      .select("id, full_name, email, program_bill_id, complimentary")
      .eq("id", input.participantId)
      .eq("payment_campaign_id", input.campaignId)
      .maybeSingle();
    if (full.error?.message?.includes("complimentary")) {
      const fallback = await admin
        .from("payment_campaign_participants")
        .select("id, full_name, email, program_bill_id")
        .eq("id", input.participantId)
        .eq("payment_campaign_id", input.campaignId)
        .maybeSingle();
      part = fallback.data;
    } else {
      part = full.data;
    }
  }
  if (!part?.email) throw new Error("This guest has no email.");
  if (part.complimentary === false) {
    throw new Error("Only comp tickets can be resent from this list.");
  }
  const ticket = part.program_bill_id
    ? await loadEventTicketByBillId(part.program_bill_id as string)
    : null;
  if (!ticket || ticket.status === "void") {
    throw new Error("This comp ticket is no longer valid.");
  }
  const [{ data: owner }, { data: bill }] = await Promise.all([
    admin.from("payment_campaign_participants").select("user_id").eq("id", part.id).maybeSingle(),
    admin.from("program_bills").select("unique_link_token").eq("id", part.program_bill_id).maybeSingle(),
  ]);
  const site = getSiteUrl().replace(/\/$/, "");
  const emailed = await sendCompTicketEmail({
    to: part.email as string,
    guestName: (part.full_name as string) || "Guest",
    eventTitle: access.campaignTitle,
    organizationName: access.organizationName,
    admitCode: ticket.admitCode,
    admitUrl: `${site}/admit/${encodeURIComponent(ticket.admitCode)}`,
    saveUrl:
      owner?.user_id || !bill?.unique_link_token
        ? null
        : compSaveUrl(bill.unique_link_token as string, part.email as string),
  });
  if (!emailed.sent) {
    throw new Error(emailed.error || "Could not send the email.");
  }
  return "Comp ticket email sent.";
}

export async function revokeEventCompTicket(input: {
  campaignId: string;
  participantId: string;
}) {
  const user = await requireUser();
  await requireEventCheckInAccess({
    userId: user.id,
    campaignId: input.campaignId,
  });
  const admin = createAdminClient();
  let part:
    | {
        id: string;
        program_bill_id: string | null;
        complimentary?: boolean | null;
      }
    | null = null;
  {
    const full = await admin
      .from("payment_campaign_participants")
      .select("id, program_bill_id, complimentary")
      .eq("id", input.participantId)
      .eq("payment_campaign_id", input.campaignId)
      .maybeSingle();
    if (full.error?.message?.includes("complimentary")) {
      const fallback = await admin
        .from("payment_campaign_participants")
        .select("id, program_bill_id")
        .eq("id", input.participantId)
        .eq("payment_campaign_id", input.campaignId)
        .maybeSingle();
      part = fallback.data;
    } else {
      part = full.data;
    }
  }
  if (!part) throw new Error("Guest not found.");
  if (part.complimentary === false) {
    throw new Error("Only unused comp tickets can be revoked here.");
  }
  if (part.program_bill_id) {
    const { loadPassesForBills } = await import("@/lib/event-passes");
    if ((await loadPassesForBills([part.program_bill_id])).length) {
      throw new Error("Only unused comp tickets can be revoked here.");
    }
  }
  if (part.program_bill_id) {
    const ticket = await loadEventTicketByBillId(part.program_bill_id as string);
    if (ticket?.status === "checked_in") {
      throw new Error("This ticket was already used at the door.");
    }
    await voidEventTicketForBill(part.program_bill_id as string);
    await admin
      .from("program_bills")
      .update({ status: "cancelled" })
      .eq("id", part.program_bill_id);
  }
  revalidatePath(`/org/payments/c/${input.campaignId}`);
  return "Comp ticket revoked.";
}
