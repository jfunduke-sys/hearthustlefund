import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getPrimaryLivePaymentMembership } from "@/lib/payment-account-membership";
import CampaignCreateForm from "@/app/org/campaign-create-form";

export default async function NewPaymentCampaignPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/org/payments/new");

  const primary = await getPrimaryLivePaymentMembership(user.id);
  if (!primary) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">Create New Payment Campaign</h1>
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
  if (primary.role !== "owner") {
    redirect("/org/payments");
  }

  return (
    <CampaignCreateForm
      paymentAccountId={primary.paymentAccountId}
      kind="payment"
    />
  );
}
