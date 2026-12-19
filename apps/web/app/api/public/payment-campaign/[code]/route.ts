import { NextResponse } from "next/server";
import { lookupPaymentCampaignByJoinCode } from "@/app/actions/payment-campaign-participants";

export const dynamic = "force-dynamic";

/** Mobile / public: look up a payment campaign by join code. */
export async function GET(
  _request: Request,
  { params }: { params: { code: string } }
) {
  const code = String(params.code ?? "");
  const result = await lookupPaymentCampaignByJoinCode(code);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }
  return NextResponse.json({
    product: "payment" as const,
    campaignTitle: result.campaignTitle,
    organizationName: result.organizationName,
    programName: result.programName,
    joinCode: result.joinCode,
    amountDue: result.amountDue,
    kind: result.kind ?? "payment",
  });
}
