import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { userFromBearer } from "@/lib/mobile-auth";
import { loadParticipantProfile } from "@/lib/participant-account";
import { EmailVerificationError, checkEmailCode, findAccountIdByEmail, sendEmailCode, verifiedMetadata } from "@/lib/email-verification";
import { clientIpFromHeaders } from "@/lib/event-pass-ops";
import { passErrorResponse } from "@/lib/event-pass-http";
import { getSiteUrl } from "@/lib/site-config";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  currentPassword: z.string().min(1).max(128),
  email: z.string().email().optional(),
  newPassword: z.string().min(8).max(128).optional(),
  /** Set by clients that can ask for the code sent to the new address. */
  supportsCode: z.boolean().optional(),
  codeId: z.string().max(40).optional(),
  code: z.string().max(12).optional(),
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
  const patch: { email?: string; password?: string; email_confirm?: boolean; app_metadata?: Record<string, unknown> } =
    {};
  const nextEmail = parsed.data.email?.trim().toLowerCase();
  if (nextEmail) {
    if (nextEmail === auth.user.email.toLowerCase()) {
      return NextResponse.json({ error: "That is already your email." }, { status: 400 });
    }
    const purpose = `change:${auth.user.id}`;
    try {
      if (await findAccountIdByEmail(nextEmail)) {
        throw new EmailVerificationError("Another account already uses that email.", 409);
      }
      if (parsed.data.codeId && parsed.data.code) {
        const checked = await checkEmailCode(parsed.data.codeId, parsed.data.code);
        if (checked.purpose !== purpose || checked.email !== nextEmail) {
          throw new EmailVerificationError("Ask for a new code for this email.");
        }
      } else if (parsed.data.supportsCode) {
        const codeId = await sendEmailCode({ email: nextEmail, purpose, ip: clientIpFromHeaders(request.headers) });
        return NextResponse.json({ ok: false, needsCode: true, codeId });
      } else {
        throw new EmailVerificationError(
          `Changing your email needs a verification code. Update the app or change it at ${getSiteUrl()}/my/account`,
          403,
          true
        );
      }
    } catch (e) {
      return passErrorResponse(e);
    }
    patch.email = nextEmail;
    patch.email_confirm = true;
    patch.app_metadata = verifiedMetadata(nextEmail);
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
