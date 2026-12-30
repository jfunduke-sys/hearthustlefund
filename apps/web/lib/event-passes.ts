import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_EVENT_PASS_SETTINGS,
  DOUBLE_MEMO_HEADING,
  STUDENT_PASS_CODE_LENGTH,
  TEAM_JOIN_CHARSET,
  eventPassPath,
  isEventPassToken,
  isPassUsable,
  linkedPersonLabel,
  GUEST_APPROVAL_LABEL,
  formatAdmitCodeDisplay,
  passLightShowCode,
  type EventPassDetails,
  type EventPassKind,
  type EventPassSettings,
  type GuestApprovalStatus,
  type PublicEventPass,
  type PublicEventPassGroup,
} from "@heart-and-hustle/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { TICKET_EVENT_COLUMNS, ticketEventInfoFromRow } from "@/lib/ticket-event-info";
import { loadTicketPurchase, ticketReceiptExtras } from "@/lib/ticket-receipt";
import { publicLightShowStateForCampaign } from "@/lib/light-show-server";

export type EventPassRow = {
  id: string;
  payment_campaign_id: string;
  payment_account_id: string;
  payment_campaign_participant_id: string | null;
  program_bill_id: string;
  program_payment_id: string | null;
  holder_name: string;
  admit_code: string;
  status: string;
  issued_at: string;
  checked_in_at: string | null;
  voided_at: string | null;
  ticket_email_sent_at: string | null;
  pass_kind: EventPassKind;
  pass_token: string;
  double_order_id: string | null;
  guest_first_name: string | null;
  guest_last_name: string | null;
  guest_outside: boolean;
  guest_school: string | null;
  approval_status: GuestApprovalStatus | null;
  decided_by: string | null;
  decided_by_label: string | null;
  decided_at: string | null;
  student_user_id: string | null;
  revoked_by_label: string | null;
};

export const EVENT_PASS_SELECT =
  "id, payment_campaign_id, payment_account_id, payment_campaign_participant_id, program_bill_id, program_payment_id, holder_name, admit_code, status, issued_at, checked_in_at, voided_at, ticket_email_sent_at, pass_kind, pass_token, double_order_id, guest_first_name, guest_last_name, guest_outside, guest_school, approval_status, decided_by, decided_by_label, decided_at, student_user_id, revoked_by_label";

export function passSiteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
    "https://www.hearthustlefund.com"
  );
}

