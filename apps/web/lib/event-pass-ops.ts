import { createHash } from "node:crypto";
import {
  cleanPassText,
  eventPassPath,
  generateRandomAdmitCode,
  guestDetailsChanged,
  isStudentPassCodeFormat,
  normalizeStudentPassCode,
  parseAttendingStudentName,
  parseGuestDetails,
  paymentCampaignAcceptsNewPayments,
  splitPassName,
  type GuestDetails,
  type GuestDetailsInput,
} from "@heart-and-hustle/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { EMAIL_VERIFICATION_REQUIRED, studentPassClaimPath } from "@heart-and-hustle/shared";
import { EmailVerificationError, emailProofValid, isEmailVerified, requireVerifiedEmail, verifiedMetadata } from "@/lib/email-verification";
import { requireEventCheckInAccess } from "@/lib/event-check-in-access";
import { loadParticipantProfile, upsertParticipantProfile } from "@/lib/participant-account";
import {
  activeDoubleTicketPrice,
  escapePassHtml,
  generateStudentPassCode,
  isMissingPassSchema,
  loadEventPassSettings,
  loadPassBuyer,
  loadPassBy,
  loadPassesForBills,
  linkedPass,
  passSiteUrl,
  sendDoubleTicketEmail,
  type EventPassRow,
} from "@/lib/event-passes";

export class EventPassError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Double ticket checkout
// ---------------------------------------------------------------------------

export type DoubleCheckoutInput = {
  attendeeName?: string | null;
  attendeeConfirmed?: boolean | null;
  expectedPrice?: number | null;
  guest?: GuestDetailsInput | null;
};

export async function billHasSettledDoubleOrder(billId: string): Promise<boolean> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("event_double_orders")
    .select("id")
    .eq("program_bill_id", billId)
    .neq("status", "pending");
  if (error && !isMissingPassSchema(error)) throw new Error(error.message);
  return Boolean(data?.length);
}

/** Double tickets need a fresh, unpaid event bill with a single line. */
export async function doubleOfferForBill(bill: {
  id: string;
  status: string;
  payment_campaign_id?: string | null;
}): Promise<number | null> {
  if (!bill.payment_campaign_id) return null;
  if (!["open", "viewed", "overdue"].includes(bill.status)) return null;
  const price = await activeDoubleTicketPrice(bill.payment_campaign_id);
  if (price == null) return null;
  const admin = createAdminClient();
  const [{ data: lines }, { data: payments }, { data: tickets }] = await Promise.all([
    admin.from("program_bill_lines").select("quantity, unit_amount").eq("bill_id", bill.id),
    admin.from("program_payments").select("id").eq("bill_id", bill.id),
    admin.from("event_tickets").select("id").eq("program_bill_id", bill.id),
  ]);
  if (lines?.length !== 1 || payments?.length || tickets?.length) return null;
  const line = lines[0]!;
  return Number(line.quantity) * Number(line.unit_amount) > 0 ? price : null;
}

