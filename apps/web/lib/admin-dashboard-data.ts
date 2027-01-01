import { createAdminClient } from "@/lib/supabase/admin";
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
import { collectedAmountsByCampaign } from "@/lib/active-program-payments";
import {
  paymentRequestSourceFromRow,
  type PaymentRequestSource,
} from "@/lib/payment-request-source";
import type {
  PaymentAccountMatchRow,
  PaymentRequestRow,
} from "@/app/admin/payment-requests-admin";
import type {
  AdminPaymentAccountRow,
  AdminPaymentCampaignRow,
} from "@/app/admin/payment-ops-admin";

export type AdminDashboardData = {
  requests: SchoolRequest[];
  requestsFetchError: string | null;
  fundraisers: Fundraiser[];
  codes: FundraiserCode[];
  donations: Donation[];
  athletes: Athlete[];
  contacts: AthleteContact[];
  paymentRequests: PaymentRequestRow[];
  paymentAccounts: AdminPaymentAccountRow[];
  paymentAccountMatches: PaymentAccountMatchRow[];
  paymentCampaigns: AdminPaymentCampaignRow[];
  fundraiserTransferFeesById: Record<string, number>;
  summary: {
    openFundraiserRequests: number;
    openOrganizationRequests: number;
    openPaymentRequests: number;
    activeFundraisers: number;
    closedFundraisers: number;
    activePaymentCampaigns: number;
    closedPaymentCampaigns: number;
    activeOrganizations: number;
    closedOrganizations: number;
    totalRaised: number;
    totalDonors: number;
    totalCodes: number;
  };
};

type PaymentRequestQueryRow = {
  id: string;
  organization_name: string;
  school_district: string;
  school_street?: string | null;
  school_state: string | null;
  school_city: string | null;
  school_zip?: string | null;
  school_address?: string | null;
  program_name: string | null;
  admin_name: string;
  admin_first_name?: string | null;
  admin_last_name?: string | null;
  admin_email: string;
  admin_phone?: string | null;
  status: string;
  created_at: string;
  notes?: string | null;
  request_source?: string | null;
  signer_name?: string | null;
  signer_title?: string | null;
  sales_tax_org_acknowledged?: boolean | null;
  payment_agreement_id?: string | null;
};

type PaymentAgreementQueryRow = {
  id: string;
  agreement_version: string | null;
  signer_name: string | null;
  signer_title: string | null;
  signer_email: string | null;
  signed_at: string | null;
};

async function loadPaymentRequests(
  admin: ReturnType<typeof createAdminClient>
): Promise<PaymentRequestQueryRow[]> {
  const full = await admin
    .from("payment_requests")
    .select("*")
    .order("created_at", { ascending: false });
  if (!full.error) {
    return (full.data ?? []) as PaymentRequestQueryRow[];
  }
  const fallback = await admin
    .from("payment_requests")
    .select(
      "id, organization_name, school_district, school_state, school_city, program_name, admin_name, admin_email, status, created_at, notes"
    )
    .order("created_at", { ascending: false });
  return (fallback.data ?? []) as PaymentRequestQueryRow[];
}

async function loadCampaignPayments(
  admin: ReturnType<typeof createAdminClient>
) {
  const withRefund = await admin
    .from("program_payments")
    .select("payment_campaign_id, amount, refunded_at");
  if (!withRefund.error) {
    return withRefund.data ?? [];
  }
  const fallback = await admin
    .from("program_payments")
    .select("payment_campaign_id, amount");
  return fallback.data ?? [];
}

