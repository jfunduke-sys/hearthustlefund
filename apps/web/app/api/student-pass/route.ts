import { NextResponse } from "next/server";
import { z } from "zod";
import { claimStudentPass, clientIpFromHeaders, lookupStudentPass } from "@/lib/event-pass-ops";
import { passErrorResponse, passRequestUser } from "@/lib/event-pass-http";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  code: z.string().max(40),
  firstName: z.string().max(100).nullable().optional(),
  lastName: z.string().max(100).nullable().optional(),
});

export async function GET(request: Request) {
  try {
    const user = await passRequestUser(request);
    const found = await lookupStudentPass({
      code: new URL(request.url).searchParams.get("code") ?? "",
      ip: clientIpFromHeaders(request.headers),
      user,
    });
    return NextResponse.json(found, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return passErrorResponse(e);
  }
}

export async function POST(request: Request) {
  try {
    const user = await passRequestUser(request);
    if (!user) {
      return NextResponse.json({ error: "Sign in to claim your Free Student Pass." }, { status: 401 });
    }
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    return NextResponse.json(
      await claimStudentPass({ ...parsed.data, ip: clientIpFromHeaders(request.headers), user })
    );
  } catch (e) {
    return passErrorResponse(e);
  }
}
