import Link from "next/link";
import { notFound } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function displayName(
  first?: string | null,
  last?: string | null,
  fallback?: string | null
) {
  const name = `${first ?? ""} ${last ?? ""}`.trim();
  return name || fallback?.trim() || "Name not on file";
}

export default async function AdminOrganizationMemberPage({
  params,
}: {
  params: Promise<{ id: string; memberId: string }>;
}) {
  noStore();
  const { id, memberId } = await params;
  const admin = createAdminClient();

  const { data: account } = await admin
    .from("payment_accounts")
    .select("id, organization_name, program_name, payment_request_id")
    .eq("id", id)
    .maybeSingle();
  if (!account) notFound();

  const { data: member } = await admin
    .from("payment_account_members")
    .select("id, email, role, user_id, first_name, last_name, title")
    .eq("id", memberId)
    .eq("payment_account_id", id)
    .maybeSingle();
  if (!member) notFound();

  let firstName = (member.first_name as string | null) ?? "";
  let lastName = (member.last_name as string | null) ?? "";
  const email = ((member.email as string | null) ?? "").trim().toLowerCase();
  const userId = (member.user_id as string | null) ?? null;

  const campaignMemberQuery = admin
    .from("payment_campaign_members")
    .select("payment_campaign_id, first_name, last_name, email, user_id")
    .eq("payment_account_id", id);

  const { data: campaignMembers } = userId
    ? await campaignMemberQuery.eq("user_id", userId)
    : email
      ? await campaignMemberQuery.eq("email", email)
      : { data: [] };

  if (!firstName && !lastName) {
    const named = (campaignMembers ?? []).find(
      (row) => row.first_name || row.last_name
    );
    firstName = String(named?.first_name ?? "");
    lastName = String(named?.last_name ?? "");
  }

  if (!firstName && !lastName && account.payment_request_id && email) {
    const { data: request } = await admin
      .from("payment_requests")
      .select("admin_email, admin_first_name, admin_last_name, admin_name")
      .eq("id", account.payment_request_id)
      .maybeSingle();
    if (
      request &&
      String(request.admin_email ?? "")
        .trim()
        .toLowerCase() === email
    ) {
      firstName = String(request.admin_first_name ?? "");
      lastName = String(request.admin_last_name ?? "");
      if (!firstName && !lastName) {
        const full = String(request.admin_name ?? "").trim();
        if (full) {
          const parts = full.split(/\s+/);
          firstName = parts[0] ?? "";
          lastName = parts.slice(1).join(" ");
        }
      }
    }
  }

  if (!firstName && !lastName && userId) {
    const { data: authWrap } = await admin.auth.admin.getUserById(userId);
    const meta = authWrap.user?.user_metadata ?? {};
    firstName = String(meta.first_name ?? meta.given_name ?? "");
    lastName = String(meta.last_name ?? meta.family_name ?? "");
    if (!firstName && !lastName) {
      const full = String(meta.full_name ?? meta.name ?? "").trim();
      if (full) {
        const parts = full.split(/\s+/);
        firstName = parts[0] ?? "";
        lastName = parts.slice(1).join(" ");
      }
    }
  }

  const campaignIds = Array.from(
    new Set(
      (campaignMembers ?? [])
        .map((row) => row.payment_campaign_id as string)
        .filter(Boolean)
    )
  );

  let campaigns: {
    id: string;
    title: string;
    kind: string | null;
    status: string;
  }[] = [];
  if (campaignIds.length > 0) {
    const withKind = await admin
      .from("payment_campaigns")
      .select("id, title, kind, status")
      .in("id", campaignIds)
      .order("created_at", { ascending: false });
    if (!withKind.error) {
      campaigns = (withKind.data ?? []).map((row) => ({
        id: row.id as string,
        title: String(row.title ?? ""),
        kind: (row.kind as string | null) ?? "payment",
        status: String(row.status ?? ""),
      }));
    } else {
      const basic = await admin
        .from("payment_campaigns")
        .select("id, title, status")
        .in("id", campaignIds)
        .order("created_at", { ascending: false });
      campaigns = (basic.data ?? []).map((row) => ({
        id: row.id as string,
        title: String(row.title ?? ""),
        kind: "payment",
        status: String(row.status ?? ""),
      }));
    }
  }

  const name = displayName(firstName, lastName, email || null);

  return (
    <div className="min-h-screen bg-slate-50">
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-hh-primary">SuperAdmin</p>
            <h1 className="text-2xl font-semibold text-hh-dark">Member</h1>
            <p className="mt-1 text-sm text-slate-600">
              {account.organization_name} · {account.program_name}
            </p>
          </div>
          <Button variant="outline" asChild>
            <Link href={`/admin/organizations/${id}`}>Back to assist</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{name}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-700">
            <p>
              Email: <strong>{member.email ?? "—"}</strong>
            </p>
            <p className="capitalize">Role: {member.role}</p>
            {member.title ? <p>Title: {member.title}</p> : null}
            {member.role === "owner" ? (
              <p className="text-slate-600">
                Account admin. The list below is only campaigns or events where
                this person was added as a co-organizer.
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Co-organizer on</CardTitle>
          </CardHeader>
          <CardContent>
            {campaigns.length === 0 ? (
              <p className="text-sm text-slate-500">
                This member is not a co-organizer on any payment campaign or
                event.
              </p>
            ) : (
              <ul className="divide-y rounded-md border">
                {campaigns.map((campaign) => (
                  <li
                    key={campaign.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                  >
                    <div>
                      <Link
                        href={`/admin/payments/${campaign.id}`}
                        className="font-medium text-hh-primary underline-offset-2 hover:underline"
                      >
                        {campaign.title}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {campaign.kind === "event" ? "Event" : "Payment campaign"}
                      </p>
                    </div>
                    <span className="capitalize text-slate-500">
                      {campaign.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
