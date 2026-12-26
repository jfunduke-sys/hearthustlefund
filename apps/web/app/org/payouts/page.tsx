import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPrimaryLivePaymentMembership } from "@/lib/payment-account-membership";
import { refreshPaymentAccountConnectStatus } from "@/app/actions/payment-campaigns";
import OrgPayoutsClient from "./org-payouts-client";

export default async function OrgPayoutsPage({
  searchParams,
}: {
  searchParams?: { connect?: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/org/payouts");

  const primary = await getPrimaryLivePaymentMembership(user.id);
  if (!primary) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">Payouts</h1>
        <p className="mt-2 text-slate-600">
          You don&apos;t have a payment account yet.
        </p>
        <p className="mt-4">
          <Link href="/organizer" className="text-hh-primary underline">
            Back to Organizer Dashboard
          </Link>
        </p>
      </div>
    );
  }

  if (searchParams?.connect === "return" || searchParams?.connect === "refresh") {
    await refreshPaymentAccountConnectStatus(primary.paymentAccountId).catch(
      () => undefined
    );
  }

  const admin = createAdminClient();
  const { data: account } = await admin
    .from("payment_accounts")
    .select("*")
    .eq("id", primary.paymentAccountId)
    .single();
  if (!account) redirect("/organizer");

  return (
    <OrgPayoutsClient
      paymentAccountId={account.id}
      schoolName={account.organization_name}
      teamName={account.program_name}
      isAdmin={primary.role === "owner"}
      connect={{
        accountId: account.stripe_connect_account_id ?? null,
        payoutsEnabled: Boolean(account.stripe_connect_payouts_enabled),
        detailsSubmitted: Boolean(account.stripe_connect_details_submitted),
      }}
    />
  );
}
