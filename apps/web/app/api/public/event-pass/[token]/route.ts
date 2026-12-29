import { NextResponse } from "next/server";
import { loadPublicPassesByToken } from "@/lib/event-passes";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { token: string } }) {
  const group = await loadPublicPassesByToken(params.token);
  if (!group) return NextResponse.json({ error: "Pass not found." }, { status: 404 });
  return NextResponse.json(group, { headers: { "Cache-Control": "no-store" } });
}
