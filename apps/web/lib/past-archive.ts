import { createAdminClient } from "@/lib/supabase/admin";
import {
  computePaymentCampaignBalance,
  formatEventSchedule,
  formatShortUsDateRange,
  paymentCampaignKind,
} from "@heart-and-hustle/shared";
import { listLivePaymentMemberships } from "@/lib/payment-account-membership";
import { collectedAmountsByCampaign } from "@/lib/active-program-payments";
import {
  campaignIsArchived,
  fundraiserIsArchived,
} from "@/lib/campaign-archive";
import { syncExpiredPaymentCampaigns } from "@/app/actions/payment-campaigns";

export type PastArchiveRow = {
  id: string;
  name: string;
  teamActivity: string;
  dateLabel: string;
  dateKeys: string[];
  startDate: string | null;
  endDate: string | null;
  coOrganizers: string[];
  csvHref: string;
};

function dateOnly(value: string | null | undefined): string | null {
  const match = String(value ?? "").match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function uniqueDates(values: Array<string | null | undefined>): string[] {
  return Array.from(
    new Set(values.map(dateOnly).filter((v): v is string => Boolean(v)))
  );
}

function memberLabel(row: {
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
}): string | null {
  const email = String(row.email ?? "").trim();
  const name = [row.first_name, row.last_name]
    .map((part) => String(part ?? "").trim())
    .filter(Boolean)
    .join(" ");
  if (name && email) return `${name} (${email})`;
  return name || email || null;
}

export async function loadPastPaymentArchive(
  userId: string,
  kind: "payment" | "event"
): Promise<PastArchiveRow[]> {
  const membershipList = await listLivePaymentMemberships(userId);
  const accountIds = membershipList.map((m) => m.paymentAccountId);
  await Promise.all(
    accountIds.map((id) =>
      syncExpiredPaymentCampaigns(id).catch(() => undefined)
    )
  );

  const admin = createAdminClient();
  type CampaignDbRow = {
    id: string;
    payment_account_id: string;
    title: string;
    status: string;
    kind?: string | null;
    activity_name?: string | null;
    event_date?: string | null;
    event_start_time?: string | null;
    event_finish_time?: string | null;
    start_date?: string | null;
    end_date?: string | null;
    last_payout_amount: number | null;
    last_payout_at: string | null;
    closed_at: string | null;
  };

  let campaignRows: CampaignDbRow[] = [];
  if (accountIds.length > 0) {
    const full = await admin
      .from("payment_campaigns")
      .select(
        "id, payment_account_id, title, status, kind, activity_name, event_date, event_start_time, event_finish_time, start_date, end_date, last_payout_amount, last_payout_at, closed_at"
      )
      .in("payment_account_id", accountIds)
      .eq("status", "closed")
      .order("closed_at", { ascending: false });
    if (!full.error) {
      campaignRows = (full.data as CampaignDbRow[] | null) ?? [];
    } else {
      const basic = await admin
        .from("payment_campaigns")
        .select(
          "id, payment_account_id, title, status, kind, last_payout_amount, last_payout_at, closed_at"
        )
        .in("payment_account_id", accountIds)
        .eq("status", "closed")
        .order("closed_at", { ascending: false });
      campaignRows = (basic.data as CampaignDbRow[] | null) ?? [];
    }
  }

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
      .eq("user_id", userId)
      .in("payment_account_id", coAccountIds);
    allowedCampaignIds = new Set(
      (campMemberships ?? []).map((m) => m.payment_campaign_id as string)
    );
  }

  const visible = campaignRows.filter((c) => {
    if (paymentCampaignKind(c.kind) !== kind) return false;
    if (ownedAccountIds.has(c.payment_account_id)) return true;
    if (allowedCampaignIds?.has(c.id)) return true;
    return false;
  });

  const campaignIds = visible.map((c) => c.id);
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

  const coByCampaign: Record<string, string[]> = {};
  if (campaignIds.length > 0) {
    const membersRes = await admin
      .from("payment_campaign_members")
      .select("payment_campaign_id, email, first_name, last_name")
      .in("payment_campaign_id", campaignIds);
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
      const label = memberLabel(m);
      if (label) (coByCampaign[m.payment_campaign_id] ??= []).push(label);
    }
    const { data: invites } = await admin
      .from("payment_campaign_invites")
      .select("payment_campaign_id, email")
      .in("payment_campaign_id", campaignIds)
      .is("accepted_at", null);
    for (const invite of invites ?? []) {
      const email = String(invite.email ?? "").trim();
      if (!email) continue;
      const id = invite.payment_campaign_id as string;
      const existing = coByCampaign[id] ?? [];
      if (!existing.some((label) => label.toLowerCase().includes(email.toLowerCase()))) {
        (coByCampaign[id] ??= []).push(email);
      }
    }
  }

  return visible
    .map((c) => {
      const bal = computePaymentCampaignBalance({
        collectedAmounts: collectedBy[c.id] ?? [],
        paidOutAmounts: paidOutBy[c.id] ?? [],
        lastPayoutAmount: c.last_payout_amount,
        lastPayoutAt: c.last_payout_at,
      });
      const eventDate = dateOnly(c.event_date);
      const startDate = dateOnly(c.start_date);
      const endDate = dateOnly(c.end_date);
      const dateLabel =
        kind === "event"
          ? formatEventSchedule({
              eventDate: c.event_date,
              eventStartTime: c.event_start_time,
              eventFinishTime: c.event_finish_time,
            })
          : formatShortUsDateRange(startDate, endDate);
      return {
        id: c.id,
        name: c.title,
        teamActivity: String(c.activity_name ?? "").trim() || "—",
        dateLabel,
        dateKeys:
          kind === "event"
            ? uniqueDates([eventDate])
            : uniqueDates([startDate, endDate]),
        startDate: kind === "event" ? eventDate : startDate,
        endDate: kind === "event" ? eventDate : endDate,
        coOrganizers: coByCampaign[c.id] ?? [],
        csvHref: `/api/org/payment-campaign-export?campaignId=${encodeURIComponent(c.id)}`,
        archived: campaignIsArchived(c.status, bal.netBalance),
      };
    })
    .filter((c) => c.archived)
    .map((c) => ({
      id: c.id,
      name: c.name,
      teamActivity: c.teamActivity,
      dateLabel: c.dateLabel,
      dateKeys: c.dateKeys,
      startDate: c.startDate,
      endDate: c.endDate,
      coOrganizers: c.coOrganizers,
      csvHref: c.csvHref,
    }));
}

