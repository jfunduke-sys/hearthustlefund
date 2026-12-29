import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { maybeSendFundraiserJoinCopy } from "@/lib/participant-copy-email";

/**
 * Participant account creation — no SMS opt-in fields. Twilio/US carrier policy:
 * agreeing to SMS must not appear bundled with signup; opt-in is a separate
 * step post-account (dashboard or sms-phone API after session exists).
 */
export const athleteSignupBodySchema = z.object({
  fundraiserId: z.string().uuid(),
  email: z.string().email().transform((e) => e.toLowerCase().trim()),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(1).max(200),
  teamName: z.string().trim().min(1).max(200),
  jerseyNumber: z.string().trim().max(20).nullable().optional(),
  confirmAge13OrOlder: z.literal(true, {
    message:
      "You must confirm you are at least 13 years old to create an account.",
  }),
});

export type AthleteSignupResult =
  | { ok: true }
  | { ok: false; error: string; status: number };

export async function registerAthleteParticipant(
  raw: unknown
): Promise<AthleteSignupResult> {
  const parsed = athleteSignupBodySchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.errors[0]?.message ?? "Invalid request.",
      status: 400,
    };
  }
  const {
    fundraiserId,
    email,
    password,
    fullName,
    teamName,
    jerseyNumber,
  } = parsed.data;

  const admin = createAdminClient();
  const { data: fr, error: frErr } = await admin
    .from("fundraisers")
    .select("id, team_name, school_name, status")
    .eq("id", fundraiserId)
    .maybeSingle();

  if (frErr) {
    return {
      ok: false,
      error: "Could not verify fundraiser.",
      status: 500,
    };
  }
  if (!fr || fr.status !== "active") {
    return {
      ok: false,
      error: "This fundraiser is not available for new joins.",
      status: 404,
    };
  }
  if (fr.team_name.trim() !== teamName.trim()) {
    return {
      ok: false,
      error: "Team does not match this fundraiser. Go back and join again.",
      status: 400,
    };
  }

  const { data: created, error: cuErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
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
      return {
        ok: false,
        error:
          "This email already has an account. If you saw a connection error right after creating it, the account may still have been created—open the Sign in tab on the first screen and use this email and password. Otherwise sign in, then use Team join to open this campaign.",
        status: 409,
      };
    }
    return { ok: false, error: cuErr.message, status: 400 };
  }

  const userId = created.user.id;

  const { data: inserted, error: insErr } = await admin
    .from("athletes")
    .insert({
      fundraiser_id: fundraiserId,
      user_id: userId,
      full_name: fullName,
      team_name: fr.team_name,
      jersey_number: jerseyNumber?.trim() ? jerseyNumber.trim() : null,
      personal_goal: null,
    })
    .select("unique_link_token")
    .maybeSingle();

  if (insErr) {
    await admin.auth.admin.deleteUser(userId);
    if (insErr.code === "23505") {
      return {
        ok: false,
        error: "You're already on this team. Sign in to open your dashboard.",
        status: 409,
      };
    }
    return { ok: false, error: insErr.message, status: 400 };
  }

  if (inserted?.unique_link_token) {
    await maybeSendFundraiserJoinCopy({
      userId,
      teamName: String(fr.team_name ?? ""),
      schoolName: String(fr.school_name ?? ""),
      donateToken: String(inserted.unique_link_token),
    }).catch(() => undefined);
  }

  return { ok: true };
}
