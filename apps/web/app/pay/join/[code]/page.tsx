import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  isValidPaymentCampaignJoinCode,
  normalizePaymentCampaignJoinCode,
} from "@/lib/payment-campaign-join-code";
import { lookupPaymentCampaignByJoinCode } from "@/app/actions/payment-campaign-participants";
import JoinPaymentCampaignForm from "./join-form";

export async function generateMetadata({
  params,
}: {
  params: { code: string };
}): Promise<Metadata> {
  const code = normalizePaymentCampaignJoinCode(params.code);
  const looked = isValidPaymentCampaignJoinCode(code)
    ? await lookupPaymentCampaignByJoinCode(code)
    : null;
  const title =
    looked && looked.ok
      ? `Join ${looked.campaignTitle}`
      : "Join payment campaign";
  return {
    title,
    robots: { index: false, follow: false },
  };
}

export default async function PayJoinPage({
  params,
}: {
  params: { code: string };
}) {
  const code = normalizePaymentCampaignJoinCode(params.code);
  if (!isValidPaymentCampaignJoinCode(code)) notFound();

  const looked = await lookupPaymentCampaignByJoinCode(code);
  if (!looked.ok) {
    return (
      <JoinPaymentCampaignForm
        joinCode={code}
        error={looked.error}
        campaignTitle={null}
        organizationName={null}
        programName={null}
        amountDue={null}
        kind="payment"
      />
    );
  }

  return (
    <JoinPaymentCampaignForm
      joinCode={looked.joinCode}
      error={null}
      campaignTitle={looked.campaignTitle}
      organizationName={looked.organizationName}
      programName={looked.programName}
      amountDue={looked.amountDue}
      kind={looked.kind ?? "payment"}
    />
  );
}
