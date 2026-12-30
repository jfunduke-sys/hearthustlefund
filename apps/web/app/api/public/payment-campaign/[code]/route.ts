import { NextResponse } from "next/server";
import { lookupPaymentCampaignByJoinCode } from "@/app/actions/payment-campaign-participants";
import { isStudentPassCodeFormat } from "@heart-and-hustle/shared";
import { clientIpFromHeaders, lookupStudentPass } from "@/lib/event-pass-ops";
import { passErrorResponse } from "@/lib/event-pass-http";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadEventPassSettings } from "@/lib/event-passes";
import { loadVerifiedEmailSetting } from "@/lib/email-verification";

export const dynamic = "force-dynamic";

/** Mobile / public: look up a payment campaign by join code. */
export async function GET(
  request: Request,
  { params }: { params: { code: string } }
) {
  const code = String(params.code ?? "");
  if (isStudentPassCodeFormat(code)) {
    try {
      const found = await lookupStudentPass({ code, ip: clientIpFromHeaders(request.headers) });
      return NextResponse.json({
        product: "payment" as const,
        campaignTitle: found.campaignTitle,
        organizationName: found.organizationName,
        programName: found.programName,
        joinCode: found.code,
        amountDue: 0,
        kind: "event",
        freeStudentPass: true,
      });
    } catch (e) {
      return passErrorResponse(e);
    }
  }
  const result = await lookupPaymentCampaignByJoinCode(code);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }
  let extras: { doublePrice?: number; studentPassOffered?: boolean; requiresVerifiedEmail?: boolean } = {};
  if (result.kind === "event" && result.amountDue === 0) {
    if ((await loadVerifiedEmailSetting("join_code", result.joinCode))?.required) extras.requiresVerifiedEmail = true;
  }
  if (result.kind === "event" && result.amountDue > 0) {
    const { data: camp } = await createAdminClient()
      .from("payment_campaigns")
      .select("id")
      .eq("join_code", result.joinCode)
      .maybeSingle();
    if (camp) {
      const s = await loadEventPassSettings(camp.id as string);
      extras = {
        ...(s.doubleEnabled && s.doublePrice ? { doublePrice: s.doublePrice } : {}),
        ...(s.studentEnabled ? { studentPassOffered: true } : {}),
      };
    }
  }
  return NextResponse.json({
    ...extras,
    product: "payment" as const,
    campaignTitle: result.campaignTitle,
    organizationName: result.organizationName,
    programName: result.programName,
    joinCode: result.joinCode,
    amountDue: result.amountDue,
    kind: result.kind ?? "payment",
  });
}
