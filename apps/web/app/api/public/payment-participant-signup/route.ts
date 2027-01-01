import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { joinPaymentCampaignAndCreatePayLink } from "@/lib/join-payment-campaign";
import { isStudentPassCodeFormat } from "@heart-and-hustle/shared";
import { clientIpFromHeaders, createStudentPassAccount } from "@/lib/event-pass-ops";
import { passErrorResponse } from "@/lib/event-pass-http";
import { EmailVerificationError, emailProofValid, loadVerifiedEmailSetting, verifiedMetadata } from "@/lib/email-verification";
import { normalizePaymentCampaignJoinCode } from "@/lib/payment-campaign-join-code";
import { getSiteUrl } from "@/lib/site-config";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  joinCode: z.string().trim().min(1).max(32),
  email: z.string().email().transform((e) => e.toLowerCase().trim()),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(200),
  firstName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  proof: z.string().max(1000).nullable().optional(),
  confirmAge13OrOlder: z.literal(true, {
    message:
      "You must confirm you are at least 13 years old to create an account.",
  }),
});

/**
 * Mobile: create a participant account and join a payment campaign in one step
 * (mirrors athlete-signup for fundraising).
 */
export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.errors[0]?.message ?? "Invalid request." },
      { status: 400 }
    );
  }

  const { joinCode, email, password, fullName, phone } = parsed.data;
  if (isStudentPassCodeFormat(joinCode)) {
    // The student signs in next and then claims the pass.
    try {
      await createStudentPassAccount({
        code: joinCode,
        ip: clientIpFromHeaders(request.headers),
        email,
        password,
        fullName,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        proof: parsed.data.proof,
      });
      return NextResponse.json({ ok: true, freeStudentPass: true });
    } catch (e) {
      return passErrorResponse(e);
    }
  }

  const admin = createAdminClient();
  const code = normalizePaymentCampaignJoinCode(joinCode);
  const verified = emailProofValid(parsed.data.proof, email, `event:${code}`);
  if (!verified) {
    try {
      if ((await loadVerifiedEmailSetting("join_code", code))?.required) {
        throw new EmailVerificationError(
          `This event needs a verified email. If you are not asked for a code, open ${getSiteUrl()}/pay/join/${code}`,
          403,
          true
        );
      }
    } catch (e) {
      return passErrorResponse(e);
    }
  }

  const { data: created, error: cuErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    ...(verified ? { app_metadata: verifiedMetadata(email) } : {}),
    user_metadata: {
      full_name: fullName,
      name: fullName,
    },
  });

  if (cuErr) {
    const msg = cuErr.message.toLowerCase();
    if (
      msg.includes("already") ||
      msg.includes("registered") ||
      msg.includes("exists")
    ) {
      return NextResponse.json(
        {
          error:
            "This email already has an account. Open Sign In, then join again with your payment campaign code while signed in — or use Forgot Password if needed.",
        },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: cuErr.message }, { status: 400 });
  }

  const userId = created.user?.id;
  if (!userId) {
    return NextResponse.json(
      { error: "Could not create account." },
      { status: 500 }
    );
  }

  try {
    const joined = await joinPaymentCampaignAndCreatePayLink({
      joinCode,
      studentName: fullName,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      email,
      phone: phone ?? null,
      userId,
      emailVerified: verified,
      billKind: "team_dues",
    });
    return NextResponse.json({
      ok: true,
      token: joined.token,
      participantId: joined.participantId,
      amountDue: joined.amountDue,
      campaignTitle: joined.campaignTitle,
      organizationName: joined.organizationName,
      programName: joined.programName,
      studentName: joined.studentName,
    });
  } catch (e: unknown) {
    // Roll back auth user if join failed so they can retry cleanly.
    try {
      await admin.auth.admin.deleteUser(userId);
    } catch {
      /* ignore */
    }
    return NextResponse.json(
      {
        error: e instanceof Error ? e.message : "Could not join payment campaign.",
      },
      { status: 400 }
    );
  }
}
