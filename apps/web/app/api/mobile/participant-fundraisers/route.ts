import { NextResponse } from "next/server";
import { isFundraiserVisibleToParticipant } from "@heart-and-hustle/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { userFromBearer } from "@/lib/mobile-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await userFromBearer(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const admin = createAdminClient();
  const { data: athletes, error } = await admin
    .from("athletes")
    .select("id, full_name, fundraiser_id, unique_link_token, created_at")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const fundraiserIds = Array.from(
    new Set(
      (athletes ?? [])
        .map((row) => row.fundraiser_id as string)
        .filter(Boolean)
    )
  );
  if (fundraiserIds.length === 0) {
    return NextResponse.json({ fundraisers: [] });
  }

  const { data: fundraisers, error: frErr } = await admin
    .from("fundraisers")
    .select(
      "id, school_name, team_name, status, start_date, end_date, closed_at, school_logo_url, team_logo_url"
    )
    .in("id", fundraiserIds);
  if (frErr) {
    return NextResponse.json({ error: frErr.message }, { status: 500 });
  }

  const byId = new Map(
    (fundraisers ?? []).map((row) => [row.id as string, row] as const)
  );
  const visible = [];
  for (const athlete of athletes ?? []) {
    const fr = byId.get(athlete.fundraiser_id as string);
    if (!fr) continue;
    if (
      !isFundraiserVisibleToParticipant({
        status: fr.status as string,
        endDate: (fr.end_date as string | null) ?? null,
        closedAt: (fr.closed_at as string | null) ?? null,
      })
    ) {
      continue;
    }
    visible.push({
      athleteId: athlete.id,
      fullName: athlete.full_name,
      fundraiserId: fr.id,
      schoolName: fr.school_name,
      teamName: fr.team_name,
      status: fr.status,
      startDate: fr.start_date,
      endDate: fr.end_date,
      schoolLogoUrl: fr.school_logo_url,
      teamLogoUrl: fr.team_logo_url,
      donateToken: athlete.unique_link_token,
    });
  }

  return NextResponse.json({ fundraisers: visible });
}
