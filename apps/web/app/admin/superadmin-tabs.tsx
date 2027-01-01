"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  Athlete,
  AthleteContact,
  Donation,
  Fundraiser,
  FundraiserCode,
  SchoolRequest,
} from "@heart-and-hustle/shared";
import {
  formatDisplayDate,
  formatDisplayDateTime,
  formatKickoffSetupPreference,
  formatFeeModelLabel,
  normalizeFeeModel,
  schoolRequestLeadDisplayName,
} from "@heart-and-hustle/shared";
import {
  approveAndGenerateCode,
  generateStandaloneCode,
  rejectRequest,
} from "@/app/actions/admin";
import {
  computeFundraiserAnalytics,
  computeRevenueSplitFromDonations,
} from "@/lib/admin-fundraiser-analytics";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { FundraisingServicesAgreementAdminPanel } from "@/components/fundraising-services-agreement-admin-panel";
import {
  PaymentRequestsAdmin,
  type PaymentAccountMatchRow,
  type PaymentRequestRow,
} from "./payment-requests-admin";
import {
  PaymentOpsAdmin,
  type AdminPaymentAccountRow,
  type AdminPaymentCampaignRow,
} from "./payment-ops-admin";
import { formatFundraiserLaunchEmailDraft } from "@/lib/organizer-launch-emails";
import type { AdminView } from "./admin-view";

function requestBadge(status: string) {
  switch (status) {
    case "pending":
      return <Badge variant="pending">Pending</Badge>;
    case "paperwork_sent":
      return <Badge variant="paperwork">W-9 / paperwork</Badge>;
    case "approved":
      return <Badge variant="approved">Approved</Badge>;
    case "rejected":
      return <Badge variant="rejected">Rejected</Badge>;
    default:
      return <Badge variant="secondary">{status}</Badge>;
  }
}

function fundraiserStatusBadge(status: string) {
  switch (status) {
    case "active":
      return <Badge variant="approved">Active</Badge>;
    case "completed":
      return <Badge variant="approved">Completed</Badge>;
    case "cancelled":
      return <Badge variant="rejected">Cancelled</Badge>;
    default:
      return <Badge variant="secondary">{status}</Badge>;
  }
}

function formatAddress(r: SchoolRequest) {
  const parts = [
    r.school_street?.trim(),
    r.school_city?.trim(),
    r.school_state?.trim(),
    r.school_zip?.trim(),
  ].filter(Boolean);
  if (parts.length > 0) return parts.join(", ");
  return r.school_address;
}

type Props = {
  requests: SchoolRequest[];
  requestsFetchError?: string | null;
  fundraisers: Fundraiser[];
  codes: FundraiserCode[];
  donations: Donation[];
  athletes: Athlete[];
  contacts: AthleteContact[];
  paymentRequests?: PaymentRequestRow[];
  paymentAccounts?: AdminPaymentAccountRow[];
  paymentAccountMatches?: PaymentAccountMatchRow[];
  paymentCampaigns?: AdminPaymentCampaignRow[];
  /** Paid Connect electronic transfer fees kept by H&H, keyed by fundraiser id. */
  fundraiserTransferFeesById?: Record<string, number>;
  view: AdminView;
};

type CodeModalPayload = {
  code: string;
  coachEmail: string;
  schoolName?: string | null;
  activityName?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  /** From intake: Organizer asked for sub-teams / group managers (optional context). */
  wantsCampaignGroups?: boolean;
  emailSent?: boolean;
  emailError?: string | null;
  emailSkipped?: boolean;
};

function buildCoachLaunchEmail(payload: CodeModalPayload) {
  return formatFundraiserLaunchEmailDraft({
    code: payload.code,
    coachEmail: payload.coachEmail,
    schoolName: payload.schoolName,
    activityName: payload.activityName,
    startDate: payload.startDate,
    endDate: payload.endDate,
  });
}