async function eventHasRoomFor(campaignId: string, people: number): Promise<boolean> {
  const admin = createAdminClient();
  const { data: camp, error } = await admin
    .from("payment_campaigns")
    .select("max_tickets")
    .eq("id", campaignId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (camp?.max_tickets == null) return true;
  const { count, error: countErr } = await admin
    .from("event_tickets")
    .select("id", { count: "exact", head: true })
    .eq("payment_campaign_id", campaignId)
    .neq("status", "void");
  if (countErr) throw new Error(countErr.message);
  return (count ?? 0) + people <= Number(camp.max_tickets);
}

export async function createDoubleOrder(input: {
  bill: { id: string; status: string; payment_campaign_id?: string | null };
  checkout: DoubleCheckoutInput;
  payerEmail?: string | null;
}): Promise<{ orderId: string; price: number; holderName: string }> {
  const price = await doubleOfferForBill(input.bill);
  if (price == null) {
    throw new EventPassError("Double tickets are not available for this ticket link.");
  }
  const expected = input.checkout.expectedPrice;
  if (expected != null && Math.abs(Number(expected) - price) > 0.009) {
    throw new EventPassError(
      `The double ticket price changed to $${price.toFixed(2)}. Reload this page to continue.`,
      409
    );
  }
  const holder = parseAttendingStudentName(input.checkout.attendeeName);
  if (!holder.ok) throw new EventPassError(holder.error);
  if (input.checkout.attendeeConfirmed !== true) {
    throw new EventPassError("Confirm the name of the student who is attending.");
  }
  const guest = parseGuestDetails(input.checkout.guest);
  if (!guest.ok) throw new EventPassError(guest.error);
  if (
    guest.value.outsideSchool &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.payerEmail?.trim() ?? "")
  ) {
    throw new EventPassError("Enter your email so we can tell you when your guest is approved.");
  }
  const campaignId = input.bill.payment_campaign_id as string;
  if (!(await eventHasRoomFor(campaignId, 2))) {
    throw new EventPassError("There is not enough room left for a double ticket.");
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("event_double_orders")
    .insert({
      payment_campaign_id: campaignId,
      program_bill_id: input.bill.id,
      price,
      holder_name: holder.value,
      guest_first_name: guest.value.firstName,
      guest_last_name: guest.value.lastName,
      guest_outside: guest.value.outsideSchool,
      guest_school: guest.value.school,
      status: "pending",
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Could not start checkout.");
  return { orderId: data.id as string, price, holderName: holder.value };
}

export async function attachDoubleOrderSession(orderId: string, sessionId: string) {
  const admin = createAdminClient();
  await admin.from("event_double_orders").update({ stripe_session_id: sessionId }).eq("id", orderId);
}

export async function openDoubleOrderSessions(billId: string): Promise<string[]> {
  const admin = createAdminClient();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data } = await admin
    .from("event_double_orders")
    .select("stripe_session_id")
    .eq("program_bill_id", billId)
    .eq("status", "pending")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5);
  return (data ?? []).map((r) => r.stripe_session_id as string | null).filter((s): s is string => Boolean(s));
}

/** Called once a double ticket payment is recorded. Safe to repeat. */
export async function fulfillDoubleOrder(input: {
  orderId: string;
  billId: string;
  paymentId: string;
}): Promise<void> {
  const admin = createAdminClient();
  for (let attempt = 0; ; attempt++) {
    const { data, error } = await admin.rpc("issue_double_event_passes", {
      p_order_id: input.orderId,
      p_payment_id: input.paymentId,
      p_main_code: generateRandomAdmitCode(),
      p_guest_code: generateRandomAdmitCode(),
    });
    if (error) {
      if (error.code === "23505" && attempt < 3) continue;
      throw new Error(error.message);
    }
    const result = String((data as { result?: string } | null)?.result ?? "");
    if (result === "issued" || result === "existing") {
      await sendDoubleTicketEmail(await loadPassesForBills([input.billId]));
      return;
    }
    if (result !== "refunded") {
      // The payment stays on record for the organizer. Retrying cannot fix it.
      console.error("[double ticket] passes not issued", result, input.orderId, input.paymentId);
    }
    return;
  }
}

export async function refundDoubleOrderForPayment(paymentId: string): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.rpc("refund_double_event_passes", { p_payment_id: paymentId });
  if (error && !isMissingPassSchema(error)) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Organizer controls
// ---------------------------------------------------------------------------

export type PassActor = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
};

async function actorLabel(actor: PassActor, paymentAccountId: string): Promise<string> {
  const { data: member } = await createAdminClient()
    .from("payment_account_members")
    .select("first_name, last_name")
    .eq("payment_account_id", paymentAccountId)
    .eq("user_id", actor.id)
    .limit(1)
    .maybeSingle();
  const memberName = cleanPassText(`${cleanPassText(member?.first_name)} ${cleanPassText(member?.last_name)}`);
  if (memberName) return memberName;
  const meta = actor.user_metadata ?? {};
  const name =
    cleanPassText(meta.full_name) ||
    cleanPassText(meta.name) ||
    cleanPassText(`${cleanPassText(meta.first_name)} ${cleanPassText(meta.last_name)}`);
  return name || actor.email || "Organizer";
}

