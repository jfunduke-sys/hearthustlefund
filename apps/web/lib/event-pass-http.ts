import { NextResponse } from "next/server";
import { userFromBearer } from "@/lib/mobile-auth";
import { EmailVerificationError } from "@/lib/email-verification";
import { EventPassError, type PassActor } from "@/lib/event-pass-ops";

export function passErrorResponse(e: unknown) {
  if (e instanceof EmailVerificationError) {
    return NextResponse.json({ error: e.message, needsVerification: e.needsVerification }, { status: e.status });
  }
  if (e instanceof EventPassError) {
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
  console.error("[event pass]", e);
  return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
}

/** Mobile sends a bearer token. The web uses its session cookie. */
export async function passRequestUser(request: Request): Promise<PassActor | null> {
  if (request.headers.get("authorization")?.startsWith("Bearer ")) {
    const auth = await userFromBearer(request);
    if ("error" in auth) throw new EventPassError(auth.error, auth.status);
    return auth.user;
  }
  const { createClient } = await import("@/lib/supabase/server");
  const {
    data: { user },
  } = await createClient().auth.getUser();
  return user ?? null;
}
