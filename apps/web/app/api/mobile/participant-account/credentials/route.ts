import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { userFromBearer } from "@/lib/mobile-auth";
import { loadParticipantProfile } from "@/lib/participant-account";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  currentPassword: z.string().min(1).max(128),
  email: z.string().email().optional(),
  newPassword: z.string().min(8).max(128).optional(),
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
      { error: parsed.error.errors[0]?.message ?? "Invalid request." },
      { status: 400 }
    );
  }
  if (!parsed.data.email && !parsed.data.newPassword) {
    return NextResponse.json(
      { error: "Enter a new email or password." },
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

  const admin = createAdminClient();
  const patch: { email?: string; password?: string; email_confirm?: boolean } =
    {};
  if (parsed.data.email) {
    patch.email = parsed.data.email.trim().toLowerCase();
    patch.email_confirm = true;
  }
  if (parsed.data.newPassword) patch.password = parsed.data.newPassword;

  const { error } = await admin.auth.admin.updateUserById(auth.user.id, patch);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const profile = await loadParticipantProfile({
    id: auth.user.id,
    email: patch.email ?? auth.user.email,
    user_metadata: auth.user.user_metadata as Record<string, unknown>,
  });
  return NextResponse.json({ ok: true, profile });
}