async function requireOrganizer(actor: PassActor | null, campaignId: string) {
  if (!actor?.id) throw new EventPassError("Sign in to manage this event.", 401);
  try {
    return await requireEventCheckInAccess({ userId: actor.id, campaignId });
  } catch (e) {
    throw new EventPassError(e instanceof Error ? e.message : "You do not have access to this event.", 403);
  }
}

async function requirePassOnEvent(campaignId: string, ticketId: string, kind: EventPassRow["pass_kind"]) {
  const row = await loadPassBy("id", ticketId);
  if (!row || row.payment_campaign_id !== campaignId || row.pass_kind !== kind) {
    throw new EventPassError("Pass not found on this event.", 404);
  }
  if (row.status === "void") throw new EventPassError("This pass is no longer valid.");
  return row;
}

async function recordGuestAction(
  row: EventPassRow,
  action: "approved" | "declined" | "edited" | "replaced",
  actor: PassActor,
  guestName: string,
  school: string | null
) {
  const admin = createAdminClient();
  const { error } = await admin.from("event_guest_decisions").insert({
    payment_campaign_id: row.payment_campaign_id,
    event_ticket_id: row.id,
    action,
    guest_name: guestName,
    guest_school: school,
    actor_id: actor.id,
    actor_label: await actorLabel(actor, row.payment_account_id),
  });
  if (error) console.error("[guest decision log]", error.message);
}

export function buildGuestDecisionEmail(input: {
  decision: "approved" | "declined";
  buyerName: string;
  guestName: string;
  school: string;
  holderName: string;
  eventTitle: string;
  organizationName: string;
  passUrl: string;
}) {
  const e = escapePassHtml;
  const approved = input.decision === "approved";
  const who = `${input.guestName} (${input.school})`;
  const lines = approved
    ? [
        `${input.organizationName} approved ${who} to attend ${input.eventTitle} with ${input.holderName}.`,
        "The guest pass is now unlocked and ready to use at the door.",
      ]
    : [
        `${input.organizationName} did not approve ${who} to attend ${input.eventTitle} with ${input.holderName}.`,
        `The guest pass stays locked. ${input.holderName}'s own pass still works.`,
        `Contact ${input.organizationName} to replace the guest or ask about a refund.`,
      ];
  return {
    subject: `${approved ? "Guest approved" : "Guest not approved"} for ${input.eventTitle}`,
    text: [`Hi ${input.buyerName},`, "", ...lines, "", input.passUrl].join("\n"),
    html: `<p>Hi ${e(input.buyerName)},</p>${lines.map((l) => `<p>${e(l)}</p>`).join("")}<p><a href="${e(input.passUrl)}">Open your tickets</a></p>`,
  };
}

