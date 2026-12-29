import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { userFromBearer } from "@/lib/mobile-auth";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  currentPassword: z.string().min(1).max(128),
});

export async function POST(request: Request) {
  const auth = await userFromBearer(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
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
      { error: "Enter your current password to delete this account." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: coachRows } = await admin
    .from("fundraisers")
    .select("id")
    .eq("coach_id", auth.user.id)
    .limit(1);
  if (coachRows?.length) {
    return NextResponse.json(
      {
        error:
          "This login is an organizer account. Delete it from the organizer website, or contact support.",
      },
      { status: 400 }
    );
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon || !auth.user.email) {
    return NextResponse.json(
      { error: "Could not verify the current password." },
      { status: 500 }
    );
  }
  const checker = createClient(url, anon, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signErr } = await checker.auth.signInWithPassword({
    email: auth.user.email,
    password: parsed.data.currentPassword,
  });
  if (signErr) {
    return NextResponse.json(
      { error: "Current password is incorrect." },
      { status: 401 }
    );
  }

  await admin.from("athletes").update({ user_id: null }).eq("user_id", auth.user.id);
  await admin
    .from("payment_campaign_participants")
    .update({ user_id: null })
    .eq("user_id", auth.user.id);
  await admin.from("participant_profiles").delete().eq("user_id", auth.user.id);

  const { data: files } = await admin.storage
    .from("participant-avatars")
    .list(auth.user.id);
  if (files?.length) {
    await admin.storage
      .from("participant-avatars")
      .remove(files.map((f) => `${auth.user.id}/${f.name}`));
  }

  const { error: delErr } = await admin.auth.admin.deleteUser(auth.user.id);
  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
