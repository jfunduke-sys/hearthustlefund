"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  adminRefreshPaymentAccountConnect,
  adminSetPaymentAccountStatus,
  adminUpdatePaymentAccount,
} from "@/app/actions/admin-payment-ops";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  PaymentOpsAdmin,
  type AdminPaymentAccountRow,
  type AdminPaymentCampaignRow,
} from "../../payment-ops-admin";
import OrganizationCreateForms, {
  type OrgCreatePrefill,
} from "./organization-create-forms";

type MemberRow = {
  id: string;
  email: string | null;
  role: string;
  firstName: string | null;
  lastName: string | null;
};

export default function OrganizationAssistClient({
  account,
  schoolState,
  organizationLogoUrl,
  adminAssistNote,
  members,
  campaigns,
  prefill,
  invites,
}: {
  account: AdminPaymentAccountRow;
  schoolState: string;
  organizationLogoUrl: string;
  adminAssistNote: string;
  members: MemberRow[];
  campaigns: AdminPaymentCampaignRow[];
  prefill: OrgCreatePrefill;
  invites: {
    id: string;
    sport_club_activity: string;
    admin_email: string;
    status: string;
    created_at: string;
  }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [organizationName, setOrganizationName] = useState(
    account.organization_name
  );
  const [programName, setProgramName] = useState(account.program_name);
  const [state, setState] = useState(schoolState);
  const [logoUrl, setLogoUrl] = useState(organizationLogoUrl);
  const [assistNote, setAssistNote] = useState(adminAssistNote);

  function run(fn: () => Promise<string>) {
    setErr(null);
    setMsg(null);
    start(async () => {
      try {
        setMsg(await fn());
        router.refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Failed");
      }
    });
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-hh-primary">SuperAdmin</p>
            <h1 className="text-2xl font-semibold text-hh-dark">
              Organization assist
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {account.organization_name} · {account.program_name}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" asChild>
              <Link
                href={
                  account.status === "cancelled"
                    ? "/admin/organizations?status=closed"
                    : "/admin/organizations?status=active"
                }
              >
                Back to organizations
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/admin">Overview</Link>
            </Button>
          </div>
        </div>

        {err ? <p className="text-sm text-red-600">{err}</p> : null}
        {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}

        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              Account setup
              <Badge
                variant={
                  account.status === "active"
                    ? "approved"
                    : account.status === "suspended"
                      ? "pending"
                      : "rejected"
                }
              >
                {account.status}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="org-name">Organization name</Label>
                <Input
                  id="org-name"
                  className="mt-1"
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="program-name">Program name</Label>
                <Input
                  id="program-name"
                  className="mt-1"
                  value={programName}
                  onChange={(e) => setProgramName(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="school-state">State</Label>
                <Input
                  id="school-state"
                  className="mt-1"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="org-logo">Organization logo URL</Label>
                <Input
                  id="org-logo"
                  className="mt-1"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="assist-note">Assist note</Label>
              <Textarea
                id="assist-note"
                className="mt-1"
                rows={3}
                value={assistNote}
                onChange={(e) => setAssistNote(e.target.value)}
                placeholder="Internal note for Heart & Hustle SuperAdmin"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    await adminUpdatePaymentAccount({
                      paymentAccountId: account.id,
                      organizationName,
                      programName,
                      schoolState: state,
                      organizationLogoUrl: logoUrl,
                      adminAssistNote: assistNote,
                    });
                    return "Organization updated.";
                  })
                }
              >
                Save organization
              </Button>
              {account.stripe_connect_account_id ? (
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      const res = await adminRefreshPaymentAccountConnect(
                        account.id
                      );
                      return res.payoutsEnabled
                        ? "Connect payouts enabled."
                        : "Connect status refreshed (payouts not ready yet).";
                    })
                  }
                >
                  Refresh Connect
                </Button>
              ) : null}
              {account.status === "active" ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await adminSetPaymentAccountStatus(
                        account.id,
                        "suspended"
                      );
                      return "Account suspended.";
                    })
                  }
                >
                  Suspend
                </Button>
              ) : null}
              {account.status === "suspended" ? (
                <Button
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await adminSetPaymentAccountStatus(account.id, "active");
                      return "Account reactivated.";
                    })
                  }
                >
                  Reactivate
                </Button>
              ) : null}
              {account.status !== "cancelled" ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await adminSetPaymentAccountStatus(
                        account.id,
                        "cancelled"
                      );
                      return "Account closed.";
                    })
                  }
                >
                  Close account
                </Button>
              ) : null}
            </div>
            <p className="text-sm text-slate-600">
              Connect:{" "}
              {account.stripe_connect_payouts_enabled
                ? "Payouts ready"
                : account.stripe_connect_account_id
                  ? "Onboarding incomplete"
                  : "Not connected"}
              . Owner: {account.owner_email ?? "—"}.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Members</CardTitle>
          </CardHeader>
          <CardContent>
            {members.length === 0 ? (
              <p className="text-sm text-slate-500">No members on this account.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {members.map((m) => {
                  const name = `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim();
                  return (
                    <li
                      key={m.id}
                      className="flex items-center justify-between px-3 py-2 text-sm"
                    >
                      {m.email ? (
                        <Link
                          href={`/admin/organizations/${account.id}/members/${m.id}`}
                          className="text-hh-primary underline-offset-2 hover:underline"
                        >
                          {m.email}
                          {name ? (
                            <span className="ml-2 text-slate-500">{name}</span>
                          ) : null}
                        </Link>
                      ) : (
                        <span>—</span>
                      )}
                      <span className="capitalize text-slate-500">{m.role}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {account.status === "active" ? (
          <OrganizationCreateForms prefill={prefill} invites={invites} />
        ) : (
          <p className="text-sm text-slate-600">
            Payment campaigns, events, and fundraisers can be created when this
            organization is active.
          </p>
        )}

        <PaymentOpsAdmin
          accounts={[account]}
          campaigns={campaigns}
          mode="campaigns"
          hideCreate
        />
      </main>
    </div>
  );
}