/** True when the double/student pass migration has not been applied. */
export function isMissingPassSchema(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (["42703", "42P01", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(error.code ?? "")) {
    return true;
  }
  return /does not exist|schema cache/i.test(error.message ?? "");
}

function rowsOrEmpty(res: {
  data: unknown;
  error: { code?: string; message: string } | null;
}): EventPassRow[] {
  if (res.error) {
    if (isMissingPassSchema(res.error)) return [];
    throw new Error(res.error.message);
  }
  return sortPasses((res.data ?? []) as EventPassRow[]);
}

function sortPasses(rows: EventPassRow[]): EventPassRow[] {
  return [...rows].sort(
    (a, b) => Number(a.pass_kind === "double_guest") - Number(b.pass_kind === "double_guest")
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export type StoredEventPassSettings = EventPassSettings & { studentCode: string | null };

export function generateStudentPassCode(): string {
  let out = "";
  for (let i = 0; i < STUDENT_PASS_CODE_LENGTH; i++) {
    out += TEAM_JOIN_CHARSET[randomInt(TEAM_JOIN_CHARSET.length)];
  }
  return out;
}

export async function loadEventPassSettings(campaignId: string): Promise<StoredEventPassSettings> {
  const admin = createAdminClient();
  type SettingsRow = {
    double_enabled: boolean;
    double_price: number | string | null;
    double_memo?: string | null;
    student_enabled: boolean;
    student_code: string | null;
    student_cap: number | null;
  };
  const columns = "double_enabled, double_price, student_enabled, student_code, student_cap";
  const load = async (select: string) =>
    (await admin
      .from("event_pass_settings")
      .select(select)
      .eq("payment_campaign_id", campaignId)
      .maybeSingle()) as unknown as { data: SettingsRow | null; error: { code?: string; message: string } | null };
  let { data, error } = await load(`${columns}, double_memo`);
  // Keep ticket options working if the memo migration has not run.
  if (error && isMissingPassSchema(error)) ({ data, error } = await load(columns));
  if (error && !isMissingPassSchema(error)) throw new Error(error.message);
  if (!data) return { ...DEFAULT_EVENT_PASS_SETTINGS, studentCode: null };
  return {
    doubleEnabled: data.double_enabled === true,
    doublePrice: data.double_price != null ? Number(data.double_price) : null,
    doubleMemo: data.double_memo ?? null,
    studentEnabled: data.student_enabled === true,
    studentCap: data.student_cap != null ? Number(data.student_cap) : null,
    studentCode: (data.student_code as string | null) ?? null,
  };
}

/** Saves validated settings. Callers check organizer access first. */
export async function saveEventPassSettings(
  campaignId: string,
  userId: string,
  next: EventPassSettings
): Promise<StoredEventPassSettings> {
  const admin = createAdminClient();
  const current = await loadEventPassSettings(campaignId);
  const untouched =
    !next.doubleEnabled &&
    !next.studentEnabled &&
    !current.doubleEnabled &&
    !current.studentEnabled;
  if (untouched) return current;

  const saved: StoredEventPassSettings = {
    doubleEnabled: next.doubleEnabled,
    // Remember earlier values so turning an option back on is easy.
    doublePrice: next.doubleEnabled ? next.doublePrice : current.doublePrice,
    doubleMemo:
      next.doubleEnabled && next.doubleMemo !== undefined ? next.doubleMemo : current.doubleMemo ?? null,
    studentEnabled: next.studentEnabled,
    studentCap: next.studentEnabled ? next.studentCap : current.studentCap,
    studentCode:
      current.studentCode ?? (next.studentEnabled ? generateStudentPassCode() : null),
  };
  const { error } = await admin.from("event_pass_settings").upsert(
    {
      payment_campaign_id: campaignId,
      double_enabled: saved.doubleEnabled,
      double_price: saved.doublePrice,
      ...(saved.doubleMemo !== (current.doubleMemo ?? null) ? { double_memo: saved.doubleMemo } : {}),
      student_enabled: saved.studentEnabled,
      student_cap: saved.studentCap,
      student_code: saved.studentCode,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "payment_campaign_id" }
  );
  if (error) {
    throw new Error(
      isMissingPassSchema(error)
        ? "These ticket options are not set up yet. Run the double ticket and student pass migration in Supabase."
        : error.message
    );
  }
  return saved;
}

/** The double price buyers can pay right now, or null when it is not offered. */
export async function activeDoubleTicketPrice(campaignId: string): Promise<number | null> {
  const settings = await loadEventPassSettings(campaignId);
  if (!settings.doubleEnabled || !settings.doublePrice) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("payment_campaigns")
    .select("kind, amount_due")
    .eq("id", campaignId)
    .maybeSingle();
  if (data?.kind !== "event" || !(Number(data.amount_due) > 0)) return null;
  return settings.doublePrice;
}

// ---------------------------------------------------------------------------
// Loading passes
// ---------------------------------------------------------------------------

export async function loadPassesForBills(billIds: string[]): Promise<EventPassRow[]> {
  if (!billIds.length) return [];
  const admin = createAdminClient();
  return rowsOrEmpty(
    await admin
      .from("event_tickets")
      .select(EVENT_PASS_SELECT)
      .in("program_bill_id", billIds)
      .neq("pass_kind", "standard")
  );
}

export async function loadPassesForCampaign(campaignId: string): Promise<EventPassRow[]> {
  const admin = createAdminClient();
  return rowsOrEmpty(
    await admin
      .from("event_tickets")
      .select(EVENT_PASS_SELECT)
      .eq("payment_campaign_id", campaignId)
      .neq("pass_kind", "standard")
      .order("issued_at", { ascending: true })
  );
}

export async function loadPassBy(
  column: "id" | "admit_code" | "pass_token",
  value: string
): Promise<EventPassRow | null> {
  if (column === "pass_token" && !isEventPassToken(value)) return null;
  const admin = createAdminClient();
  const rows = rowsOrEmpty(
    await admin
      .from("event_tickets")
      .select(EVENT_PASS_SELECT)
      .eq(column, value)
      .neq("pass_kind", "standard")
  );
  return rows[0] ?? null;
}

export function linkedPass(row: EventPassRow, all: EventPassRow[]): EventPassRow | null {
  if (!row.double_order_id) return null;
  return all.find((o) => o.double_order_id === row.double_order_id && o.id !== row.id) ?? null;
}

export function passDetails(row: EventPassRow, all: EventPassRow[]): EventPassDetails {
  return {
    kind: row.pass_kind,
    holderName: row.holder_name,
    linkedName: linkedPass(row, all)?.holder_name ?? null,
    outsideGuest: row.guest_outside === true,
    school: row.guest_school ?? null,
    approvalStatus: row.approval_status ?? null,
  };
}

export function passRowUsable(row: EventPassRow): boolean {
  return isPassUsable({ status: row.status, approvalStatus: row.approval_status });
}

const awaitsApproval = (row: EventPassRow) => row.approval_status === "pending" && row.status === "issued";

/** Organizer memos by event, loaded only for events with a guest awaiting approval. */
export async function loadApprovalMemos(rows: EventPassRow[]): Promise<Map<string, string>> {
  const ids = Array.from(new Set(rows.filter(awaitsApproval).map((r) => r.payment_campaign_id)));
  const memos = new Map<string, string>();
  if (!ids.length) return memos;
  const { data, error } = await createAdminClient()
    .from("event_pass_settings")
    .select("payment_campaign_id, double_memo")
    .in("payment_campaign_id", ids);
  if (error) {
    if (!isMissingPassSchema(error)) console.error("Could not load approval memos", error.message);
    return memos;
  }
  for (const r of data ?? []) {
    if (r.double_memo) memos.set(r.payment_campaign_id as string, r.double_memo as string);
  }
  return memos;
}

export function toPublicPass(
  row: EventPassRow,
  all: EventPassRow[],
  lightShowEnabled: boolean,
  memo?: string | null
): PublicEventPass {
  const usable = passRowUsable(row);
  const admitUrl = `${passSiteUrl()}/admit/${encodeURIComponent(row.admit_code)}`;
  return {
    ...passDetails(row, all),
    token: row.pass_token,
    status: row.status,
    admitCode: usable ? row.admit_code : null,
    passPath: eventPassPath(row.pass_token),
    qrSrc: usable ? `/api/qr?url=${encodeURIComponent(admitUrl)}` : null,
    lightShowPath:
      usable && lightShowEnabled ? `/show/${passLightShowCode(row.pass_token)}` : null,
    ...(memo && awaitsApproval(row) ? { approvalMemo: memo } : {}),
  };
}

async function buildGroup(rows: EventPassRow[], visible: EventPassRow[]): Promise<PublicEventPassGroup> {
  const admin = createAdminClient();
  const first = rows[0]!;
  const [{ data: camp }, { data: acct }, show, memos] = await Promise.all([
    admin.from("payment_campaigns").select(`title, ${TICKET_EVENT_COLUMNS}`).eq("id", first.payment_campaign_id).maybeSingle(),
    admin.from("payment_accounts").select("organization_name").eq("id", first.payment_account_id).maybeSingle(),
    publicLightShowStateForCampaign(first.payment_campaign_id),
    loadApprovalMemos(visible),
  ]);
  const info = ticketEventInfoFromRow(camp);
  return {
    campaignTitle: (camp?.title as string) || "Event",
    organizationName: (acct?.organization_name as string) || "Organization",
    eventDateLabel: info.eventDateLabel,
    eventEnded: info.eventEnded,
    passes: visible.map((r) => toPublicPass(r, rows, show?.enabled === true && !info.eventEnded, info.eventEnded ? null : memos.get(r.payment_campaign_id))),
  };
}

/** The buyer's view of every pass on a bill, or null for standard tickets. */
export async function loadPublicPassesForBill(billId: string): Promise<PublicEventPassGroup | null> {
  const rows = await loadPassesForBills([billId]);
  return rows.length ? buildGroup(rows, rows) : null;
}

/** The main pass shows the whole purchase. A guest link shows only that guest. */
export async function loadPublicPassesByToken(token: string): Promise<PublicEventPassGroup | null> {
  const row = await loadPassBy("pass_token", token);
  if (!row) return null;
  const rows = row.double_order_id ? await loadPassesForBills([row.program_bill_id]) : [row];
  return buildGroup(rows, row.pass_kind === "double_main" ? rows : [row]);
}

export async function resolvePassLightShow(
  token: string
): Promise<{ ok: true; campaignId: string } | { ok: false; status: number; error: string }> {
  const row = await loadPassBy("pass_token", token);
  if (!row) return { ok: false, status: 404, error: "Show not found." };
  if (!passRowUsable(row)) {
    return {
      ok: false,
      status: 403,
      error:
        row.status === "void"
          ? "This pass is no longer valid."
          : "This guest pass has not been approved.",
    };
  }
  return { ok: true, campaignId: row.payment_campaign_id };
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

export function escapePassHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function loadPassBuyer(
  admin: SupabaseClient,
  row: EventPassRow
): Promise<{ email: string | null; name: string; userId: string | null }> {
  const [{ data: payment }, { data: bill }, { data: part }] = await Promise.all([
    row.program_payment_id
      ? admin.from("program_payments").select("payer_email, payer_name").eq("id", row.program_payment_id).maybeSingle()
      : Promise.resolve({ data: null }),
    admin.from("program_bills").select("payer_email, payer_name, student_name").eq("id", row.program_bill_id).maybeSingle(),
    row.payment_campaign_participant_id
      ? admin.from("payment_campaign_participants").select("email, user_id").eq("id", row.payment_campaign_participant_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const pick = (...values: unknown[]) =>
    values.map((v) => (typeof v === "string" ? v.trim() : "")).find(Boolean) ?? null;
  return {
    email: pick(payment?.payer_email, bill?.payer_email, part?.email),
    name: pick(payment?.payer_name, bill?.payer_name, bill?.student_name) ?? "there",
    userId: (part?.user_id as string | null) ?? null,
  };
}

export function describePass(details: EventPassDetails): string[] {
  const lines: string[] = [];
  const linked = linkedPersonLabel(details.kind, details.linkedName);
  if (linked) lines.push(linked);
  if (details.outsideGuest) {
    lines.push(`Outside Guest · ${details.school ?? ""}`.trim());
    if (details.approvalStatus) lines.push(`Status: ${GUEST_APPROVAL_LABEL[details.approvalStatus]}`);
  }
  return lines;
}

export function buildDoubleTicketEmail(input: {
  buyerName: string;
  eventTitle: string;
  organizationName: string;
  rows: EventPassRow[];
  memo?: string | null;
  footerText?: string;
  footerHtml?: string;
}) {
  const site = passSiteUrl();
  const e = escapePassHtml;
  const text = [
    `Hi ${input.buyerName},`,
    "",
    `Your double ticket for ${input.eventTitle} from ${input.organizationName} is confirmed. Each person has their own pass and can check in separately.`,
    "",
  ];
  const html = [
    `<p>Hi ${e(input.buyerName)},</p>`,
    `<p>Your double ticket for <strong>${e(input.eventTitle)}</strong> from ${e(input.organizationName)} is confirmed. Each person has their own pass and can check in separately.</p>`,
  ];
  if (input.memo && input.rows.some(awaitsApproval)) {
    text.push(`${DOUBLE_MEMO_HEADING}:`, input.memo, "");
    html.push(`<p><strong>${DOUBLE_MEMO_HEADING}</strong><br/>${e(input.memo).replace(/\n/g, "<br/>")}</p>`);
  }
  for (const row of input.rows) {
    const url = `${site}${eventPassPath(row.pass_token)}`;
    const details = describePass(passDetails(row, input.rows));
    const access = passRowUsable(row)
      ? `Admit code: ${formatAdmitCodeDisplay(row.admit_code)}`
      : row.approval_status === "pending"
        ? "This pass unlocks after the organizer approves your guest."
        : "This pass is locked.";
    text.push(row.holder_name, ...details, access, url, "");
    html.push(
      `<p><strong>${e(row.holder_name)}</strong><br/>${[...details, access].map(e).join("<br/>")}<br/><a href="${e(url)}">Open ${e(row.holder_name)}'s pass</a></p>`
    );
  }
  text.push("Each code works once.", "", input.footerText ?? "");
  html.push("<p>Each code works once.</p>", input.footerHtml ?? "");
  return {
    subject: `Your double ticket for ${input.eventTitle}`,
    text: text.join("\n"),
    html: html.join(""),
  };
}

export async function sendDoubleTicketEmail(
  rows: EventPassRow[],
  force = false
): Promise<{ sent: boolean; skipped: boolean; error: string | null }> {
  const main = rows.find((r) => r.pass_kind === "double_main");
  if (!main || main.status === "void") {
    return { sent: false, skipped: true, error: "Ticket is not available." };
  }
  if (!force && main.ticket_email_sent_at) return { sent: false, skipped: true, error: null };

  const admin = createAdminClient();
  const buyer = await loadPassBuyer(admin, main);
  if (!buyer.email) return { sent: false, skipped: true, error: "No email on this ticket." };

  // Claim the send so a webhook and the thank-you page cannot both email.
  const stamp = new Date().toISOString();
  if (!force) {
    const { data: claimed } = await admin
      .from("event_tickets")
      .update({ ticket_email_sent_at: stamp })
      .eq("id", main.id)
      .is("ticket_email_sent_at", null)
      .select("id");
    if (!claimed?.length) return { sent: false, skipped: true, error: null };
  }

  const [{ data: camp }, { data: acct }] = await Promise.all([
    admin.from("payment_campaigns").select("title").eq("id", main.payment_campaign_id).maybeSingle(),
    admin.from("payment_accounts").select("organization_name").eq("id", main.payment_account_id).maybeSingle(),
  ]);
  const { sendTransactionalEmail } = await import("@/lib/send-transactional-email");
  const { appStoreEmailHtml, appStoreEmailText } = await import("@/lib/app-store-email");
  const extras = ticketReceiptExtras(
    await loadTicketPurchase(admin, {
      billId: main.program_bill_id,
      participantId: main.payment_campaign_participant_id,
      paymentId: main.program_payment_id,
    }),
    passSiteUrl()
  );
  const result = await sendTransactionalEmail({
    to: buyer.email,
    ...buildDoubleTicketEmail({
      buyerName: buyer.name,
      eventTitle: (camp?.title as string) || "Event",
      organizationName: (acct?.organization_name as string) || "the organizer",
      rows,
      memo: (await loadApprovalMemos(rows)).get(main.payment_campaign_id),
      footerText: extras.text + appStoreEmailText(),
      footerHtml: extras.html + appStoreEmailHtml(),
    }),
  });
  if (!result.ok) {
    if (!force) {
      await admin.from("event_tickets").update({ ticket_email_sent_at: null }).eq("id", main.id);
    }
    return { sent: false, skipped: Boolean(result.skipped), error: result.error };
  }
  await admin.from("event_tickets").update({ ticket_email_sent_at: stamp }).eq("program_bill_id", main.program_bill_id);
  return { sent: true, skipped: false, error: null };
}
