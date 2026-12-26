import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  computePaymentCampaignBalance,
  formatEventSchedule,
  getEventDisplayStatus,
  paymentCampaignKind,
} from "@heart-and-hustle/shared";
import { getPrimaryLivePaymentMembership } from "@/lib/payment-account-membership";
import { isActiveProgramPayment } from "@/lib/active-program-payments";
import { syncExpiredPaymentCampaigns } from "@/app/actions/payment-campaigns";
import {
  campaignIsArchived,
  campaignNeedsPayout,
} from "@/lib/campaign-archive";
import OrgEventsClient from "./org-events-client";

export default async function OrgEventsPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/org/events");

  const admin = createAdminClient();
  const primary = await getPrimaryLivePaymentMembership(user.id);
  if (!primary) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">Events</h1>
        <p className="mt-2 text-slate-600">
          You don&apos;t have a payment account yet. Request one, or accept an
          invite from your organization admin.
        </p>
        <p className="mt-4">
          <Link href="/organizer" className="text-hh-primary underline">
            Back to Organizer Dashboard
          </Link>
        </p>
      </div>
    );
  }

  await syncExpiredPaymentCampaigns(primary.paymentAccountId).catch(
    () => undefined
  );

  const { data: account } = await admin
    .from("payment_accounts")
    .select("*")
    .eq("id", primary.paymentAccountId)
    .single();
  if (!account) redirect("/organizer");

  type CampaignDbRow = {
    id: string;
    title: string;
    status: string;
    activity_name?: string | null;
    kind?: string | null;
    event_date?: string | null;
    event_start_time?: string | null;
    event_finish_time?: string | null;
    last_payout_amount: number | null;
    last_payout_at: string | null;
    created_at: string;
  };

  const full = await admin
    .from("payment_campaigns")
    .select(
      "id, title, status, activity_name, kind, event_date, event_start_time, event_finish_time, last_payout_amount, last_payout_at, created_at"
    )
    .eq("payment_account_id", account.id)
    .order("created_at", { ascending: false });

  let campaignRows: CampaignDbRow[] = [];
  if (!full.error) {
    campaignRows = (full.data as CampaignDbRow[] | null) ?? [];
  } else {
    const fallback = await admin
      .from("payment_campaigns")
      .select(
        "id, title, status, activity_name, kind, last_payout_amount, last_payout_at, created_at"
      )
      .eq("payment_account_id", account.id)
      .order("created_at", { ascending: false });
    campaignRows = (fallback.data as CampaignDbRow[] | null) ?? [];
  }

  let visible = campaignRows.filter(
    (c) => paymentCampaignKind(c.kind) === "event"
  );
  if (primary.role !== "owner") {
    const { data: campMemberships } = await admin
      .from("payment_campaign_members")
      .select("payment_campaign_id")
      .eq("payment_account_id", account.id)
      .eq("user_id", user.id);
    const allowed = new Set(
      (campMemberships ?? []).map((m) => m.payment_campaign_id as string)
    );
    visible = visible.filter((c) => allowed.has(c.id));
  }

  const campaignIds = visible.map((c) => c.id);
  let paymentRows: {
    payment_campaign_id: string | null;
    amount: number;
    refunded_at?: string | null;
  }[] = [];
  if (campaignIds.length > 0) {
    const withRefund = await admin
      .from("program_payments")
      .select("payment_campaign_id, amount, refunded_at")
      .in("payment_campaign_id", campaignIds);
    if (!withRefund.error) {
      paymentRows = (withRefund.data as typeof paymentRows | null) ?? [];
    } else {
      const basic = await admin
        .from("program_payments")
        .select("payment_campaign_id, amount")
        .in("payment_campaign_id", campaignIds);
      paymentRows = (basic.data as typeof paymentRows | null) ?? [];
    }
  }
  const { data: allPayouts } =
    campaignIds.length > 0
      ? await admin
          .from("payment_campaign_payouts")
          .select("payment_campaign_id, amount, status")
          .in("payment_campaign_id", campaignIds)
          .in("status", ["pending", "paid"])
      : { data: [] };

  const collectedBy: Record<string, number[]> = {};
  for (const p of paymentRows) {
    if (!isActiveProgramPayment(p)) continue;
    const id = p.payment_campaign_id as string;
    if (!id) continue;
    (collectedBy[id] ??= []).push(Number(p.amount));
  }
  const paidOutBy: Record<string, number[]> = {};
  for (const p of allPayouts ?? []) {
    const id = p.payment_campaign_id as string;
    (paidOutBy[id] ??= []).push(Number(p.amount));
  }

  const participantCountByCampaign: Record<string, number> = {};
  if (campaignIds.length > 0) {
    const partRes = await admin
      .from("payment_campaign_participants")
      .select("payment_campaign_id")
      .in("payment_campaign_id", campaignIds);
    for (const p of partRes.error ? [] : partRes.data ?? []) {
      const id = p.payment_campaign_id as string;
      participantCountByCampaign[id] =
        (participantCountByCampaign[id] ?? 0) + 1;
    }
  }

  const events = visible.map((c) => {
    const bal = computePaymentCampaignBalance({
      collectedAmounts: collectedBy[c.id] ?? [],
      paidOutAmounts: paidOutBy[c.id] ?? [],
      lastPayoutAmount: c.last_payout_amount,
      lastPayoutAt: c.last_payout_at,
    });
    return {
      id: c.id,
      title: c.title,
      activityName: (c.activity_name as string | null | undefined) ?? null,
      status: getEventDisplayStatus({
        status: c.status,
        eventDate: c.event_date,
        eventStartTime: c.event_start_time,
        eventFinishTime: c.event_finish_time,
      }),
      dbStatus: (c.status === "closed" ? "closed" : "open") as "open" | "closed",
      scheduleLabel: formatEventSchedule({
        eventDate: c.event_date,
        eventStartTime: c.event_start_time,
        eventFinishTime: c.event_finish_time,
      }),
      campaignTotal: bal.campaignTotal,
      netBalance: bal.netBalance,
      lastPayoutAmount: bal.lastPayoutAmount,
      participantCount: participantCountByCampaign[c.id] ?? 0,
      coOrganizersLabel: "—",
      needsPayout: campaignNeedsPayout(c.status, bal.netBalance),
    };
  }).filter((c) => !campaignIsArchived(c.dbStatus, c.netBalance));

  return (
    <OrgEventsClient
      paymentAccountId={account.id}
      schoolName={account.organization_name}
      teamName={account.program_name}
      role={primary.role}
      events={events}
      connect={{
        payoutsEnabled: Boolean(account.stripe_connect_payouts_enabled),
      }}
    />
  );
}
