import type { SupabaseClient } from "@supabase/supabase-js";
import {
  generateRandomAdmitCode,
  generateRandomTeamJoinCode,
  parseAdmitScanPayload,
  paymentCampaignKind,
  type EventCheckInResult,
  type PaymentCampaignKind,
} from "@heart-and-hustle/shared";
import { createAdminClient } from "@/lib/supabase/admin";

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
  const free =
    eventBill &&
    (Number(campaign?.amount_due) === 0 || stated === 0);
  if (!free) return loadEventTicketByBillId(billId);

  if (bill.status !== "paid") {
    await admin.from("program_bills").update({ status: "paid" }).eq("id", billId);
  }
  return issueEventTicketForPaidBill({ billId });
}

/** Issue one admit code after an event ticket bill is paid. Idempotent. */
export async function issueEventTicketForPaidBill(input: {
  billId: string;
  paymentId?: string | null;
}): Promise<IssuedEventTicket | null> {
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("event_tickets")
    .select("id, admit_code, holder_name, status, payment_campaign_id")
    .eq("program_bill_id", input.billId)
    .maybeSingle();

  if (existing) {
    if (existing.status === "void") {
      await admin
        .from("event_tickets")
        .update({
          status: "issued",
          voided_at: null,
          program_payment_id: input.paymentId ?? null,
        })
        .eq("id", existing.id)
        .eq("status", "void");
    }
    const title = await campaignTitle(admin, existing.payment_campaign_id as string);
    return {
      id: existing.id as string,
      admitCode: existing.admit_code as string,
      holderName: (existing.holder_name as string) || "Guest",
      status: existing.status === "void" ? "issued" : (existing.status as string),
      campaignId: existing.payment_campaign_id as string,
      campaignTitle: title,
    };
  }

  const { data: bill } = await admin
    .from("program_bills")
    .select(
      "id, kind, status, student_name, payment_campaign_id, payment_account_id, payment_campaign_participant_id"
    )
    .eq("id", input.billId)
    .maybeSingle();
  if (!bill?.payment_campaign_id || !bill.payment_account_id) return null;

  const kind = await loadCampaignKind(admin, bill.payment_campaign_id as string);
  if (kind !== "event" && bill.kind !== "event_ticket") return null;
  if (bill.status === "cancelled" || bill.status === "refunded") return null;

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
    if (error.code === "23505") {
      return issueEventTicketForPaidBill(input);
    }
    if (error.message.includes("event_tickets")) return null;
    throw new Error(error.message);
  }
  if (!inserted) return null;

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
  const { data, error } = await admin
    .from("event_tickets")
    .select("id, admit_code, holder_name, status, payment_campaign_id")
    .eq("program_bill_id", billId)
    .maybeSingle();
  if (error || !data) return null;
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
};

export async function checkInEventTicket(input: {
  campaignId: string;
  rawCode: string;
  scannerUserId: string;
  stationLabel?: string | null;
}): Promise<CheckInEventTicketResult> {
  const admin = createAdminClient();
  const parsed = parseAdmitScanPayload(input.rawCode);
  const { data, error } = await admin.rpc("check_in_event_ticket", {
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
  return {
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
