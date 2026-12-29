import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  isValidPaymentCampaignJoinCode,
  normalizePaymentCampaignJoinCode,
} from "@/lib/payment-campaign-join-code";
import { parsePassLightShowCode } from "@heart-and-hustle/shared";
import { resolvePassLightShow } from "@/lib/event-passes";
import ShowPlayer from "./show-player";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Light show",
    robots: { index: false, follow: false },
  };
}

export default async function LightShowJoinPage({
  params,
}: {
  params: { code: string };
}) {
  const passToken = parsePassLightShowCode(params.code);
  if (passToken) {
    const access = await resolvePassLightShow(passToken);
    if (!access.ok) {
      if (access.status === 404) notFound();
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
          <div className="max-w-md rounded-2xl border bg-white p-6 text-center">
            <h1 className="text-xl font-bold text-hh-dark">Light show unavailable</h1>
            <p className="mt-2 text-sm text-slate-600">{access.error}</p>
          </div>
        </div>
      );
    }
    return <ShowPlayer code={params.code} />;
  }
  const code = normalizePaymentCampaignJoinCode(params.code);
  if (!isValidPaymentCampaignJoinCode(code)) notFound();
  return <ShowPlayer code={code} />;
}
