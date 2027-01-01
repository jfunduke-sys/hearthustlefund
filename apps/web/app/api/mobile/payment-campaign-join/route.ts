import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { joinPaymentCampaignAndCreatePayLink } from "@/lib/join-payment-campaign";
import { EmailVerificationError, isEmailVerified } from "@/lib/email-verification";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  joinCode: z.string().trim().min(1).max(32),
  fullName: z.string().trim().min(2).max(200),
  firstName: z.string().trim().max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
});

/**
 * Authenticated mobile join: link an existing account to a payment campaign.
 */
export async function POST(request: Request) {
  const auth = request.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : null;
  if (!token) {
    return NextResponse.json(
      { error: "Missing Authorization bearer token." },
      { status: 401 }
    );
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    return NextResponse.json(
      { error: "Server Supabase configuration is incomplete." },
      { status: 500 }
    );
  }

  const supabase = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const {
    data: { user },
    error: userErr,
  } = await supabase.auth.getUser();
  if (userErr || !user) {
    return NextResponse.json(
      { error: "Invalid or expired session." },
      { status: 401 }
    );
  }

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

  try {
    const joined = await joinPaymentCampaignAndCreatePayLink({
      joinCode: parsed.data.joinCode,
      studentName: parsed.data.fullName,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      email: user.email ?? null,
      phone: parsed.data.phone ?? null,
      userId: user.id,
      emailVerified: isEmailVerified(user),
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
      alreadyJoined: joined.alreadyJoined === true,
    });
  } catch (e: unknown) {
    if (e instanceof EmailVerificationError) {
      return NextResponse.json({ error: e.message, needsVerification: true }, { status: e.status });
    }
    return NextResponse.json(
      {
        error: e instanceof Error ? e.message : "Could not join payment campaign.",
      },
      { status: 400 }
    );
  }
}