export async function loadAdminDashboardData(): Promise<AdminDashboardData> {
  const admin = createAdminClient();

  const [
    requestsRes,
    { data: fundraisers },
    { data: codes },
    { data: donations },
    { data: athletes },
    { data: contacts },
    paymentRequestRows,
    { data: paymentAgreements },
    { data: paymentAccounts },
    { data: paymentCampaigns },
    { data: paymentMembers },
    campaignPayments,
    { data: campaignPayouts },
    { data: fundraiserPayouts },
  ] = await Promise.all([
    admin.from("school_requests").select("*").order("created_at", { ascending: false }),
    admin.from("fundraisers").select("*").order("created_at", { ascending: false }),
    admin.from("fundraiser_codes").select("*").order("created_at", { ascending: false }),
    admin.from("donations").select("*").order("created_at", { ascending: false }),
    admin.from("athletes").select("*"),
    admin.from("athlete_contacts").select("*"),
    loadPaymentRequests(admin),
    admin
      .from("payment_agreements")
      .select(
        "id, agreement_version, signer_name, signer_title, signer_email, signed_at"
      ),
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
    loadCampaignPayments(admin),
    admin
      .from("payment_campaign_payouts")
      .select("payment_campaign_id, amount, status"),
    admin
      .from("fundraiser_payouts")
      .select("fundraiser_id, fee_amount, method, status")
      .eq("status", "paid")
      .eq("method", "connect"),
  ]);

  const requests = (requestsRes.data ?? []) as SchoolRequest[];
  const agreementById = new Map(
    ((paymentAgreements ?? []) as PaymentAgreementQueryRow[]).map((row) => [
      row.id,
      row,
    ])
  );
  const paymentRequests: PaymentRequestRow[] = paymentRequestRows.map((row) => {
    const agreement = row.payment_agreement_id
      ? agreementById.get(row.payment_agreement_id)
      : undefined;
    return {
      id: row.id,
      organization_name: row.organization_name,
      school_district: row.school_district,
      school_street: row.school_street ?? null,
      school_state: row.school_state,
      school_city: row.school_city,
      school_zip: row.school_zip ?? null,
      school_address: row.school_address ?? null,
      program_name: row.program_name,
      admin_name: row.admin_name,
      admin_first_name: row.admin_first_name ?? null,
      admin_last_name: row.admin_last_name ?? null,
      admin_email: row.admin_email,
      admin_phone: row.admin_phone ?? null,
      status: row.status,
      created_at: row.created_at,
      notes: row.notes ?? null,
      request_source: paymentRequestSourceFromRow(row),
      signer_name: row.signer_name ?? agreement?.signer_name ?? null,
      signer_title: row.signer_title ?? agreement?.signer_title ?? null,
      sales_tax_org_acknowledged: row.sales_tax_org_acknowledged ?? null,
      payment_agreement_id: row.payment_agreement_id ?? null,
      agreement_version: agreement?.agreement_version ?? null,
      agreement_signed_at: agreement?.signed_at ?? null,
      agreement_signer_email: agreement?.signer_email ?? null,
    };
  });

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
  const collectedBy = collectedAmountsByCampaign(campaignPayments);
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
  for (const r of paymentRequests) {
    districtByRequestId[r.id] = r.school_district || "";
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

  const openPayment = paymentRequests.filter((r) => r.status === "pending");
  const sourceCount = (source: PaymentRequestSource) =>
    openPayment.filter((r) => r.request_source === source).length;

  return {
    requests,
    requestsFetchError: requestsRes.error?.message ?? null,
    fundraisers: (fundraisers ?? []) as Fundraiser[],
    codes: (codes ?? []) as FundraiserCode[],
    donations: (donations ?? []) as Donation[],
    athletes: (athletes ?? []) as Athlete[],
    contacts: (contacts ?? []) as AthleteContact[],
    paymentRequests,
    paymentAccounts: accountRows,
    paymentAccountMatches: paymentAccountMatchRows,
    paymentCampaigns: campaignRows,
    fundraiserTransferFeesById,
    summary: {
      openFundraiserRequests: requests.filter(
        (r) => r.status === "pending" || r.status === "paperwork_sent"
      ).length,
      openOrganizationRequests: sourceCount("organization_registration"),
      openPaymentRequests: sourceCount("payment_collection"),
      activeFundraisers: (fundraisers ?? []).filter((f) => f.status === "active")
        .length,
      closedFundraisers: (fundraisers ?? []).filter(
        (f) => f.status === "completed" || f.status === "cancelled"
      ).length,
      activePaymentCampaigns: campaignRows.filter((c) => c.status === "open")
        .length,
      closedPaymentCampaigns: campaignRows.filter((c) => c.status === "closed")
        .length,
      activeOrganizations: accountRows.filter(
        (a) => a.status === "active" || a.status === "suspended"
      ).length,
      closedOrganizations: accountRows.filter((a) => a.status === "cancelled")
        .length,
      totalRaised,
      totalDonors: donations?.length ?? 0,
      totalCodes: codes?.length ?? 0,
    },
  };
}
