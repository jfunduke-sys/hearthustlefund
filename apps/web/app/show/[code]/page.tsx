import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  isValidPaymentCampaignJoinCode,
  normalizePaymentCampaignJoinCode,
} from "@/lib/payment-campaign-join-code";
import ShowPlayer from "./show-player";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Light show",
    robots: { index: false, follow: false },
  };
}

export default function LightShowJoinPage({
  params,
}: {
  params: { code: string };
}) {
  const code = normalizePaymentCampaignJoinCode(params.code);
  if (!isValidPaymentCampaignJoinCode(code)) notFound();
  return <ShowPlayer code={code} />;
}