export async function decideGuestApproval(input: {
  actor: PassActor | null;
  campaignId: string;
  ticketId: string;
  decision: "approved" | "declined";
}): Promise<string> {
  const access = await requireOrganizer(input.actor, input.campaignId);
  const actor = input.actor!;
  if (input.decision !== "approved" && input.decision !== "declined") {
    throw new EventPassError("Choose approve or decline.");
  }
  const row = await requirePassOnEvent(access.campaignId, input.ticketId, "double_guest");
  if (!row.guest_outside || row.approval_status !== "pending") {
    throw new EventPassError("This guest is not waiting for approval.");
  }
  const admin = createAdminClient();
  const { data: updated, error } = await admin
    .from("event_tickets")
    .update({
      approval_status: input.decision,
      decided_by: actor.id,
      decided_by_label: await actorLabel(actor, row.payment_account_id),
      decided_at: new Date().toISOString(),
    })
    .eq("id", row.id)
    .eq("payment_campaign_id", access.campaignId)
    .eq("status", "issued")
    .eq("approval_status", "pending")
    .eq("holder_name", row.holder_name)
    .select("id");
  if (error) throw new Error(error.message);
  if (!updated?.length) throw new EventPassError("This guest was just updated. Refresh and try again.", 409);
  await recordGuestAction(row, input.decision, actor, row.holder_name, row.guest_school);

  const main = linkedPass(row, await loadPassesForBills([row.program_bill_id]));
  const buyer = await loadPassBuyer(admin, row);
  let emailed = false;
  if (buyer.email) {
    const { sendTransactionalEmail } = await import("@/lib/send-transactional-email");
    const sent = await sendTransactionalEmail({
      to: buyer.email,
      ...buildGuestDecisionEmail({
        decision: input.decision,
        buyerName: buyer.name,
        guestName: row.holder_name,
        school: row.guest_school ?? "",
        holderName: main?.holder_name ?? "the ticket holder",
        eventTitle: access.campaignTitle,
        organizationName: access.organizationName,
        passUrl: `${passSiteUrl()}${eventPassPath((main ?? row).pass_token)}`,
      }),
    });
    emailed = sent.ok;
  }
  const verb = input.decision === "approved" ? "approved" : "declined";
  return emailed
    ? `${row.holder_name} ${verb}. The buyer was emailed.`
    : `${row.holder_name} ${verb}. We could not email the buyer, so please let them know.`;
}

export async function updateGuestDetails(input: {
  actor: PassActor | null;
  campaignId: string;
  ticketId: string;
  guest: GuestDetailsInput;
}): Promise<string> {
  const access = await requireOrganizer(input.actor, input.campaignId);
  const actor = input.actor!;
  const row = await requirePassOnEvent(access.campaignId, input.ticketId, "double_guest");
  if (row.status !== "issued") throw new EventPassError("This guest has already checked in.");
  const parsed = parseGuestDetails(input.guest);
  if (!parsed.ok) throw new EventPassError(parsed.error);
  const next = parsed.value;
  const current: GuestDetails = {
    firstName: row.guest_first_name ?? "",
    lastName: row.guest_last_name ?? "",
    outsideSchool: row.guest_outside === true,
    school: row.guest_school ?? null,
  };
  if (!guestDetailsChanged(current, next)) {
    throw new EventPassError("Change the guest's name or school first.");
  }
  const replacing = row.approval_status === "declined";
  const name = `${next.firstName} ${next.lastName}`;
  const patch: Record<string, unknown> = {
    holder_name: name,
    guest_first_name: next.firstName,
    guest_last_name: next.lastName,
    guest_outside: next.outsideSchool,
    guest_school: next.school,
    approval_status: next.outsideSchool ? "pending" : null,
    decided_by: null,
    decided_by_label: null,
    decided_at: null,
  };
  if (replacing) {
    // The declined guest may hold the old link.
    patch.admit_code = generateRandomAdmitCode();
    patch.pass_token = crypto.randomUUID();
  }
  const admin = createAdminClient();
  const { data: updated, error } = await admin
    .from("event_tickets")
    .update(patch)
    .eq("id", row.id)
    .eq("payment_campaign_id", access.campaignId)
    .eq("status", "issued")
    .select("id");
  if (error) throw new Error(error.message);
  if (!updated?.length) throw new EventPassError("This guest was just updated. Refresh and try again.", 409);
  await recordGuestAction(row, replacing ? "replaced" : "edited", actor, name, next.school);
  return next.outsideSchool
    ? `${name} saved and is waiting for approval.`
    : `${name} saved. The guest pass is ready to use.`;
}

export async function resetStudentPassCode(input: {
  actor: PassActor | null;
  campaignId: string;
}): Promise<string> {
  const access = await requireOrganizer(input.actor, input.campaignId);
  if (access.role !== "owner") {
    throw new EventPassError("Only the account admin can reset this code.", 403);
  }
  const settings = await loadEventPassSettings(access.campaignId);
  if (!settings.studentEnabled) throw new EventPassError("Turn on the Free Student Pass first.");
  const code = generateStudentPassCode();
  const admin = createAdminClient();
  const { error } = await admin
    .from("event_pass_settings")
    .update({ student_code: code, updated_by: access.userId, updated_at: new Date().toISOString() })
    .eq("payment_campaign_id", access.campaignId);
  if (error) throw new Error(error.message);
  return code;
}

