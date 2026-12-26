import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/brand";
import {
  computePaymentCampaignBalance,
  formatEventSchedule,
  getEventDisplayStatus,
  paymentCampaignKind,
  type PaymentCampaignStatus,
} from "@heart-and-hustle/shared";
import OrganizerDashboardClient from "./organizer-dashboard-client";
import { listLivePaymentMemberships } from "@/lib/payment-account-membership";
import { collectedAmountsByCampaign } from "@/lib/active-program-payments";
import { syncExpiredPaymentCampaigns } from "@/app/actions/payment-campaigns";
import {
  campaignIsArchived,
  campaignNeedsPayout,
  fundraiserIsArchived,
  fundraiserNeedsPayout,
} from "@/lib/campaign-archive";

export default async function OrganizerHubPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/organizer");

  const admin = createAdminClient();

  const [{ data: fundraisers }, membershipList] = await Promise.all([
    admin
      .from("fundraisers")
      .select("id, school_name, team_name, status, created_at, start_date, end_date")
      .eq("coach_id", user.id)
      .order("created_at", { ascending: false }),
    listLivePaymentMemberships(user.id),
  ]);

  const accountIds = membershipList.map((m) => m.paymentAccountId);
  const ownsPaymentAccount = membershipList.some((m) => m.role === "owner");

  await Promise.all(
    accountIds.map((id) =>
      syncExpiredPaymentCampaigns(id).catch(() => undefined)
    )
  );

  type AccountRow = {
    id: string;
    organization_name: string;
    program_name: string;
    status: string;
    organization_logo_url?: string | null;
  };

  let accounts: AccountRow[] = [];
  if (accountIds.length > 0) {
    const withLogo = await admin
      .from("payment_accounts")
      .select(
        "id, organization_name, program_name, status, organization_logo_url"
      )
      .in("id", accountIds);
    if (!withLogo.error) {
      accounts = (withLogo.data as AccountRow[] | null) ?? [];
    } else {
      const basic = await admin
        .from("payment_accounts")
        .select("id, organization_name, program_name, status")
        .in("id", accountIds);
      accounts = (basic.data as AccountRow[] | null) ?? [];
    }
  }

  const accountById: Record<string, AccountRow> = {};
  for (const a of accounts) {
    accountById[a.id] = a;
  }

  // Prefer newest owned live account (listLivePaymentMemberships is sorted).
  const primaryAccountId = membershipList[0]?.paymentAccountId ?? null;
  const primaryAccount = primaryAccountId
    ? accountById[primaryAccountId]
    : null;

  const schoolName =
    primaryAccount?.organization_name?.trim() ||
    (fundraisers?.[0]?.school_name as string | undefined)?.trim() ||
    "Your organization";
  const logoUrl =
    (primaryAccount?.organization_logo_url as string | null | undefined)?.trim() ||
    null;
  const canEditLogo = Boolean(
    primaryAccountId &&
      membershipList.some(
        (m) =>
          m.paymentAccountId === primaryAccountId && m.role === "owner"
      )
  );

  type CampaignDbRow = {
    id: string;
    payment_account_id: string;
    title: string;
    activity_name?: string | null;
    status: string;
    start_date: string | null;
    end_date: string | null;
    kind?: string | null;
    event_date?: string | null;
    event_start_time?: string | null;
    event_finish_time?: string | null;
    last_payout_amount: number | null;
    last_payout_at: string | null;
    created_at: string;
  };

  let campaignRows: CampaignDbRow[] = [];
  if (accountIds.length > 0) {
    const full = await admin
      .from("payment_campaigns")
      .select(
        "id, payment_account_id, title, activity_name, status, start_date, end_date, kind, event_date, event_start_time, event_finish_time, last_payout_amount, last_payout_at, created_at"
      )
      .in("payment_account_id", accountIds)
      .order("created_at", { ascending: false });
    if (!full.error) {
      campaignRows = (full.data as CampaignDbRow[] | null) ?? [];
    } else {
      const mid = await admin
        .from("payment_campaigns")
        .select(
          "id, payment_account_id, title, activity_name, status, start_date, end_date, kind, last_payout_amount, last_payout_at, created_at"
        )
        .in("payment_account_id", accountIds)
        .order("created_at", { ascending: false });
      if (!mid.error) {
        campaignRows = (mid.data as CampaignDbRow[] | null) ?? [];
      } else {
        const basic = await admin
          .from("payment_campaigns")
          .select(
            "id, payment_account_id, title, status, start_date, end_date, last_payout_amount, last_payout_at, created_at"
          )
          .in("payment_account_id", accountIds)
          .order("created_at", { ascending: false });
        if (!basic.error) {
          campaignRows = (basic.data as CampaignDbRow[] | null) ?? [];
        } else {
          const bare = await admin
            .from("payment_campaigns")
            .select(
              "id, payment_account_id, title, status, last_payout_amount, last_payout_at, created_at"
            )
            .in("payment_account_id", accountIds)
            .order("created_at", { ascending: false });
          campaignRows = ((bare.data as CampaignDbRow[] | null) ?? []).map(
            (c) => ({
              ...c,
              start_date: null,
              end_date: null,
            })
          );
        }
      }
    }
  }

  // Owners see every campaign on their accounts; co-organizers only invited ones.
  const ownedAccountIds = new Set(
    membershipList
      .filter((m) => m.role === "owner")
      .map((m) => m.paymentAccountId)
  );
  const coAccountIds = membershipList
    .filter((m) => m.role !== "owner")
    .map((m) => m.paymentAccountId);

  let allowedCampaignIds: Set<string> | null = null;
  if (coAccountIds.length > 0) {
    const { data: campMemberships } = await admin
      .from("payment_campaign_members")
      .select("payment_campaign_id")
      .eq("user_id", user.id)
      .in("payment_account_id", coAccountIds);
    allowedCampaignIds = new Set(
      (campMemberships ?? []).map((m) => m.payment_campaign_id as string)
    );
  }

  const visibleCampaigns = campaignRows.filter((c) => {
    if (ownedAccountIds.has(c.payment_account_id)) return true;
    if (allowedCampaignIds?.has(c.id)) return true;
    return false;
  });

  const campaignIds = visibleCampaigns.map((c) => c.id);
  let paymentRows:
    | {
        payment_campaign_id: string | null;
        amount: number;
        refunded_at?: string | null;
      }[]
    | null = [];
  if (campaignIds.length > 0) {
    const withRefund = await admin
      .from("program_payments")
      .select("payment_campaign_id, amount, refunded_at")
      .in("payment_campaign_id", campaignIds);
    if (!withRefund.error) {
      paymentRows = withRefund.data;
    } else {
      const basic = await admin
        .from("program_payments")
        .select("payment_campaign_id, amount")
        .in("payment_campaign_id", campaignIds);
      paymentRows = basic.data;
    }
  }
  const { data: payoutRows } =
    campaignIds.length > 0
      ? await admin
          .from("payment_campaign_payouts")
          .select("payment_campaign_id, amount, status")
          .in("payment_campaign_id", campaignIds)
          .in("status", ["pending", "paid"])
      : { data: [] };

  const collectedBy = collectedAmountsByCampaign(paymentRows ?? []);
  const paidOutBy: Record<string, number[]> = {};
  for (const p of payoutRows ?? []) {
    const id = p.payment_campaign_id as string;
    (paidOutBy[id] ??= []).push(Number(p.amount));
  }

  const participantCountByCampaign: Record<string, number> = {};
  const coOrgsByCampaign: Record<string, string[]> = {};
  const pendingByCampaign: Record<string, string[]> = {};
  if (campaignIds.length > 0) {
    const [partRes, membersRes, invitesRes] = await Promise.all([
      admin
        .from("payment_campaign_participants")
        .select("payment_campaign_id")
        .in("payment_campaign_id", campaignIds),
      admin
        .from("payment_campaign_members")
        .select("payment_campaign_id, email, first_name, last_name")
        .in("payment_campaign_id", campaignIds),
      admin
        .from("payment_campaign_invites")
        .select("payment_campaign_id, email")
        .in("payment_campaign_id", campaignIds)
        .is("accepted_at", null),
    ]);
    for (const p of partRes.error ? [] : partRes.data ?? []) {
      const id = p.payment_campaign_id as string;
      participantCountByCampaign[id] =
        (participantCountByCampaign[id] ?? 0) + 1;
    }
    type MemberRow = {
      payment_campaign_id: string;
      email: string | null;
      first_name?: string | null;
      last_name?: string | null;
    };
    let memberRows: MemberRow[] = membersRes.error
      ? []
      : ((membersRes.data as MemberRow[] | null) ?? []);
    if (membersRes.error) {
      const basic = await admin
        .from("payment_campaign_members")
        .select("payment_campaign_id, email")
        .in("payment_campaign_id", campaignIds);
      memberRows = basic.error
        ? []
        : ((basic.data as MemberRow[] | null) ?? []);
    }
    for (const m of memberRows) {
      const id = m.payment_campaign_id;
      const email = (m.email ?? "").trim();
      const first = String(m.first_name ?? "").trim();
      const last = String(m.last_name ?? "").trim();
      const name = [first, last].filter(Boolean).join(" ");
      const label = name
        ? email
          ? `${name} (${email})`
          : name
        : email || null;
      if (label) (coOrgsByCampaign[id] ??= []).push(label);
    }
    for (const inv of invitesRes.error ? [] : invitesRes.data ?? []) {
      const id = inv.payment_campaign_id as string;
      (pendingByCampaign[id] ??= []).push(`${inv.email as string} (pending)`);
    }
  }

  const mapped = visibleCampaigns.map((c) => {
    const bal = computePaymentCampaignBalance({
      collectedAmounts: collectedBy[c.id] ?? [],
      paidOutAmounts: paidOutBy[c.id] ?? [],
      lastPayoutAmount: c.last_payout_amount,
      lastPayoutAt: c.last_payout_at,
    });
    const coLabels = [
      ...(coOrgsByCampaign[c.id] ?? []),
      ...(pendingByCampaign[c.id] ?? []),
    ];
    const kind = paymentCampaignKind(c.kind);
    const displayStatus =
      kind === "event"
        ? getEventDisplayStatus({
            status: c.status,
            eventDate: c.event_date,
            eventStartTime: c.event_start_time,
            eventFinishTime: c.event_finish_time,
          })
        : (c.status as PaymentCampaignStatus);
    return {
      id: c.id,
      title: c.title,
      activityName: (c.activity_name as string | null | undefined) ?? null,
      status: displayStatus,
      startDate: c.start_date,
      endDate: c.end_date,
      scheduleLabel:
        kind === "event"
          ? formatEventSchedule({
              eventDate: c.event_date,
              eventStartTime: c.event_start_time,
              eventFinishTime: c.event_finish_time,
            })
          : null,
      campaignTotal: bal.campaignTotal,
      netBalance: bal.netBalance,
      lastPayoutAmount: bal.lastPayoutAmount,
      participantCount: participantCountByCampaign[c.id] ?? 0,
      coOrganizersLabel: coLabels.length > 0 ? coLabels.join(", ") : "—",
      kind,
      dbStatus: (c.status === "closed" ? "closed" : "open") as "open" | "closed",
      needsPayout: campaignNeedsPayout(c.status, bal.netBalance),
      archived: campaignIsArchived(c.status, bal.netBalance),
    };
  });

  const paymentCampaigns = mapped.filter(
    (c) => c.kind !== "event" && !c.archived
  );
  const events = mapped.filter((c) => c.kind === "event" && !c.archived);

  const fundraiserList = fundraisers ?? [];
  const fundraiserIds = fundraiserList.map((f) => f.id as string);
  const raisedByFundraiser: Record<string, number> = {};
  const paidOutByFundraiser: Record<string, number> = {};
  if (fundraiserIds.length > 0) {
    const [{ data: donationRows }, { data: fundraiserPayoutRows }] =
      await Promise.all([
        admin
          .from("donations")
          .select("fundraiser_id, amount")
          .in("fundraiser_id", fundraiserIds),
        admin
          .from("fundraiser_payouts")
          .select("fundraiser_id, amount, status")
          .in("fundraiser_id", fundraiserIds)
          .in("status", ["pending", "paid"]),
      ]);
    for (const d of donationRows ?? []) {
      const id = d.fundraiser_id as string;
      raisedByFundraiser[id] =
        (raisedByFundraiser[id] ?? 0) + Number(d.amount || 0);
    }
    for (const p of fundraiserPayoutRows ?? []) {
      const id = p.fundraiser_id as string;
      paidOutByFundraiser[id] =
        (paidOutByFundraiser[id] ?? 0) + Number(p.amount || 0);
    }
  }

  const fundraiserRows = fundraiserList
    .map((f) => {
      const raised = raisedByFundraiser[f.id as string] ?? 0;
      const paidOut = paidOutByFundraiser[f.id as string] ?? 0;
      const netBalance = Math.round((raised - paidOut) * 100) / 100;
      const status = f.status as string;
      const endDate = (f.end_date as string | null) ?? null;
      return {
        id: f.id as string,
        teamName: f.team_name as string,
        schoolName: f.school_name as string,
        status,
        startDate: (f.start_date as string | null) ?? null,
        endDate,
        raised,
        netBalance,
        needsPayout: fundraiserNeedsPayout(status, endDate, netBalance),
        archived: fundraiserIsArchived(status, endDate, netBalance),
      };
    })
    .filter((f) => !f.archived);

  return (
    <OrganizerDashboardClient
      schoolName={schoolName}
      brandName={BRAND.name}
      paymentAccountId={primaryAccountId}
      canEditLogo={canEditLogo}
      logoUrl={logoUrl}
      ownsPaymentAccount={ownsPaymentAccount}
      paymentCampaigns={paymentCampaigns}
      events={events}
      fundraiserRows={fundraiserRows}
    />
  );
}
