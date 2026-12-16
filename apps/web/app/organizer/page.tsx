import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/brand";
import {
  computePaymentCampaignBalance,
  formatShortUsDate,
  type PaymentCampaignStatus,
} from "@heart-and-hustle/shared";

export default async function OrganizerHubPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/organizer");

  const admin = createAdminClient();

  const [{ data: fundraisers }, { data: memberships }] = await Promise.all([
    admin
      .from("fundraisers")
      .select("id, school_name, team_name, status, created_at, start_date, end_date")
      .eq("coach_id", user.id)
      .order("created_at", { ascending: false }),
    admin
      .from("payment_account_members")
      .select("role, payment_account_id, email")
      .eq("user_id", user.id),
  ]);

  const membershipList = memberships ?? [];
  const accountIds = membershipList.map((m) => m.payment_account_id as string);
  const ownsPaymentAccount = membershipList.some((m) => m.role === "owner");
  const newPaymentHref = ownsPaymentAccount
    ? "/org/payments"
    : "/request-payments";

  const { data: accounts } =
    accountIds.length > 0
      ? await admin
          .from("payment_accounts")
          .select("id, organization_name, program_name, status")
          .in("id", accountIds)
      : { data: [] };

  const accountById: Record<
    string,
    { organization_name: string; program_name: string; status: string }
  > = {};
  for (const a of accounts ?? []) {
    accountById[a.id as string] = {
      organization_name: a.organization_name as string,
      program_name: a.program_name as string,
      status: a.status as string,
    };
  }

  type CampaignDbRow = {
    id: string;
    payment_account_id: string;
    title: string;
    activity_name?: string | null;
    status: string;
    start_date: string | null;
    end_date: string | null;
    last_payout_amount: number | null;
    last_payout_at: string | null;
    created_at: string;
  };

  let campaignRows: CampaignDbRow[] = [];
  if (accountIds.length > 0) {
    const full = await admin
      .from("payment_campaigns")
      .select(
        "id, payment_account_id, title, activity_name, status, start_date, end_date, last_payout_amount, last_payout_at, created_at"
      )
      .in("payment_account_id", accountIds)
      .order("created_at", { ascending: false });
    if (!full.error) {
      campaignRows = (full.data as CampaignDbRow[] | null) ?? [];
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

  // Owners see every campaign on their accounts; co-organizers only invited ones.
  const ownedAccountIds = new Set(
    membershipList
      .filter((m) => m.role === "owner")
      .map((m) => m.payment_account_id as string)
  );
  const coAccountIds = membershipList
    .filter((m) => m.role !== "owner")
    .map((m) => m.payment_account_id as string);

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
  const { data: paymentRows } =
    campaignIds.length > 0
      ? await admin
          .from("program_payments")
          .select("payment_campaign_id, amount")
          .in("payment_campaign_id", campaignIds)
      : { data: [] };
  const { data: payoutRows } =
    campaignIds.length > 0
      ? await admin
          .from("payment_campaign_payouts")
          .select("payment_campaign_id, amount, status")
          .in("payment_campaign_id", campaignIds)
          .in("status", ["pending", "paid"])
      : { data: [] };

  const collectedBy: Record<string, number[]> = {};
  for (const p of paymentRows ?? []) {
    const id = p.payment_campaign_id as string;
    if (!id) continue;
    (collectedBy[id] ??= []).push(Number(p.amount));
  }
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
        .select("payment_campaign_id, email")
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
    for (const m of membersRes.error ? [] : membersRes.data ?? []) {
      const id = m.payment_campaign_id as string;
      const email = (m.email as string | null) ?? null;
      if (email) (coOrgsByCampaign[id] ??= []).push(email);
    }
    for (const inv of invitesRes.error ? [] : invitesRes.data ?? []) {
      const id = inv.payment_campaign_id as string;
      (pendingByCampaign[id] ??= []).push(`${inv.email as string} (pending)`);
    }
  }

  const paymentCampaigns = visibleCampaigns.map((c) => {
    const bal = computePaymentCampaignBalance({
      collectedAmounts: collectedBy[c.id] ?? [],
      paidOutAmounts: paidOutBy[c.id] ?? [],
      lastPayoutAmount: c.last_payout_amount,
      lastPayoutAt: c.last_payout_at,
    });
    const acct = accountById[c.payment_account_id];
    const coLabels = [
      ...(coOrgsByCampaign[c.id] ?? []),
      ...(pendingByCampaign[c.id] ?? []),
    ];
    return {
      id: c.id,
      title: c.title,
      activityName: (c.activity_name as string | null | undefined) ?? null,
      status: c.status as PaymentCampaignStatus,
      startDate: c.start_date,
      endDate: c.end_date,
      campaignTotal: bal.campaignTotal,
      netBalance: bal.netBalance,
      lastPayoutAmount: bal.lastPayoutAmount,
      participantCount: participantCountByCampaign[c.id] ?? 0,
      coOrganizersLabel: coLabels.length > 0 ? coLabels.join(", ") : "—",
      programName: acct?.program_name ?? "Program",
      organizationName: acct?.organization_name ?? "Organization",
    };
  });

  const fundraiserList = fundraisers ?? [];
  const fundraiserIds = fundraiserList.map((f) => f.id as string);
  const raisedByFundraiser: Record<string, number> = {};
  if (fundraiserIds.length > 0) {
    const { data: donationRows } = await admin
      .from("donations")
      .select("fundraiser_id, amount")
      .in("fundraiser_id", fundraiserIds);
    for (const d of donationRows ?? []) {
      const id = d.fundraiser_id as string;
      raisedByFundraiser[id] =
        (raisedByFundraiser[id] ?? 0) + Number(d.amount || 0);
    }
  }

  const fundraiserRows = fundraiserList.map((f) => ({
    id: f.id as string,
    teamName: f.team_name as string,
    schoolName: f.school_name as string,
    status: f.status as string,
    startDate: (f.start_date as string | null) ?? null,
    endDate: (f.end_date as string | null) ?? null,
    raised: raisedByFundraiser[f.id as string] ?? 0,
  }));

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-hh-dark text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
              Organizer home
            </p>
            <h1 className="text-2xl font-extrabold">{BRAND.name}</h1>
            <p className="mt-1 text-sm text-white/75">
              Payment collection and fundraising in one place — still separate
              products.
            </p>
          </div>
          <Link
            href="/start"
            className="rounded-md border border-white/20 px-3 py-2 text-sm hover:bg-white/10"
          >
            Other setup options
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
        <section className="rounded-xl border bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-hh-dark">
                Payment collection
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Invoices, dues, and payment requests — not donations. Open a
                campaign for student names, payers, and join links.
              </p>
            </div>
            <Link
              href={newPaymentHref}
              className="inline-flex items-center rounded-md bg-hh-primary px-4 py-2 text-sm font-medium text-white hover:bg-hh-primary/90"
            >
              New Payment Collection
            </Link>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Already have a PP- code?{" "}
            <Link href="/org/activate" className="text-hh-primary underline">
              Activate payment-collection code
            </Link>
            {ownsPaymentAccount ? (
              <>
                {" · "}
                <Link href="/org/payments" className="text-hh-primary underline">
                  Manage payment account
                </Link>
              </>
            ) : null}
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">Campaign</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Students</th>
                  <th className="px-2 py-2">Co-organizers</th>
                  <th className="px-2 py-2">Dates</th>
                  <th className="px-2 py-2">Campaign total</th>
                  <th className="px-2 py-2">Current net</th>
                  <th className="px-2 py-2">Last payout</th>
                  <th className="px-2 py-2">Records</th>
                </tr>
              </thead>
              <tbody>
                {paymentCampaigns.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-2 py-6 text-slate-500">
                      {accountIds.length === 0
                        ? "No payment account yet. Start with New Payment Collection or activate your code."
                        : "No payment campaigns yet. Open New Payment Collection to create one."}
                    </td>
                  </tr>
                ) : (
                  paymentCampaigns.map((c) => (
                    <tr key={c.id} className="border-t">
                      <td className="px-2 py-3">
                        <Link
                          href={`/org/payments/c/${encodeURIComponent(c.id)}`}
                          className="font-medium text-hh-primary underline"
                        >
                          {c.title}
                        </Link>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {c.activityName
                            ? `${c.activityName} · `
                            : ""}
                          {c.programName} · {c.organizationName}
                        </p>
                      </td>
                      <td className="px-2 py-3 capitalize">{c.status}</td>
                      <td className="px-2 py-3 tabular-nums">
                        {c.participantCount}
                      </td>
                      <td className="px-2 py-3 text-xs text-slate-600">
                        {c.coOrganizersLabel}
                      </td>
                      <td className="px-2 py-3 text-xs text-slate-600">
                        {c.startDate || c.endDate
                          ? `${formatShortUsDate(c.startDate)} → ${formatShortUsDate(c.endDate)}`
                          : "—"}
                      </td>
                      <td className="px-2 py-3 tabular-nums">
                        ${c.campaignTotal.toFixed(2)}
                      </td>
                      <td className="px-2 py-3 tabular-nums">
                        {c.status === "closed" && c.netBalance <= 0
                          ? "—"
                          : `$${c.netBalance.toFixed(2)}`}
                      </td>
                      <td className="px-2 py-3 tabular-nums text-xs text-slate-600">
                        {c.lastPayoutAmount != null
                          ? `$${c.lastPayoutAmount.toFixed(2)}`
                          : "—"}
                      </td>
                      <td className="px-2 py-3">
                        <a
                          className="text-hh-primary underline"
                          href={`/api/org/payment-campaign-export?campaignId=${encodeURIComponent(c.id)}`}
                        >
                          CSV
                        </a>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-hh-dark">Fundraisers</h2>
              <p className="mt-1 text-sm text-slate-600">
                Charitable donation campaigns. Separate from payment collection.
              </p>
            </div>
            <Link
              href="/coach/new-fundraiser"
              className="inline-flex items-center rounded-md bg-hh-primary px-4 py-2 text-sm font-medium text-white hover:bg-hh-primary/90"
            >
              New Fundraiser
            </Link>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Need approval first?{" "}
            <Link href="/request-fundraiser" className="text-hh-primary underline">
              Request a fundraiser
            </Link>
            {" · "}
            <Link href="/coach/dashboard" className="text-hh-primary underline">
              Open fundraiser dashboard
            </Link>
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">Campaign</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Dates</th>
                  <th className="px-2 py-2">Raised</th>
                </tr>
              </thead>
              <tbody>
                {fundraiserRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-2 py-6 text-slate-500">
                      No fundraisers yet. Use New Fundraiser with your approved
                      HH code, or request one.
                    </td>
                  </tr>
                ) : (
                  fundraiserRows.map((f) => (
                    <tr key={f.id} className="border-t">
                      <td className="px-2 py-3">
                        <Link
                          href="/coach/dashboard"
                          className="font-medium text-hh-primary underline"
                        >
                          {f.teamName}
                        </Link>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {f.schoolName}
                        </p>
                      </td>
                      <td className="px-2 py-3 capitalize">{f.status}</td>
                      <td className="px-2 py-3 text-xs text-slate-600">
                        {f.startDate || f.endDate
                          ? `${formatShortUsDate(f.startDate)} → ${formatShortUsDate(f.endDate)}`
                          : "—"}
                      </td>
                      <td className="px-2 py-3 tabular-nums">
                        ${f.raised.toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