export async function revokeStudentPass(input: {
  actor: PassActor | null;
  campaignId: string;
  ticketId: string;
}): Promise<string> {
  const access = await requireOrganizer(input.actor, input.campaignId);
  const actor = input.actor!;
  const row = await requirePassOnEvent(access.campaignId, input.ticketId, "student");
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const { data: updated, error } = await admin
    .from("event_tickets")
    .update({ status: "void", voided_at: now, revoked_by: actor.id, revoked_by_label: await actorLabel(actor, row.payment_account_id) })
    .eq("id", row.id)
    .eq("payment_campaign_id", access.campaignId)
    .neq("status", "void")
    .select("id");
  if (error) throw new Error(error.message);
  if (!updated?.length) throw new EventPassError("This pass is no longer valid.");
  await admin
    .from("program_bills")
    .update({ status: "cancelled", cancelled_at: now })
    .eq("id", row.program_bill_id);
  return `Free Student Pass revoked for ${row.holder_name}.`;
}

// ---------------------------------------------------------------------------
// Claiming a Free Student Pass
// ---------------------------------------------------------------------------

const FAILURE_WINDOW_MS = 15 * 60 * 1000;
export const STUDENT_CODE_USER_LIMIT = 8;
/** Higher than the per-account limit because a school often shares one network. */
export const STUDENT_CODE_IP_LIMIT = 40;

const INVALID_CODE = "That Free Student Pass code is not valid. Check with your organizer.";

