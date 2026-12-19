import { notFound } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import { adminGetCampaignDetail } from "@/app/actions/admin-payment-ops";
import AdminPaymentCampaignClient from "./admin-payment-campaign-client";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminPaymentCampaignPage({
  params,
}: {
  params: Promise<{ campaignId: string }>;
}) {
  noStore();
  const { campaignId } = await params;
  try {
    const detail = await adminGetCampaignDetail(campaignId);
    return <AdminPaymentCampaignClient initialDetail={detail} />;
  } catch (e) {
    if (e instanceof Error && e.message === "Campaign not found.") notFound();
    throw e;
  }
}
