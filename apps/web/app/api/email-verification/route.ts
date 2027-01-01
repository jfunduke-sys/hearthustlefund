import { NextResponse } from "next/server";
import { z } from "zod";
import { formatAdmitCodeDisplay } from "@heart-and-hustle/shared";
import {
  EmailVerificationError,
  checkEmailCode,
  emailProofValid,
  findAccountIdByEmail,
  isEmailVerified,
  issueEmailProof,
  loadVerifiedEmailSetting,
  markEmailVerified,
  requireEmail,
  sendEmailCode,
} from "@/lib/email-verification";
import { EventPassError, assertStudentCodeOpen, clientIpFromHeaders, studentProofScope } from "@/lib/event-pass-ops";
import { passErrorResponse, passRequestUser } from "@/lib/event-pass-http";
import { escapePassHtml } from "@/lib/event-passes";
import { joinPaymentCampaignAndCreatePayLink, lookupPaymentCampaignByJoinCode } from "@/lib/join-payment-campaign";
import { normalizePaymentCampaignJoinCode } from "@/lib/payment-campaign-join-code";
import { emailedSaveTicketPath, loadSavableTicket, ticketProofScope } from "@/lib/ticket-account";
import { MONEY_LOCK_BUSY, withMoneyLock } from "@/lib/money-lock";
import { sendTransactionalEmail } from "@/lib/send-transactional-email";
import { getSiteUrl } from "@/lib/site-config";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const target = z.object({ kind: z.enum(["student", "event", "ticket", "account"]), ref: z.string().max(100).default("") });
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), target, email: z.string().max(254).optional() }),
  z.object({ action: z.literal("check"), id: z.string().max(40), code: z.string().max(12) }),
  z.object({
    action: z.literal("join"),
    joinCode: z.string().max(40),
    email: z.string().max(254),
    proof: z.string().max(1000),
    name: z.string().trim().min(2, "Enter the guest name.").max(200),
    firstName: z.string().trim().max(60).optional(),
    lastName: z.string().trim().max(60).optional(),
    phone: z.string().max(40).nullable().optional(),
  }),
]);

const eventScope = (code: string) => `event:${normalizePaymentCampaignJoinCode(code)}`;

async function openEvent(code: string) {
  const looked = await lookupPaymentCampaignByJoinCode(code);
  if (!looked.ok) throw new EventPassError(looked.error, 404);
  const setting = await loadVerifiedEmailSetting("join_code", looked.joinCode);
  if (!setting?.required) throw new EventPassError("This event no longer asks for a code. Reload the page.");
  return setting;
}