export function clientIpFromHeaders(headers: { get(name: string): string | null }): string {
  return (
    headers.get("x-real-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

type Attempt = { ip: string; userId?: string | null };

function buckets(a: Attempt): Array<{ bucket: string; limit: number }> {
  const ipHash = createHash("sha256").update(a.ip || "unknown").digest("hex").slice(0, 32);
  const list = [{ bucket: `ip:${ipHash}`, limit: STUDENT_CODE_IP_LIMIT }];
  if (a.userId) list.push({ bucket: `user:${a.userId}`, limit: STUDENT_CODE_USER_LIMIT });
  return list;
}

async function assertNotRateLimited(a: Attempt) {
  const admin = createAdminClient();
  const since = new Date(Date.now() - FAILURE_WINDOW_MS).toISOString();
  for (const { bucket, limit } of buckets(a)) {
    const { count, error } = await admin
      .from("event_student_code_failures")
      .select("id", { count: "exact", head: true })
      .eq("bucket", bucket)
      .gte("created_at", since);
    if (error) throw new Error(error.message);
    if ((count ?? 0) >= limit) {
      throw new EventPassError("Too many incorrect codes. Wait 15 minutes and try again.", 429);
    }
  }
}

async function failCode(a: Attempt): Promise<never> {
  const admin = createAdminClient();
  await admin.from("event_student_code_failures").insert(buckets(a).map(({ bucket }) => ({ bucket })));
  if (Math.random() < 0.02) {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    await admin.from("event_student_code_failures").delete().lt("created_at", cutoff);
  }
  throw new EventPassError(INVALID_CODE, 404);
}

const CLAIM_ERRORS: Record<string, string> = {
  sign_in_required: "Sign in to claim your Free Student Pass.",
  disabled: "Free Student Passes are no longer being offered for this event.",
  closed: "This event is closed.",
  cap_reached: "All Free Student Passes for this event have been claimed.",
  at_capacity: "This event is at capacity.",
  has_ticket: "Your account already has a ticket for this event.",
};

async function resolveStudentCode(rawCode: string, attempt: Attempt) {
  await assertNotRateLimited(attempt);
  if (!isStudentPassCodeFormat(rawCode)) return failCode(attempt);
  const code = normalizeStudentPassCode(rawCode);
  const admin = createAdminClient();
  const { data: settings, error } = await admin
    .from("event_pass_settings")
    .select("payment_campaign_id, student_enabled, student_cap")
    .eq("student_code", code)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!settings) return failCode(attempt);

  const campaignId = settings.payment_campaign_id as string;
  const { data: camp } = await admin
    .from("payment_campaigns")
    .select("id, title, status, kind, amount_due, payment_account_id, event_date, event_start_time, event_finish_time")
    .eq("id", campaignId)
    .maybeSingle();
  if (!camp) return failCode(attempt);
  const { data: acct } = await admin
    .from("payment_accounts")
    .select("organization_name, program_name, status")
    .eq("id", camp.payment_account_id)
    .maybeSingle();

  let blocked: string | null = null;
  if (!settings.student_enabled || camp.kind !== "event" || !(Number(camp.amount_due) > 0)) {
    blocked = CLAIM_ERRORS.disabled!;
  } else if (!acct || acct.status === "cancelled" || acct.status === "suspended") {
    blocked = CLAIM_ERRORS.disabled!;
  } else if (
    !paymentCampaignAcceptsNewPayments({
      status: camp.status as string,
      kind: "event",
      eventDate: camp.event_date as string | null,
      eventStartTime: camp.event_start_time as string | null,
      eventFinishTime: camp.event_finish_time as string | null,
    })
  ) {
    blocked = CLAIM_ERRORS.closed!;
  } else if (settings.student_cap != null) {
    const { count } = await admin
      .from("event_tickets")
      .select("id", { count: "exact", head: true })
      .eq("payment_campaign_id", campaignId)
      .eq("pass_kind", "student")
      .neq("status", "void");
    if ((count ?? 0) >= Number(settings.student_cap)) blocked = CLAIM_ERRORS.cap_reached!;
  }

  return {
    code,
    campaignId,
    blocked,
    campaignTitle: (camp.title as string) || "Event",
    organizationName: (acct?.organization_name as string) || "Organization",
    programName: (acct?.program_name as string) || "",
  };
}

async function existingStudentPass(campaignId: string, userId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("event_tickets")
    .select("pass_token, holder_name")
    .eq("payment_campaign_id", campaignId)
    .eq("pass_kind", "student")
    .eq("student_user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as { pass_token: string; holder_name: string } | null;
}

export type StudentPassLookup = {
  code: string;
  campaignTitle: string;
  organizationName: string;
  programName: string;
  /** Why a new claim is unavailable. Signed-in holders can still reopen their pass. */
  unavailable: string | null;
  account: { email: string; name: string | null; verified: boolean } | null;
  existingPassPath: string | null;
};

async function accountName(user: PassActor): Promise<string | null> {
  const profile = await loadParticipantProfile(user);
  const first = cleanPassText(profile.firstName);
  const last = cleanPassText(profile.lastName);
  return first && last ? `${first} ${last}` : null;
}

export async function lookupStudentPass(input: {
  code: string;
  ip: string;
  user?: PassActor | null;
}): Promise<StudentPassLookup> {
  const found = await resolveStudentCode(input.code, { ip: input.ip, userId: input.user?.id });
  const existing = input.user ? await existingStudentPass(found.campaignId, input.user.id) : null;
  return {
    code: found.code,
    campaignTitle: found.campaignTitle,
    organizationName: found.organizationName,
    programName: found.programName,
    unavailable: existing ? null : found.blocked,
    account: input.user
      ? {
          email: input.user.email ?? "",
          name: existing?.holder_name ?? (await accountName(input.user)),
          verified: isEmailVerified(input.user),
        }
      : null,
    existingPassPath: existing ? eventPassPath(existing.pass_token) : null,
  };
}

function requireFullName(first: unknown, last: unknown) {
  const firstName = cleanPassText(first);
  const lastName = cleanPassText(last);
  if (!firstName || !lastName) throw new EventPassError("Enter your first and last name.");
  if (firstName.length > 60 || lastName.length > 60) throw new EventPassError("That name is too long.");
  return { firstName, lastName, fullName: `${firstName} ${lastName}` };
}

export async function claimStudentPass(input: {
  code: string;
  ip: string;
  user: PassActor | null;
  /** Used only when the account has no first and last name yet. */
  firstName?: string | null;
  lastName?: string | null;
}): Promise<{ passPath: string; alreadyClaimed: boolean }> {
  if (!input.user?.id) throw new EventPassError(CLAIM_ERRORS.sign_in_required!, 401);
  const user = input.user;
  const attempt = { ip: input.ip, userId: user.id };
  const found = await resolveStudentCode(input.code, attempt);

  const existing = await existingStudentPass(found.campaignId, user.id);
  if (existing) return { passPath: eventPassPath(existing.pass_token), alreadyClaimed: true };
  if (found.blocked) throw new EventPassError(found.blocked);
  requireVerifiedEmail(user, `${passSiteUrl()}${studentPassClaimPath(found.code)}`);

  let name = await accountName(user);
  if (!name) {
    const given = requireFullName(input.firstName, input.lastName);
    await upsertParticipantProfile(user.id, { firstName: given.firstName, lastName: given.lastName });
    name = given.fullName;
  }

  const admin = createAdminClient();
  for (let tries = 0; ; tries++) {
    const { data, error } = await admin.rpc("claim_free_student_pass", {
      p_campaign_id: found.campaignId,
      p_code: found.code,
      p_user_id: user.id,
      p_full_name: name,
      p_email: user.email?.trim().toLowerCase() || null,
      p_admit_code: generateRandomAdmitCode(),
    });
    if (error) {
      if (error.code === "23505" && tries < 3) continue;
      throw new Error(error.message);
    }
    const out = (data ?? {}) as { result?: string; ticketId?: string; passToken?: string };
    if (out.result === "invalid_code") return failCode(attempt);
    if ((out.result === "claimed" || out.result === "existing") && out.passToken && out.ticketId) {
      if (out.result === "claimed") {
        const { sendPaidEventTicketEmailIfNeeded } = await import("@/lib/event-tickets");
        await sendPaidEventTicketEmailIfNeeded(out.ticketId).catch(() => undefined);
      }
      return { passPath: eventPassPath(out.passToken), alreadyClaimed: out.result === "existing" };
    }
    throw new EventPassError(CLAIM_ERRORS[out.result ?? ""] ?? "Could not claim this pass.");
  }
}

export const studentProofScope = (code: string) => `student:${normalizeStudentPassCode(code)}`;

export async function assertStudentCodeOpen(code: string, ip: string): Promise<void> {
  const found = await resolveStudentCode(code, { ip });
  if (found.blocked) throw new EventPassError(found.blocked);
}

/** Creates the account for a valid code. The student then signs in and claims. */
export async function createStudentPassAccount(input: {
  code: string;
  ip: string;
  email: string;
  password: string;
  firstName?: string | null;
  lastName?: string | null;
  fullName?: string | null;
  proof?: string | null;
}): Promise<void> {
  const fallback = splitPassName(input.fullName);
  const name = requireFullName(input.firstName || fallback.firstName, input.lastName || fallback.lastName);
  const found = await resolveStudentCode(input.code, { ip: input.ip });
  if (found.blocked) throw new EventPassError(found.blocked);
  if (!emailProofValid(input.proof, input.email, studentProofScope(found.code))) {
    throw new EmailVerificationError(
      `${EMAIL_VERIFICATION_REQUIRED} If you are not asked for a code, open ${passSiteUrl()}${studentPassClaimPath(found.code)}`,
      403,
      true
    );
  }
  const admin = createAdminClient();
  const { error } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    app_metadata: verifiedMetadata(input.email),
    user_metadata: {
      full_name: name.fullName,
      name: name.fullName,
      first_name: name.firstName,
      last_name: name.lastName,
    },
  });
  if (error) {
    if (/already|registered|exists/i.test(error.message)) {
      throw new EventPassError("This email already has an account. Sign in to claim your pass.", 409);
    }
    throw new EventPassError(error.message);
  }
}