export async function loadPastFundraiserArchive(
  userId: string
): Promise<PastArchiveRow[]> {
  const admin = createAdminClient();
  const { data: fundraisers } = await admin
    .from("fundraisers")
    .select("id, school_name, team_name, status, start_date, end_date")
    .eq("coach_id", userId)
    .order("created_at", { ascending: false });

  const list = fundraisers ?? [];
  const ids = list.map((f) => f.id as string);
  const raisedBy: Record<string, number> = {};
  const paidOutBy: Record<string, number> = {};
  if (ids.length > 0) {
    const [{ data: donations }, { data: payouts }] = await Promise.all([
      admin.from("donations").select("fundraiser_id, amount").in("fundraiser_id", ids),
      admin
        .from("fundraiser_payouts")
        .select("fundraiser_id, amount, status")
        .in("fundraiser_id", ids)
        .in("status", ["pending", "paid"]),
    ]);
    for (const d of donations ?? []) {
      const id = d.fundraiser_id as string;
      raisedBy[id] = (raisedBy[id] ?? 0) + Number(d.amount || 0);
    }
    for (const p of payouts ?? []) {
      const id = p.fundraiser_id as string;
      paidOutBy[id] = (paidOutBy[id] ?? 0) + Number(p.amount || 0);
    }
  }

  return list
    .map((f) => {
      const raised = Math.round((raisedBy[f.id as string] ?? 0) * 100) / 100;
      const paidOut = Math.round((paidOutBy[f.id as string] ?? 0) * 100) / 100;
      const netBalance = Math.round((raised - paidOut) * 100) / 100;
      const startDate = dateOnly(f.start_date as string | null);
      const endDate = dateOnly(f.end_date as string | null);
      return {
        id: f.id as string,
        name: String(f.team_name ?? "").trim() || "Fundraiser",
        teamActivity:
          [f.team_name, f.school_name]
            .map((v) => String(v ?? "").trim())
            .filter(Boolean)
            .join(" · ") || "—",
        dateLabel: formatShortUsDateRange(startDate, endDate),
        dateKeys: uniqueDates([startDate, endDate]),
        startDate,
        endDate,
        coOrganizers: [] as string[],
        csvHref: `/api/coach/export?fundraiserId=${encodeURIComponent(f.id as string)}`,
        archived: fundraiserIsArchived(
          String(f.status ?? ""),
          endDate,
          netBalance
        ),
      };
    })
    .filter((f) => f.archived)
    .map((f) => ({
      id: f.id,
      name: f.name,
      teamActivity: f.teamActivity,
      dateLabel: f.dateLabel,
      dateKeys: f.dateKeys,
      startDate: f.startDate,
      endDate: f.endDate,
      coOrganizers: f.coOrganizers,
      csvHref: f.csvHref,
    }));
}
