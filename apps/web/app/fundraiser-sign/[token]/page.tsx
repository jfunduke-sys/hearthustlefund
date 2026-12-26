import { notFound } from "next/navigation";
import { getFundraiserSignInvite } from "@/app/actions/admin-fundraiser-sign";
import FundraiserSignClient from "./fundraiser-sign-client";

export const dynamic = "force-dynamic";

export default async function FundraiserSignPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const invite = await getFundraiserSignInvite(token);
  if (!invite) notFound();

  return (
    <FundraiserSignClient
      token={token}
      status={String(invite.status)}
      schoolName={String(invite.school_name)}
      activity={String(invite.sport_club_activity)}
      startDate={String(invite.fundraiser_start_date)}
      endDate={String(invite.fundraiser_end_date)}
      estimatedGoal={Number(invite.estimated_goal)}
      organizerName={`${invite.admin_first_name} ${invite.admin_last_name}`.trim()}
      organizerEmail={String(invite.admin_email)}
    />
  );
}
