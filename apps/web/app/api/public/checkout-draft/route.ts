import { NextResponse } from "next/server";
import { saveCheckoutDraft } from "@/lib/checkout-draft";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    billId?: string;
    token?: string;
    ticketChoice?: string;
    guest?: {
      firstName?: string;
      lastName?: string;
      outsideSchool?: boolean;
      school?: string | null;
    } | null;
  } | null;
  const billId = String(body?.billId ?? "").trim();
  const token = String(body?.token ?? "").trim();
  const ticketChoice = body?.ticketChoice === "double" ? "double" : "single";
  if (!billId || !token) {
    return NextResponse.json({ error: "Invalid payment link." }, { status: 400 });
  }
  const saved = await saveCheckoutDraft({
    billId,
    token,
    ticketChoice,
    guest: body?.guest
      ? {
          firstName: body.guest.firstName ?? "",
          lastName: body.guest.lastName ?? "",
          outsideSchool: body.guest.outsideSchool === true,
          school: body.guest.school ?? "",
        }
      : null,
  });
  if (!saved.ok) {
    return NextResponse.json({ error: saved.error }, { status: saved.status });
  }
  return NextResponse.json({ ok: true });
}