export function SuperadminTabs({
  requests,
  requestsFetchError,
  fundraisers,
  codes,
  donations,
  athletes,
  contacts,
  paymentRequests = [],
  paymentAccounts = [],
  paymentAccountMatches = [],
  paymentCampaigns = [],
  fundraiserTransferFeesById = {},
  view,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [codeModal, setCodeModal] = useState<CodeModalPayload | null>(null);
  const [rejectOpen, setRejectOpen] = useState<SchoolRequest | null>(null);
  const [rejectNotes, setRejectNotes] = useState("");
  const [standaloneOpen, setStandaloneOpen] = useState(false);
  const [standaloneEmail, setStandaloneEmail] = useState("");
  const [viewOpen, setViewOpen] = useState<SchoolRequest | null>(null);

  const openRequests = useMemo(
    () =>
      requests.filter(
        (r) => r.status !== "approved" && r.status !== "rejected"
      ),
    [requests]
  );

  const approvedRequests = useMemo(
    () => requests.filter((r) => r.status === "approved"),
    [requests]
  );

  const approvedRows = useMemo(() => {
    return approvedRequests.map((r) => {
      const code =
        codes.find((c) => c.school_request_id === r.id) ?? null;
      const fundraiser =
        code && code.code
          ? fundraisers.find((f) => f.code_used === code.code) ?? null
          : null;
      return { request: r, code, fundraiser };
    });
  }, [approvedRequests, codes, fundraisers]);

  const activeFundraisers = useMemo(
    () => fundraisers.filter((f) => f.status === "active"),
    [fundraisers]
  );

  const campaignSupportRows = useMemo(() => {
    type Row = {
      key: string;
      scope: string;
      school: string;
      team: string;
      organizer: string;
      code: string | null;
      statusLine: string;
      createHref: string | null;
      editHref: string | null;
    };
    const rows: Row[] = [];
    const coveredFrIds = new Set<string>();

    for (const { request: r, code, fundraiser } of approvedRows) {
      const cc = code?.code?.trim() || null;
      const fr =
        fundraiser ??
        (cc
          ? fundraisers.find(
              (x) => x.code_used === cc && x.status === "active"
            ) ?? null
          : null);
      if (fr?.id) coveredFrIds.add(fr.id);

      rows.push({
        key: `ap-${r.id}`,
        scope: "Approved intake",
        school: r.school_name,
        team: fr?.team_name ?? (r.sport_club_activity?.trim() || "—"),
        organizer: r.admin_email ?? "—",
        code: cc,
        statusLine: fr ? "Campaign active" : cc ? "Code not used yet" : "No code",
        createHref:
          cc && !fr
            ? `/admin/campaign-support/create?code=${encodeURIComponent(cc)}`
            : null,
        editHref: fr?.id ? `/admin/campaign-support/f/${fr.id}` : null,
      });
    }

    for (const fr of activeFundraisers) {
      if (coveredFrIds.has(fr.id)) continue;
      rows.push({
        key: `ac-${fr.id}`,
        scope: "Active (no intake row)",
        school: fr.school_name,
        team: fr.team_name,
        organizer: "—",
        code: fr.code_used ?? null,
        statusLine: "Campaign active",
        createHref: null,
        editHref: `/admin/campaign-support/f/${fr.id}`,
      });
    }
    return rows;
  }, [approvedRows, fundraisers, activeFundraisers]);

  const closedFundraisers = useMemo(
    () =>
      fundraisers.filter(
        (f) => f.status === "completed" || f.status === "cancelled"
      ),
    [fundraisers]
  );

  const byFundraiser = useMemo(() => {
    const map = new Map<
      string,
      { raised: number; athletes: Athlete[]; donations: Donation[] }
    >();
    for (const f of fundraisers) {
      map.set(f.id, { raised: 0, athletes: [], donations: [] });
    }
    for (const a of athletes) {
      const m = map.get(a.fundraiser_id);
      if (m) m.athletes.push(a);
    }
    for (const d of donations) {
      const m = map.get(d.fundraiser_id);
      if (m) {
        m.donations.push(d);
        m.raised += Number(d.amount);
      }
    }
    return map;
  }, [fundraisers, athletes, donations]);

  function copyCode(c: string) {
    void navigator.clipboard.writeText(c);
  }

  const show = (section: AdminView) => view === section;

  return (
    <>
      {view.startsWith("fundraisers-") ? (
        <nav
          aria-label="Fundraiser sections"
          className="mb-4 flex flex-wrap gap-2 text-sm print:hidden"
        >
          <Link
            href="/admin/fundraisers?status=active"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5"
          >
            Active
          </Link>
          <Link
            href="/admin/fundraisers?status=closed"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5"
          >
            Closed
          </Link>
          <Link
            href="/admin/fundraisers?status=approved"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5"
          >
            Approved codes
          </Link>
          <Link
            href="/admin/fundraisers?status=support"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5"
          >
            Campaign support
          </Link>
        </nav>
      ) : null}

      {view.startsWith("payments-") ? (
        <nav
          aria-label="Payment campaign sections"
          className="mb-4 flex flex-wrap gap-2 text-sm print:hidden"
        >
          <Link
            href="/admin/payments?status=open"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5"
          >
            Active
          </Link>
          <Link
            href="/admin/payments?status=closed"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5"
          >
            Closed
          </Link>
        </nav>
      ) : null}

      {view.startsWith("organizations-") ? (
        <nav
          aria-label="Organization sections"
          className="mb-4 flex flex-wrap gap-2 text-sm print:hidden"
        >
          <Link
            href="/admin/organizations?status=active"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5"
          >
            Active
          </Link>
          <Link
            href="/admin/organizations?status=closed"
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5"
          >
            Closed
          </Link>
        </nav>
      ) : null}

      <div className="w-full">
        {show("agreement") ? (
          <div className="mt-2">
            <FundraisingServicesAgreementAdminPanel />
          </div>
        ) : null}

        {show("inbox-organizations") || show("inbox-payments") ? (
          <div className="mt-2">
            <PaymentRequestsAdmin
              requests={paymentRequests}
              accounts={paymentAccountMatches}
              sourceFilter={
                view === "inbox-organizations"
                  ? "organization_registration"
                  : "payment_collection"
              }
              openOnly
            />
          </div>
        ) : null}

        {show("payments-open") || show("payments-closed") ? (
          <div className="mt-2">
            <PaymentOpsAdmin
              accounts={paymentAccounts}
              campaigns={paymentCampaigns}
              mode="campaigns"
              campaignStatus={view === "payments-closed" ? "closed" : "open"}
            />
          </div>
        ) : null}

        {show("organizations-active") || show("organizations-closed") ? (
          <div className="mt-2">
            <PaymentOpsAdmin
              accounts={paymentAccounts}
              campaigns={paymentCampaigns}
              mode="accounts"
              accountStatus={
                view === "organizations-closed" ? "closed" : "active"
              }
            />
          </div>
        ) : null}

        {show("inbox-fundraisers") ? (
          <div className="mt-2">
          <Card>
            <CardHeader>
              <CardTitle>Open Requests</CardTitle>
              <p className="text-sm text-slate-600">
                Pending or paperwork in progress — not yet approved or rejected.
              </p>
              <div
                className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950"
                role="status"
              >
                <strong className="font-semibold">Reminder:</strong> Open View
                to review the full fundraiser form, including address, phone,
                signer, and notes, before approving. Confirm the school and
                contact are legitimate. Also confirm you have a{" "}
                <strong className="font-semibold">W-9</strong> on file from the
                organization (tax ID for payments). Open the signed campaign
                agreement, countersign for Heart &amp; Hustle, and print/save
                the PDF for state filing before the campaign starts.
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>School</TableHead>
                    <TableHead>Activity</TableHead>
                    <TableHead>Lead Contact</TableHead>
                    <TableHead>Proposed start</TableHead>
                    <TableHead>Proposed end</TableHead>
                    <TableHead>Structure</TableHead>
                    <TableHead>Organizer Email</TableHead>
                    <TableHead>Submitted</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {openRequests.length === 0 && !requestsFetchError ? (
                    <TableRow>
                      <TableCell
                        colSpan={10}
                        className="py-10 text-center text-slate-500"
                      >
                        No open requests.
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {openRequests.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">
                        {r.school_name}
                      </TableCell>
                      <TableCell className="max-w-[10rem] text-slate-700">
                        {r.sport_club_activity?.trim()
                          ? r.sport_club_activity
                          : "—"}
                      </TableCell>
                      <TableCell>{schoolRequestLeadDisplayName(r)}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDisplayDate(r.fundraiser_start_date)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatDisplayDate(r.fundraiser_end_date)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {formatFeeModelLabel(r.fee_model)}
                      </TableCell>
                      <TableCell>{r.admin_email}</TableCell>
                      <TableCell>
                        {formatDisplayDateTime(r.created_at)}
                      </TableCell>
                      <TableCell>{requestBadge(r.status)}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-col items-end gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setViewOpen(r)}
                          >
                            View
                          </Button>
                          <Button
                            size="sm"
                            disabled={
                              pending ||
                              r.status === "rejected" ||
                              r.status === "approved"
                            }
                            onClick={() =>
                              startTransition(async () => {
                                const res = await approveAndGenerateCode(r.id);
                                setCodeModal({
                                  code: res.code,
                                  coachEmail: r.admin_email,
                                  schoolName: r.school_name,
                                  activityName: r.sport_club_activity,
                                  startDate: r.fundraiser_start_date,
                                  endDate: r.fundraiser_end_date,
                                  wantsCampaignGroups:
                                    r.wants_campaign_groups === true,
                                  emailSent: res.emailSent,
                                  emailError: res.emailError,
                                  emailSkipped: res.emailSkipped,
                                });
                                router.refresh();
                              })
                            }
                          >
                            Approve and Generate Code
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={
                              pending ||
                              r.status === "rejected" ||
                              r.status === "approved"
                            }
                            onClick={() => {
                              setRejectOpen(r);
                              setRejectNotes("");
                            }}
                          >
                            Reject
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          </div>
        ) : null}

        {show("fundraisers-approved") ? (
          <div className="mt-2 space-y-6">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
                  Post-approval
                </p>
                <CardTitle className="mt-1 text-hh-dark">
                  Approved fundraiser requests
                </CardTitle>
                <p className="mt-1 text-sm text-slate-600">
                  Intake form data and the HH start code issued for each approval.
                  When the Organizer redeems the code, a live campaign appears under
                  Active Fundraisers.
                </p>
              </div>
              <div className="flex max-w-sm flex-col items-stretch gap-2 sm:items-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setStandaloneOpen(true)}
                >
                  Issue code without a request row
                </Button>
                <p className="text-right text-xs leading-snug text-slate-500">
                  Use when an Organizer never filled the school request form but still
                  needs a code tied to their email (same login flow as Approve).
                </p>
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>School</TableHead>
                    <TableHead>Address</TableHead>
                    <TableHead>Activity</TableHead>
                    <TableHead>Proposed start</TableHead>
                    <TableHead>Proposed end</TableHead>
                    <TableHead>HH start code</TableHead>
                    <TableHead>Organizer Email</TableHead>
                    <TableHead>Est. participants</TableHead>
                    <TableHead>Contract</TableHead>
                    <TableHead>Campaign</TableHead>
                    <TableHead className="text-right">Launch email</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {approvedRows.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={11}
                        className="py-10 text-center text-slate-500"
                      >
                        No approved requests yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    approvedRows.map(({ request: r, code, fundraiser }) => (
                      <TableRow key={r.id}>
                        <TableCell className="max-w-[10rem] font-medium">
                          {r.school_name}
                          <p className="mt-1 text-xs font-normal text-slate-500">
                            {r.school_district}
                          </p>
                        </TableCell>
                        <TableCell className="max-w-[12rem] text-xs text-slate-600">
                          {formatAddress(r)}
                        </TableCell>
                        <TableCell className="max-w-[8rem] text-sm">
                          {r.sport_club_activity ?? "—"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          {formatDisplayDate(r.fundraiser_start_date)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          {formatDisplayDate(r.fundraiser_end_date)}
                        </TableCell>
                        <TableCell className="font-mono text-sm">
                          {code?.code ?? "—"}
                        </TableCell>
                        <TableCell className="text-sm">{r.admin_email}</TableCell>
                        <TableCell>{r.estimated_athletes ?? "—"}</TableCell>
                        <TableCell>
                          {r.organization_agreement_id ? (
                            <Button variant="link" className="h-auto p-0" asChild>
                              <Link
                                href={`/admin/organization-agreement/${r.organization_agreement_id}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                PDF
                              </Link>
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {fundraiser ? (
                            <Button variant="link" className="h-auto p-0" asChild>
                              <Link href={`/admin/fundraisers/${fundraiser.id}`}>
                                {fundraiser.team_name}
                              </Link>
                            </Button>
                          ) : (
                            <span className="text-slate-500">Not redeemed yet</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          {code?.code ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setCodeModal({
                                  code: code.code,
                                  coachEmail: r.admin_email,
                                  schoolName: r.school_name,
                                  activityName: r.sport_club_activity,
                                  startDate: r.fundraiser_start_date,
                                  endDate: r.fundraiser_end_date,
                                  wantsCampaignGroups:
                                    r.wants_campaign_groups === true,
                                })
                              }
                            >
                              Open
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">No code</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>All Fundraiser Codes</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Code</TableHead>
                    <TableHead>Assigned to</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead>Used</TableHead>
                    <TableHead>Expires</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {codes.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-mono">{c.code}</TableCell>
                      <TableCell>{c.assigned_to_email ?? "—"}</TableCell>
                      <TableCell>
                        {formatDisplayDateTime(c.created_at)}
                      </TableCell>
                      <TableCell>{c.used ? "Yes" : "No"}</TableCell>
                      <TableCell>
                        {c.expires_at
                          ? formatDisplayDate(c.expires_at)
                          : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          </div>
        ) : null}

        {show("fundraisers-support") ? (
          <div className="mt-2">
          <Card>
            <CardHeader>
              <CardTitle>Campaign Support</CardTitle>
              <p className="text-sm text-slate-600">
                Provision or edit live campaigns and teams/groups for approved intakes
                and other active fundraisers. Creating a campaign marks the HH code used
                and invites the organizer if they do not already have an account.
              </p>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Scope</TableHead>
                    <TableHead>School</TableHead>
                    <TableHead>Team / program</TableHead>
                    <TableHead>Organizer Email</TableHead>
                    <TableHead>HH code</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {campaignSupportRows.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="py-10 text-center text-slate-500"
                      >
                        No approved intakes or extra active campaigns.
                      </TableCell>
                    </TableRow>
                  ) : (
                    campaignSupportRows.map((row) => (
                      <TableRow key={row.key}>
                        <TableCell className="text-xs text-slate-600">
                          {row.scope}
                        </TableCell>
                        <TableCell className="font-medium">{row.school}</TableCell>
                        <TableCell>{row.team}</TableCell>
                        <TableCell className="text-sm">{row.organizer}</TableCell>
                        <TableCell className="font-mono text-xs">
                          {row.code ?? "—"}
                        </TableCell>
                        <TableCell className="text-sm">{row.statusLine}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-col items-end gap-1 sm:flex-row sm:justify-end">
                            {row.createHref ? (
                              <Button size="sm" variant="default" asChild>
                                <Link href={row.createHref}>Create Campaign</Link>
                              </Button>
                            ) : null}
                            {row.editHref ? (
                              <Button size="sm" variant="outline" asChild>
                                <Link href={row.editHref}>Edit Campaign</Link>
                              </Button>
                            ) : null}
                            {row.code ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-8 text-xs"
                                onClick={() => copyCode(row.code!)}
                              >
                                Copy code
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          </div>
        ) : null}

        {show("fundraisers-active") ? (
          <div className="mt-2">
          <Card>
            <CardHeader>
              <CardTitle>Active Fundraisers</CardTitle>
              <p className="text-sm text-slate-600">
                Click a row to open the admin fundraiser view (metrics,
                Organizer Email, compliance notes, and tools). Organizers use{" "}
                <strong>Organizer Login</strong> with their own account to manage the
                live dashboard.
              </p>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>School</TableHead>
                    <TableHead>Team</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead>Raised</TableHead>
                    <TableHead>Goal</TableHead>
                    <TableHead>Join Code</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activeFundraisers.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="py-10 text-center text-slate-500"
                      >
                        No active fundraisers.
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {activeFundraisers.map((f) => {
                    const pack = byFundraiser.get(f.id);
                    const raised = pack?.raised ?? 0;
                    const goal = Number(f.total_goal);
                    const pct = goal > 0 ? Math.min(100, (raised / goal) * 100) : 0;
                    return (
                      <TableRow key={f.id}>
                        <TableCell>
                          <Button variant="link" className="h-auto p-0 font-medium" asChild>
                            <Link href={`/admin/fundraisers/${f.id}`}>
                              {f.school_name}
                            </Link>
                          </Button>
                        </TableCell>
                        <TableCell>{f.team_name}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          {formatDisplayDate(f.start_date)} →{" "}
                          {formatDisplayDate(f.end_date)}
                        </TableCell>
                        <TableCell>${raised.toFixed(2)}</TableCell>
                        <TableCell>
                          {pct.toFixed(0)}% of ${goal.toFixed(2)}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {f.join_code ?? "—"}
                        </TableCell>
                        <TableCell>
                          <Button size="sm" variant="outline" asChild>
                            <Link href={`/admin/fundraisers/${f.id}`}>
                              Manage
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          </div>
        ) : null}

        {show("fundraisers-closed") ? (
          <div className="mt-2">
          <Card>
            <CardHeader>
              <CardTitle>Closed Fundraisers</CardTitle>
              <p className="text-sm text-slate-600">
                Historical campaigns by fee model.{" "}
                <strong className="font-medium">100% back</strong>: org net =
                allocations; H&amp;H gross = Electronic Payment Fees + Support;
                net = that − Stripe processing + Connect transfer fees kept.{" "}
                <strong className="font-medium">Legacy 90/10</strong>: 90% org /
                10% H&amp;H of gross. Donation counts and outreach metrics are on
                each fundraiser&apos;s detail page.
              </p>
            </CardHeader>
            <CardContent className="space-y-4 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>School</TableHead>
                    <TableHead>Team</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Fee model</TableHead>
                    <TableHead>Closed</TableHead>
                    <TableHead>Participants</TableHead>
                    <TableHead className="text-right whitespace-normal leading-tight">
                      <span className="block">Campaign total</span>
                      <span className="block text-[10px] font-normal text-slate-500">
                        Donor payments / gross
                      </span>
                    </TableHead>
                    <TableHead className="text-right whitespace-normal leading-tight">
                      <span className="block">Org net</span>
                      <span className="block text-[10px] font-normal text-slate-500">
                        Payout basis
                      </span>
                    </TableHead>
                    <TableHead className="text-right whitespace-normal leading-tight">
                      <span className="block">H&amp;H gross</span>
                      <span className="block text-[10px] font-normal text-slate-500">
                        EPF + Support or 10%
                      </span>
                    </TableHead>
                    <TableHead className="text-right whitespace-normal leading-tight">
                      <span className="block">Net H&amp;H</span>
                      <span className="block text-[10px] font-normal text-slate-500">
                        After Stripe (+ transfer fees)
                      </span>
                    </TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {closedFundraisers.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={11}
                        className="py-10 text-center text-slate-500"
                      >
                        No closed fundraisers yet.
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {closedFundraisers.map((f) => {
                    const a = computeFundraiserAnalytics(
                      f.id,
                      athletes,
                      donations,
                      contacts
                    );
                    const pack = byFundraiser.get(f.id);
                    const feeModel = normalizeFeeModel(f.fee_model);
                    const isKeep100 = feeModel === "keep_100";
                    const rev = computeRevenueSplitFromDonations(
                      a.grossRaised,
                      pack?.donations ?? [],
                      f.fee_model,
                      fundraiserTransferFeesById[f.id] ?? 0
                    );
                    const campaignTotal = isKeep100
                      ? rev.totalDonorPayments
                      : a.grossRaised;
                    return (
                      <TableRow key={f.id}>
                        <TableCell className="font-medium">
                          {f.school_name}
                        </TableCell>
                        <TableCell>{f.team_name}</TableCell>
                        <TableCell>{fundraiserStatusBadge(f.status)}</TableCell>
                        <TableCell>
                          <Badge
                            variant={isKeep100 ? "approved" : "secondary"}
                          >
                            {formatFeeModelLabel(feeModel)}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          {f.closed_at
                            ? formatDisplayDateTime(f.closed_at)
                            : "—"}
                        </TableCell>
                        <TableCell>{a.participantCount}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          ${campaignTotal.toFixed(2)}
                          {isKeep100 ? (
                            <span className="mt-0.5 block text-[10px] font-normal text-slate-500">
                              Stated ${rev.statedDonations.toFixed(2)}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          ${rev.programCut.toFixed(2)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          ${rev.hhCut.toFixed(2)}
                          {isKeep100 ? (
                            <span className="mt-0.5 block text-[10px] font-normal text-slate-500">
                              EPF ${rev.electronicPaymentFees.toFixed(2)} · Tip $
                              {rev.hhSupportTotal.toFixed(2)}
                            </span>
                          ) : (
                            <span className="mt-0.5 block text-[10px] font-normal text-slate-500">
                              10% of gross
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          ${rev.netHhRevenue.toFixed(2)}
                          <span className="mt-0.5 block text-[10px] font-normal text-slate-500">
                            Stripe −${rev.stripeFeesDollars.toFixed(2)}
                            {rev.electronicTransferFees > 0
                              ? ` · transfer +$${rev.electronicTransferFees.toFixed(2)}`
                              : ""}
                          </span>
                          {rev.donationsWithUnknownFee > 0 ? (
                            <span className="mt-0.5 block text-[10px] font-normal text-amber-800">
                              {rev.donationsWithUnknownFee} donation
                              {rev.donationsWithUnknownFee === 1 ? "" : "s"} with
                              unknown Stripe fee
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Button size="sm" variant="outline" asChild>
                            <Link href={`/admin/fundraisers/${f.id}`}>
                              Detail
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <p className="text-xs text-slate-500">
                Stripe Fees use saved{" "}
                <span className="font-mono">stripe_fee_cents</span> only; open
                Detail to refresh from Stripe when needed. Transfer fees are
                Connect electronic transfer amounts withheld from bank payouts
                (check payouts have none).
              </p>
            </CardContent>
          </Card>
          </div>
        ) : null}
      </div>

      <Dialog open={!!codeModal} onOpenChange={() => setCodeModal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Fundraiser Code Generated</DialogTitle>
            <DialogDescription>
              {codeModal?.emailSent
                ? `Email sent to ${codeModal.coachEmail} from no-reply@hearthustlefund.com. You can still copy the draft below.`
                : codeModal?.emailSkipped
                  ? "Automatic email is not configured (RESEND_API_KEY). Copy the draft below and send it yourself."
                  : codeModal?.emailError
                    ? `Automatic email failed: ${codeModal.emailError}. Copy the draft below and send it yourself.`
                    : "Copy the email below and send it to the Organizer if needed."}
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-md bg-slate-100 p-4 text-center font-mono text-lg">
            {codeModal?.code}
          </p>
          <p className="text-xs text-slate-600">
            Assigned Organizer Email:{" "}
            <span className="font-medium text-slate-800">
              {codeModal?.coachEmail ?? "—"}
            </span>
          </p>
          <Textarea
            readOnly
            value={codeModal ? buildCoachLaunchEmail(codeModal) : ""}
            rows={18}
            className="text-xs leading-relaxed"
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => codeModal && copyCode(codeModal.code)}
            >
              Copy code only
            </Button>
            <Button
              onClick={() =>
                codeModal &&
                void navigator.clipboard.writeText(buildCoachLaunchEmail(codeModal))
              }
            >
              Copy full Organizer Email
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={standaloneOpen} onOpenChange={setStandaloneOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue Organizer Code (Standalone)</DialogTitle>
            <DialogDescription>
              Creates the same kind of 7-character setup code as{" "}
              <strong>Approve and Generate Code</strong>, but{" "}
              <strong>not</strong> linked to a school request row. Use it when you
              already know the Organizer&apos;s email outside the intake form. The
              code only works with that exact email at Organizer Login → Start With
              My Code.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="assign">Organizer Email (Required)</Label>
            <Input
              id="assign"
              type="email"
              value={standaloneEmail}
              onChange={(e) => setStandaloneEmail(e.target.value)}
              placeholder="coach@school.edu"
              required
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setStandaloneOpen(false)}
            >
              Cancel
            </Button>
            <Button
              disabled={pending || !standaloneEmail.trim()}
              onClick={() =>
                startTransition(async () => {
                  const res = await generateStandaloneCode(standaloneEmail);
                  const assigned = standaloneEmail.trim().toLowerCase();
                  setStandaloneOpen(false);
                  setStandaloneEmail("");
                  setCodeModal({
                    code: res.code,
                    coachEmail: assigned,
                    wantsCampaignGroups: false,
                  });
                  router.refresh();
                })
              }
            >
              Generate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!viewOpen}
        onOpenChange={(open: boolean) => {
          if (!open) setViewOpen(null);
        }}
      >
        <DialogContent className="max-h-[min(85vh,720px)] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>School Fundraiser Request</DialogTitle>
            <DialogDescription>
              Full intake form data{viewOpen ? ` — ${viewOpen.school_name}` : ""}.
            </DialogDescription>
          </DialogHeader>
          {viewOpen ? (
            <dl className="space-y-3 text-sm text-slate-800">
              <div>
                <dt className="font-semibold text-slate-600">School Name</dt>
                <dd>{viewOpen.school_name}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">School district</dt>
                <dd>{viewOpen.school_district}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">School address</dt>
                <dd>{formatAddress(viewOpen)}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">
                  Sport, club, or activity
                </dt>
                <dd>{viewOpen.sport_club_activity?.trim() || "—"}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">
                  Proposed fundraiser dates
                </dt>
                <dd>
                  {formatDisplayDate(viewOpen.fundraiser_start_date)} –{" "}
                  {formatDisplayDate(viewOpen.fundraiser_end_date)}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">
                  Fundraising structure
                </dt>
                <dd>{formatFeeModelLabel(viewOpen.fee_model)}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">
                  Launch Support
                </dt>
                <dd>
                  {formatKickoffSetupPreference(
                    viewOpen.kickoff_setup_preference
                  )}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">
                  Organizer (first &amp; last)
                </dt>
                <dd>
                  {[
                    viewOpen.admin_first_name?.trim(),
                    viewOpen.admin_last_name?.trim(),
                  ]
                    .filter(Boolean)
                    .join(" ") || schoolRequestLeadDisplayName(viewOpen)}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">Organizer Email</dt>
                <dd>{viewOpen.admin_email}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">Organizer Phone</dt>
                <dd>{viewOpen.admin_phone}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">
                  Title / role
                </dt>
                <dd>{viewOpen.signer_title?.trim() || "—"}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">
                  Typed legal name (signature)
                </dt>
                <dd>{viewOpen.signer_name?.trim() || "—"}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">
                  Estimated participants
                </dt>
                <dd>{viewOpen.estimated_athletes ?? "—"}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">
                  Estimated fundraising goal
                </dt>
                <dd>
                  {viewOpen.estimated_goal != null
                    ? `$${Number(viewOpen.estimated_goal).toLocaleString("en-US")}`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">Teams / Groups</dt>
                <dd>
                  {viewOpen.wants_campaign_groups === true
                    ? "Yes — groups & group managers"
                    : viewOpen.wants_campaign_groups === false
                      ? "No — single roster"
                      : "—"}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">Additional notes</dt>
                <dd className="whitespace-pre-wrap">
                  {viewOpen.notes?.trim() ? viewOpen.notes : "—"}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">Status</dt>
                <dd>{requestBadge(viewOpen.status)}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">Submitted</dt>
                <dd>{formatDisplayDateTime(viewOpen.created_at)}</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">
                  Intake acknowledgments (legacy)
                </dt>
                <dd className="space-y-1 text-slate-800">
                  {viewOpen.fsa_intake_acknowledged_at &&
                  viewOpen.fsa_intake_version ? (
                    <p>
                      FSA intake checkbox: doc v{" "}
                      <span className="font-mono text-xs">
                        {viewOpen.fsa_intake_version}
                      </span>{" "}
                      at{" "}
                      {formatDisplayDateTime(
                        viewOpen.fsa_intake_acknowledged_at
                      )}
                      .
                    </p>
                  ) : null}
                  {viewOpen.fundraiser_terms_acknowledged_at &&
                  viewOpen.fundraiser_terms_version ? (
                    <p>
                      Summary terms checkbox: v{" "}
                      <span className="font-mono text-xs">
                        {viewOpen.fundraiser_terms_version}
                      </span>{" "}
                      at{" "}
                      {formatDisplayDateTime(
                        viewOpen.fundraiser_terms_acknowledged_at
                      )}
                      .
                    </p>
                  ) : null}
                  {!viewOpen.fsa_intake_acknowledged_at &&
                  !viewOpen.fundraiser_terms_acknowledged_at
                    ? "— (none; current intake uses a single paperwork acknowledgment only)"
                    : null}
                </dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-600">
                  Signed agreement (this campaign)
                </dt>
                <dd className="space-y-1 text-slate-800">
                  {viewOpen.organization_agreement_id ? (
                    <>
                      <p>
                        Signed by{" "}
                        <strong>{viewOpen.signer_name || "—"}</strong>
                        {viewOpen.signer_title
                          ? `, ${viewOpen.signer_title}`
                          : ""}
                        .
                        {viewOpen.estimated_goal != null ? (
                          <>
                            {" "}
                            Est. goal:{" "}
                            <strong>
                              $
                              {Number(viewOpen.estimated_goal).toLocaleString(
                                "en-US"
                              )}
                            </strong>
                            .
                          </>
                        ) : null}
                      </p>
                      <Link
                        href={`/admin/organization-agreement/${viewOpen.organization_agreement_id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-hh-primary underline underline-offset-2"
                      >
                        Open signed agreement (print / save as PDF) →
                      </Link>
                    </>
                  ) : (
                    "— (no signed agreement linked; older request predates e-signature)"
                  )}
                </dd>
              </div>
              <div className="flex gap-4 border-t border-slate-200 pt-3 text-xs text-slate-600">
                <span>
                  Paperwork sent: {viewOpen.paperwork_sent ? "Yes" : "No"}
                </span>
                <span>
                  Paperwork returned:{" "}
                  {viewOpen.paperwork_returned ? "Yes" : "No"}
                </span>
              </div>
            </dl>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewOpen(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!rejectOpen} onOpenChange={() => setRejectOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Request</DialogTitle>
            <DialogDescription>
              Optional notes are stored on the school request record.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={rejectNotes}
            onChange={(e) => setRejectNotes(e.target.value)}
            placeholder="Reason (optional)"
            rows={4}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(null)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={pending || !rejectOpen}
              onClick={() =>
                startTransition(async () => {
                  if (!rejectOpen) return;
                  await rejectRequest(rejectOpen.id, rejectNotes);
                  setRejectOpen(null);
                  router.refresh();
                })
              }
            >
              Confirm reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
