import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  isFundraiserOpenForParticipantAccess,
  PARTICIPANT_CAMPAIGN_ENDED_MESSAGE,
} from "@heart-and-hustle/shared";
import { maybeSendFundraiserJoinCopy } from "@/lib/participant-copy-email";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  fundraiserId: z.string().uuid(),
  fullName: z.string().trim().min(1).max(200),
  teamName: z.string().trim().min(1).max(200),
  jerseyNumber: z.string().trim().max(20).nullable().optional(),
});

/**
 * Authenticated mobile join: link an existing account to a fundraiser.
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

  const admin = createAdminClient();
  const { data: fr, error: frErr } = await admin
    .from("fundraisers")
    .select("id, team_name, school_name, status, start_date, end_date")
    .eq("id", parsed.data.fundraiserId)
    .maybeSingle();

  if (frErr) {
    return NextResponse.json(
      { error: "Could not verify fundraiser." },
      { status: 500 }
    );
  }
  if (!fr || !isFundraiserOpenForParticipantAccess(fr)) {
    return NextResponse.json(
      { error: PARTICIPANT_CAMPAIGN_ENDED_MESSAGE },
      { status: 404 }
    );
  }
  if (fr.team_name.trim() !== parsed.data.teamName.trim()) {
    return NextResponse.json(
      { error: "Team does not match this fundraiser. Go back and join again." },
      { status: 400 }
    );
  }

  const { data: existing, error: existingErr } = await admin
    .from("athletes")
    .select("id")
    .eq("fundraiser_id", fr.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (existingErr) {
    return NextResponse.json({ error: existingErr.message }, { status: 500 });
  }
  if (existing) {
    return NextResponse.json({ ok: true, alreadyJoined: true });
  }

  const { data: inserted, error: insErr } = await admin
    .from("athletes")
    .insert({
      fundraiser_id: fr.id,
      user_id: user.id,
      full_name: parsed.data.fullName,
      team_name: fr.team_name,
      jersey_number: parsed.data.jerseyNumber?.trim()
        ? parsed.data.jerseyNumber.trim()
        : null,
      personal_goal: null,
    })
    .select("unique_link_token")
    .maybeSingle();

  if (insErr) {
    if (insErr.code === "23505") {
      return NextResponse.json({ ok: true, alreadyJoined: true });
    }
    return NextResponse.json({ error: insErr.message }, { status: 400 });
  }

  if (inserted?.unique_link_token) {
    await maybeSendFundraiserJoinCopy({
      userId: user.id,
      teamName: String(fr.team_name ?? ""),
      schoolName: String(fr.school_name ?? ""),
      donateToken: String(inserted.unique_link_token),
    }).catch(() => undefined);
  }

  return NextResponse.json({ ok: true, alreadyJoined: false });
}