async function sendGuestTicket(to: string, joined: { participantId: string; token: string; studentName: string; campaignTitle: string }) {
  const { data: t } = await createAdminClient()
    .from("event_tickets")
    .select("admit_code")
    .eq("payment_campaign_participant_id", joined.participantId)
    .maybeSingle();
  if (!t) return;
  const site = getSiteUrl();
  const url = `${site}/admit/${encodeURIComponent(t.admit_code as string)}`;
  const save = `${site}${emailedSaveTicketPath(joined.token, to)}`;
  const code = formatAdmitCodeDisplay(t.admit_code as string);
  const e = escapePassHtml;
  await sendTransactionalEmail({
    to,
    subject: `Your free ticket for ${joined.campaignTitle}`,
    text: `Hi ${joined.studentName},\n\nYour ticket for ${joined.campaignTitle} is ready.\nAdmit code: ${code}\n${url}\n\nShow this code at the door. It works once.\n\nSave to my account: ${save}`,
    html: `<p>Hi ${e(joined.studentName)},</p><p>Your ticket for <strong>${e(joined.campaignTitle)}</strong> is ready.</p><p>Admit code: <strong>${e(code)}</strong></p><p><a href="${e(url)}">Open your ticket</a></p><p>Show this code at the door. It works once.</p><p><a href="${e(save)}">Save to my account</a></p>`,
  });
}

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.errors[0]?.message ?? "Invalid request." }, { status: 400 });
  }
  const body = parsed.data;
  const ip = clientIpFromHeaders(request.headers);
  try {
    if (body.action === "start") {
      const { kind, ref } = body.target;
      if (kind === "account") {
        const user = await passRequestUser(request);
        if (!user) throw new EventPassError("Sign in again to continue.", 401);
        if (isEmailVerified(user)) return NextResponse.json({ next: "done" });
        const id = await sendEmailCode({ email: user.email ?? "", purpose: `account:${user.id}`, ip });
        return NextResponse.json({ next: "code", id });
      }
      const email = requireEmail(body.email);
      let purpose: string;
      if (kind === "student") {
        await assertStudentCodeOpen(ref, ip);
        purpose = studentProofScope(ref);
      } else if (kind === "event") {
        await openEvent(ref);
        purpose = eventScope(ref);
      } else {
        const ticket = await loadSavableTicket(ref);
        if (!ticket?.needsVerifiedEmail || ticket.userId) throw new EventPassError("This ticket can't be saved to an account.", 404);
        if (ticket.lockedEmail && ticket.lockedEmail !== email) {
          throw new EventPassError(`Use ${ticket.lockedEmail}, the address this ticket was sent to.`);
        }
        purpose = ticketProofScope(ref);
      }
      if (await findAccountIdByEmail(email)) return NextResponse.json({ next: "signin" });
      return NextResponse.json({ next: "code", id: await sendEmailCode({ email, purpose, ip }) });
    }

    if (body.action === "check") {
      // Email changes are confirmed by the credentials route, which also checks the password.
      const { data: pending } = /^[0-9a-f-]{36}$/i.test(body.id)
        ? await createAdminClient().from("email_verification_codes").select("purpose").eq("id", body.id).maybeSingle()
        : { data: null };
      const pendingFor = String(pending?.purpose ?? "");
      if (pendingFor.startsWith("change:")) throw new EventPassError("Invalid request.");
      const user = pendingFor.startsWith("account:") ? await passRequestUser(request) : null;
      if (pendingFor.startsWith("account:") && pendingFor !== `account:${user?.id}`) {
        throw new EventPassError("Sign in again to continue.", 401);
      }
      const { email, purpose } = await checkEmailCode(body.id, body.code);
      if (user) {
        if ((user.email ?? "").toLowerCase() !== email) throw new EventPassError("Your email changed. Ask for a new code.");
        await markEmailVerified(user);
        return NextResponse.json({ ok: true });
      }
      return NextResponse.json({ ok: true, proof: issueEmailProof(email, purpose) });
    }

    const email = requireEmail(body.email);
    if (!emailProofValid(body.proof, email, eventScope(body.joinCode))) {
      throw new EmailVerificationError("That took too long. Ask for a new code.", 403, true);
    }
    const event = await openEvent(body.joinCode);
    if (await findAccountIdByEmail(email)) throw new EventPassError("This email already has an account. Sign in to continue.", 409);
    const joined = await withMoneyLock(`free-join:${event.id}:${email}`, () =>
      joinPaymentCampaignAndCreatePayLink({
        joinCode: body.joinCode,
        studentName: body.name,
        firstName: body.firstName,
        lastName: body.lastName,
        email,
        phone: body.phone ?? null,
        emailVerified: true,
      })
    ).catch((e: unknown) => {
      if (e instanceof Error && e.message === MONEY_LOCK_BUSY) throw new EventPassError("Your ticket is still being created. Try again in a moment.", 409);
      throw e instanceof Error && !(e instanceof EmailVerificationError) ? new EventPassError(e.message) : e;
    });
    if (!joined.alreadyJoined) await sendGuestTicket(email, joined).catch(() => undefined);
    return NextResponse.json({
      token: joined.token,
      alreadyJoined: joined.alreadyJoined === true,
      saveProof: issueEmailProof(email, ticketProofScope(joined.token)),
    });
  } catch (e) {
    return passErrorResponse(e);
  }
}
