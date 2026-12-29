import { NextResponse } from "next/server";
import { z } from "zod";
import {
  decideGuestApproval,
  resetStudentPassCode,
  revokeStudentPass,
  updateGuestDetails,
} from "@/lib/event-pass-ops";
import { passErrorResponse, passRequestUser } from "@/lib/event-pass-http";

export const dynamic = "force-dynamic";

const target = { campaignId: z.string().uuid(), ticketId: z.string().uuid() };
const bodySchema = z.discriminatedUnion("action", [
  z.object({ ...target, action: z.literal("decide"), decision: z.enum(["approved", "declined"]) }),
  z.object({
    ...target,
    action: z.literal("edit_guest"),
    guest: z.object({
      firstName: z.string().max(100),
      lastName: z.string().max(100),
      outsideSchool: z.boolean(),
      school: z.string().max(200).nullable().optional(),
    }),
  }),
  z.object({ ...target, action: z.literal("revoke") }),
  z.object({ campaignId: z.string().uuid(), action: z.literal("reset_code") }),
]);

export async function POST(request: Request) {
  try {
    const actor = await passRequestUser(request);
    if (!actor) return NextResponse.json({ error: "Sign in to manage this event." }, { status: 401 });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    const body = parsed.data;
    let message: string;
    switch (body.action) {
      case "decide":
        message = await decideGuestApproval({ ...body, actor });
        break;
      case "edit_guest":
        message = await updateGuestDetails({ ...body, actor });
        break;
      case "revoke":
        message = await revokeStudentPass({ ...body, actor });
        break;
      case "reset_code":
        await resetStudentPassCode({ ...body, actor });
        message = "New code created. The old code, link, and QR code no longer work.";
        break;
    }
    return NextResponse.json({ message });
  } catch (e) {
    return passErrorResponse(e);
  }
}
