import { NextResponse } from "next/server";
import { hasPriorPaidEventTicket } from "@/lib/duplicate-event-ticket";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    billId?: string;
    token?: string;
    email?: string | null;
  } | null;
  const billId = String(body?.billId ?? "").trim();
  const token = String(body?.token ?? "").trim();
  if (!billId || !token) {
    return NextResponse.json({ duplicate: false });
  }
  const duplicate = await hasPriorPaidEventTicket({
    billId,
    token,
    email: body?.email ?? null,
  });
  return NextResponse.json({ duplicate });
}
