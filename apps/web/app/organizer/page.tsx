import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/brand";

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
      .select("id, school_name, team_name, status")
      .eq("coach_id", user.id)
      .order("created_at", { ascending: false }),
    admin
      .from("payment_account_members")
      .select("role, payment_account_id")
      .eq("user_id", user.id),
  ]);

  const accountIds = (memberships ?? []).map((m) => m.payment_account_id);
  const { data: accounts } =
    accountIds.length > 0
      ? await admin
          .from("payment_accounts")
          .select("id, organization_name, program_name, status")
          .in("id", accountIds)
      : { data: [] };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
              Organizer home
            </p>
            <h1 className="text-2xl font-extrabold text-hh-dark">{BRAND.name}</h1>
          </div>
          <Link href="/start" className="text-sm text-hh-primary underline">
            New request
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-8 px-4 py-8">
        <section>
          <h2 className="text-lg font-semibold text-hh-dark">Fundraising</h2>
          <p className="text-sm text-slate-600">
            Charitable campaigns. Separate from invoicing.
          </p>
          <ul className="mt-3 space-y-2">
            {(fundraisers ?? []).length === 0 ? (
              <li className="text-sm text-slate-500">No campaigns yet.</li>
            ) : (
              (fundraisers ?? []).map((f) => (
                <li key={f.id}>
                  <Link
                    href="/coach/dashboard"
                    className="text-hh-primary underline"
                  >
                    {f.team_name} · {f.school_name}
                  </Link>
                  <span className="ml-2 text-xs text-slate-500">{f.status}</span>
                </li>
              ))
            )}
          </ul>
          <p className="mt-3 text-sm">
            <Link href="/coach/login" className="text-hh-primary underline">
              Activate a fundraiser code
            </Link>
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold text-hh-dark">
            Payment collection
          </h2>
          <p className="text-sm text-slate-600">
            Invoices, dues, and payment requests. Not donations.
          </p>
          <ul className="mt-3 space-y-2">
            {(accounts ?? []).length === 0 ? (
              <li className="text-sm text-slate-500">No payment accounts yet.</li>
            ) : (
              (accounts ?? []).map((a) => (
                <li key={a.id}>
                  <Link
                    href="/org/payments"
                    className="text-hh-primary underline"
                  >
                    {a.program_name} · {a.organization_name}
                  </Link>
                  <span className="ml-2 text-xs text-slate-500">{a.status}</span>
                </li>
              ))
            )}
          </ul>
          <p className="mt-3 text-sm">
            <Link href="/org/activate" className="text-hh-primary underline">
              Activate a payment-collection code
            </Link>
          </p>
        </section>
      </main>
    </div>
  );
}
