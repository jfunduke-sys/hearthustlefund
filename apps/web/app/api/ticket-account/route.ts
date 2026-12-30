import { NextResponse } from "next/server";
import { z } from "zod";
import { PARTICIPANT_AGE_ATTESTATION_REQUIRED_ERROR } from "@heart-and-hustle/shared";
import { passErrorResponse } from "@/lib/event-pass-http";
import { userFromBearer } from "@/lib/mobile-auth";
import { createAccountForTicket, saveTicketToAccount } from "@/lib/ticket-account";

export const dynamic = "force-dynamic";

const token = z.string().min(8).max(100);
const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    token,
    proof: z.string().max(1000).nullable().optional(),
    email: z.string().trim().toLowerCase().email("Enter a valid email.").max(254),
    password: z.string().min(8, "Passwords must be at least 8 characters.").max(128),
    firstName: z.string().trim().min(1, "Enter your first and last name.").max(60),
    lastName: z.string().trim().min(1, "Enter your first and last name.").max(60),
    confirmAge13OrOlder: z.literal(true, { message: PARTICIPANT_AGE_ATTESTATION_REQUIRED_ERROR }),
  }),
  z.object({ action: z.literal("save"), token, proof: z.string().max(1000).nullable().optional() }),
]);

/** Creates an account for a paid ticket, or saves that ticket to the signed-in account. */
export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.errors[0]?.message ?? "Invalid request." }, { status: 400 });
  }
  try {
    if (parsed.data.action === "create") {
      await createAccountForTicket(parsed.data);
    } else {
      const auth = await userFromBearer(request);
      if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
      await saveTicketToAccount(parsed.data.token, auth.user, parsed.data.proof);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return passErrorResponse(e);
  }
}
