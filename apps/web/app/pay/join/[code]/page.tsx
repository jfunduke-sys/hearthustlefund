import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  isValidPaymentCampaignJoinCode,
  normalizePaymentCampaignJoinCode,
} from "@/lib/payment-campaign-join-code";
import { lookupPaymentCampaignByJoinCode } from "@/app/actions/payment-campaign-participants";
import JoinPaymentCampaignForm from "./join-form";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadEventPassSettings } from "@/lib/event-passes";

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

  let doublePrice: number | null = null;
  let studentPassOffered = false;
  if (looked.kind === "event" && looked.amountDue > 0) {
    const { data: camp } = await createAdminClient()
      .from("payment_campaigns")
      .select("id")
      .eq("join_code", looked.joinCode)
      .maybeSingle();
    if (camp) {
      const settings = await loadEventPassSettings(camp.id as string);
      doublePrice = settings.doubleEnabled ? settings.doublePrice : null;
      studentPassOffered = settings.studentEnabled;
    }
  }

  return (
    <JoinPaymentCampaignForm
      doublePrice={doublePrice}
      studentPassOffered={studentPassOffered}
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
