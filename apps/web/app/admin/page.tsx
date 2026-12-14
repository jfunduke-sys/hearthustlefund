import { unstable_noStore as noStore } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import AdminDashboard from "./admin-dashboard";
import type {
  Athlete,
  AthleteContact,
  Donation,
  Fundraiser,
  FundraiserCode,
  PaymentCampaignStatus,
  SchoolRequest,
} from "@heart-and-hustle/shared";
import { computePaymentCampaignBalance } from "@heart-and-hustle/shared";
import type {
  PaymentAccountMatchRow,
  PaymentRequestRow,
} from "./payment-requests-admin";
import type {
  AdminPaymentAccountRow,
  AdminPaymentCampaignRow,
} from "./payment-ops-admin";

/** Always read live data; avoid cached empty lists after new school requests. */
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminPage() {
  noStore();
  const admin = createAdminClient();

  const [
    requestsRes,
    { data: fundraisers },
    { data: codes },
    { data: donations },
    { data: athletes },
    { data: contacts },
    { data: paymentRequests },
    { data: paymentAccounts },
    { data: paymentCampaigns },
    { data: paymentMembers },
    { data: campaignPayments },
    { data: campaignPayouts },
    { data: fundraiserPayouts },
    pendingRes,
    activeRes,
    donorsRes,
  ] = await Promise.all([
    admin.from("school_requests").select("*").order("created_at", { ascending: false }),
    admin.from("fundraisers").select("*").order("created_at", { ascending: false }),
    admin.from("fundraiser_codes").select("*").order("created_at", { ascending: false }),
    admin.from("donations").select("*").order("created_at", { ascending: false }),
    admin.from("athletes").select("*"),
    admin.from("athlete_contacts").select("*"),
    admin
      .from("payment_requests")
      .select(
        "id, organization_name, school_district, school_state, school_city, program_name, admin_name, admin_email, status, created_at"
      )
      .order("created_at", { ascending: false }),
    admin
      .from("payment_accounts")
      .select(
        "id, organization_name, program_name, school_state, status, stripe_connect_account_id, stripe_connect_payouts_enabled, created_at, owner_id, payment_request_id"
      )
      .order("created_at", { ascending: false }),
    admin
      .from("payment_campaigns")
      .select(
        "id, payment_account_id, title, description, status, last_payout_amount, last_payout_at, created_at"
      )
      .order("created_at", { ascending: false }),
    admin
      .from("payment_account_members")
      .select("payment_account_id, email, role, user_id"),
    admin.from("program_payments").select("payment_campaign_id, amount"),
    admin
      .from("payment_campaign_payouts")
      .select("payment_campaign_id, amount, status"),
    admin
      .from("fundraiser_payouts")
      .select("fundraiser_id, fee_amount, method, status")
      .eq("status", "paid")
      .eq("method", "connect"),
    admin
      .from("school_requests")
      .select("*", { count: "exact", head: true })
      .or("status.eq.pending,status.eq.paperwork_sent"),
    admin
      .from("fundraisers")
      .select("*", { count: "exact", head: true })
      .eq("status", "active"),
    admin.from("donations").select("*", { count: "exact", head: true }),
  ]);

  const requests = requestsRes.data;
  const requestsFetchError = requestsRes.error?.message ?? null;

  const totalRaised =
    donations?.reduce((s, d) => s + Number((d as Donation).amount), 0) ?? 0;

  const memberCountByAccount: Record<string, number> = {};
  const ownerEmailByAccount: Record<string, string | null> = {};
  for (const m of paymentMembers ?? []) {
    memberCountByAccount[m.payment_account_id] =
      (memberCountByAccount[m.payment_account_id] ?? 0) + 1;
    if (m.role === "owner") {
      ownerEmailByAccount[m.payment_account_id] = m.email;
    }
  }

  const accountRows: AdminPaymentAccountRow[] = (paymentAccounts ?? []).map(
    (a) => ({
      id: a.id,
      organization_name: a.organization_name,
      program_name: a.program_name,
      status: a.status,
      stripe_connect_account_id: a.stripe_connect_account_id,
      stripe_connect_payouts_enabled: Boolean(a.stripe_connect_payouts_enabled),
      created_at: a.created_at,
      owner_email: ownerEmailByAccount[a.id] ?? null,
      member_count: memberCountByAccount[a.id] ?? 0,
    })
  );

  const accountById = new Map(
    (paymentAccounts ?? []).map((a) => [a.id as string, a])
  );
  const collectedBy: Record<string, number[]> = {};
  for (const p of campaignPayments ?? []) {
    const id = p.payment_campaign_id as string | null;
    if (!id) continue;
    (collectedBy[id] ??= []).push(Number(p.amount));
  }
  const paidOutBy: Record<string, number[]> = {};
  for (const p of campaignPayouts ?? []) {
    if (p.status !== "paid" && p.status !== "pending") continue;
    const id = p.payment_campaign_id as string;
    (paidOutBy[id] ??= []).push(Number(p.amount));
  }

  const campaignRows: AdminPaymentCampaignRow[] = (paymentCampaigns ?? []).map(
    (c) => {
      const acct = accountById.get(c.payment_account_id);
      const bal = computePaymentCampaignBalance({
        collectedAmounts: collectedBy[c.id] ?? [],
        paidOutAmounts: paidOutBy[c.id] ?? [],
        lastPayoutAmount: c.last_payout_amount,
        lastPayoutAt: c.last_payout_at,
      });
      return {
        id: c.id,
        payment_account_id: c.payment_account_id,
        title: c.title,
        description: c.description,
        status: c.status as PaymentCampaignStatus,
        last_payout_amount: c.last_payout_amount,
        last_payout_at: c.last_payout_at,
        created_at: c.created_at,
        organization_name: acct?.organization_name ?? "—",
        program_name: acct?.program_name ?? "—",
        account_status: acct?.status ?? "—",
        campaignTotal: bal.campaignTotal,
        netBalance: bal.netBalance,
      };
    }
  );

  const fundraiserTransferFeesById: Record<string, number> = {};
  for (const p of fundraiserPayouts ?? []) {
    const id = p.fundraiser_id as string;
    fundraiserTransferFeesById[id] =
      (fundraiserTransferFeesById[id] ?? 0) + Number(p.fee_amount || 0);
  }

  const districtByRequestId: Record<string, string> = {};
  for (const r of paymentRequests ?? []) {
    districtByRequestId[r.id as string] = (r.school_district as string) || "";
  }

  const paymentAccountMatchRows: PaymentAccountMatchRow[] = (
    paymentAccounts ?? []
  ).map((a) => ({
    id: a.id as string,
    organization_name: a.organization_name as string,
    program_name: a.program_name as string,
    school_state: (a.school_state as string | null) ?? null,
    school_district:
      (a.payment_request_id
        ? districtByRequestId[a.payment_request_id as string]
        : "") || "",
    status: a.status as string,
    owner_email: ownerEmailByAccount[a.id as string] ?? null,
  }));

  return (
    <AdminDashboard
      requests={(requests ?? []) as SchoolRequest[]}
      requestsFetchError={requestsFetchError}
      fundraisers={(fundraisers ?? []) as Fundraiser[]}
      codes={(codes ?? []) as FundraiserCode[]}
      donations={(donations ?? []) as Donation[]}
      athletes={(athletes ?? []) as Athlete[]}
      contacts={(contacts ?? []) as AthleteContact[]}
      paymentRequests={(paymentRequests ?? []) as PaymentRequestRow[]}
      paymentAccounts={accountRows}
      paymentAccountMatches={paymentAccountMatchRows}
      paymentCampaigns={campaignRows}
      fundraiserTransferFeesById={fundraiserTransferFeesById}
      summary={{
        openRequests: pendingRes.count ?? 0,
        activeFundraisers: activeRes.count ?? 0,
        totalRaised,
        totalDonors: donorsRes.count ?? 0,
        totalCodes: codes?.length ?? 0,
      }}
    />
  );
}
