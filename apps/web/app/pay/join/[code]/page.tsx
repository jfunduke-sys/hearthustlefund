import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  isValidPaymentCampaignJoinCode,
  normalizePaymentCampaignJoinCode,
} from "@/lib/payment-campaign-join-code";
import { lookupPaymentCampaignByJoinCode } from "@/app/actions/payment-campaign-participants";
import { loadVerifiedEmailSetting } from "@/lib/email-verification";
import { loadParticipantProfile } from "@/lib/participant-account";
import { createClient } from "@/lib/supabase/server";
import type { JoinAccount } from "./verified-join";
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

  let verification: { account: JoinAccount | null } | null = null;
  if (looked.kind === "event" && looked.amountDue === 0 && (await loadVerifiedEmailSetting("join_code", looked.joinCode))?.required) {
    const {
      data: { user },
    } = await createClient().auth.getUser();
    const profile = user ? await loadParticipantProfile(user) : null;
    verification = {
      account: user
        ? { email: user.email ?? "", name: [profile?.firstName, profile?.lastName].filter(Boolean).join(" ") }
        : null,
    };
  }

  return (
    <JoinPaymentCampaignForm
      verification={verification}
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
