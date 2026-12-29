import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { userFromBearer } from "@/lib/mobile-auth";
import {
  loadParticipantProfile,
  upsertParticipantProfile,
} from "@/lib/participant-account";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  emailCopiesEnabled: z.boolean().optional(),
});

export async function GET(request: Request) {
  const auth = await userFromBearer(request);
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const profile = await loadParticipantProfile({
    id: auth.user.id,
    email: auth.user.email,
    user_metadata: auth.user.user_metadata as Record<string, unknown>,
  });
  return NextResponse.json({ profile });
}

export async function PATCH(request: Request) {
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
  const parsed = patchSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.errors[0]?.message ?? "Invalid request." },
      { status: 400 }
    );
  }

  try {
    await upsertParticipantProfile(auth.user.id, parsed.data);
    if (parsed.data.firstName || parsed.data.lastName) {
      const current = await loadParticipantProfile({
        id: auth.user.id,
        email: auth.user.email,
        user_metadata: auth.user.user_metadata as Record<string, unknown>,
      });
      const fullName = `${current.firstName} ${current.lastName}`.trim();
      const admin = createAdminClient();
      await admin.auth.admin.updateUserById(auth.user.id, {
        user_metadata: {
          ...auth.user.user_metadata,
          first_name: current.firstName,
          last_name: current.lastName,
          full_name: fullName,
          name: fullName,
        },
      });
    }
    const profile = await loadParticipantProfile({
      id: auth.user.id,
      email: auth.user.email,
      user_metadata: {
        ...(auth.user.user_metadata as Record<string, unknown>),
        first_name: parsed.data.firstName,
        last_name: parsed.data.lastName,
      },
    });
    return NextResponse.json({ profile });
  } catch (e: unknown) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not save account info." },
      { status: 400 }
    );
  }
}
