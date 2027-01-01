"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  approvePaymentRequest,
  invitePaymentRequesterToExistingAccount,
  rejectPaymentRequest,
  rejectPaymentRequestAsDuplicate,
} from "@/app/actions/admin";
import { adminSetPaymentAccountStatus } from "@/app/actions/admin-payment-ops";
import { formatPaymentLaunchEmailDraft } from "@/lib/organizer-launch-emails";
import {
  formatDisplayDateTime,
  paymentEntitiesLikelyMatch,
} from "@heart-and-hustle/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type PaymentRequestRow = {
  id: string;
  organization_name: string;
  school_district: string;
  school_street?: string | null;
  school_state?: string | null;
  school_city?: string | null;
  school_zip?: string | null;
  school_address?: string | null;
  program_name: string | null;
  admin_name: string;
  admin_first_name?: string | null;
  admin_last_name?: string | null;
  admin_email: string;
  admin_phone?: string | null;
  notes?: string | null;
  status: string;
  created_at: string;
  request_source?: "organization_registration" | "payment_collection";
  signer_name?: string | null;
  signer_title?: string | null;
  sales_tax_org_acknowledged?: boolean | null;
  payment_agreement_id?: string | null;
  agreement_version?: string | null;
  agreement_signed_at?: string | null;
  agreement_signer_email?: string | null;
};

function dash(value: string | null | undefined) {
  const text = value?.trim();
  return text ? text : "—";
}

function formatPaymentAddress(r: PaymentRequestRow) {
  const street = r.school_street?.trim();
  const city = r.school_city?.trim();
  const region = [r.school_state?.trim(), r.school_zip?.trim()]
    .filter(Boolean)
    .join(" ");
  const parts = [street, city, region].filter(Boolean);
  if (parts.length > 0) return parts.join(", ");
  return dash(r.school_address);
}

function contactName(r: PaymentRequestRow) {
  const split = [r.admin_first_name?.trim(), r.admin_last_name?.trim()]
    .filter(Boolean)
    .join(" ");
  return split || r.admin_name;
}

function requestKindLabel(r: PaymentRequestRow) {
  return r.request_source === "organization_registration"
    ? "Organization registration"
    : "Payment collection request";
}

function Detail({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div>
      <dt className="font-semibold text-slate-600">{label}</dt>
      <dd className="whitespace-pre-wrap">{children}</dd>
    </div>
  );
}

export type PaymentAccountMatchRow = {
  id: string;
  organization_name: string;
  program_name: string;
  school_state: string | null;
  school_district: string;
  status: string;
  owner_email: string | null;
};

type LaunchPayload = {
  code: string;
  email: string;
  organizationName: string;
  programName: string | null;
  adminName: string;
  emailSent?: boolean;
  emailError?: string | null;
  emailSkipped?: boolean;
};

export function PaymentRequestsAdmin({
  requests,
  accounts = [],
  sourceFilter,
  openOnly = false,
}: {
  requests: PaymentRequestRow[];
  accounts?: PaymentAccountMatchRow[];
  sourceFilter?: "organization_registration" | "payment_collection";
  openOnly?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [launch, setLaunch] = useState<LaunchPayload | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [viewOpen, setViewOpen] = useState<PaymentRequestRow | null>(null);

  const scoped = sourceFilter
    ? requests.filter((r) => r.request_source === sourceFilter)
    : requests;
  const open = scoped.filter((r) => r.status === "pending");
  const rest = openOnly ? [] : scoped.filter((r) => r.status !== "pending");

  const matchesByRequest = useMemo(() => {
    const map = new Map<
      string,
      { accounts: PaymentAccountMatchRow[]; requests: PaymentRequestRow[] }
    >();
    for (const r of requests) {
      if (r.status !== "pending") continue;
      const candidate = {
        organizationName: r.organization_name,
        schoolDistrict: r.school_district,
        schoolState: r.school_state,
        schoolCity: r.school_city,
      };
      const accountHits = accounts.filter(
        (a) =>
          a.status !== "cancelled" &&
          paymentEntitiesLikelyMatch(candidate, {
            organizationName: a.organization_name,
            schoolDistrict: a.school_district || a.organization_name,
            schoolState: a.school_state,
          })
      );
      const requestHits = requests.filter(
        (other) =>
          other.id !== r.id &&
          (other.status === "pending" || other.status === "approved") &&
          paymentEntitiesLikelyMatch(candidate, {
            organizationName: other.organization_name,
            schoolDistrict: other.school_district,
            schoolState: other.school_state,
            schoolCity: other.school_city,
          })
      );
      map.set(r.id, { accounts: accountHits, requests: requestHits });
    }
    return map;
  }, [requests, accounts]);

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
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-hh-dark">
        {sourceFilter === "organization_registration"
          ? "Open Organization Registration Requests"
          : sourceFilter === "payment_collection"
            ? "Open Payment Campaign Requests"
            : "Payment Collection Requests"}
      </h2>
      <p className="text-sm text-slate-600">
        Open View to review the full registration form before approving. Confirm
        the organization, address, contact, phone, title, and signer look
        legitimate. These requests use the Organization Agreement, not the
        Illinois Fundraiser Agreement. Approving issues a PP- code and emails
        instructions from no-reply@hearthustlefund.com when Resend is configured.
        Duplicate school/district matches are blocked unless you invite onto the
        existing account or explicitly approve anyway.
      </p>
      {err ? <p className="text-sm text-red-600">{err}</p> : null}
      {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}
      {inviteUrl ? (
        <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          Invite link:{" "}
          <span className="break-all font-mono text-xs">{inviteUrl}</span>{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void navigator.clipboard.writeText(inviteUrl)}
          >
            Copy
          </button>
        </p>
      ) : null}
      <table className="w-full text-left text-sm">
        <thead className="border-b text-xs uppercase text-slate-500">
          <tr>
            <th className="py-2">Organization</th>
            <th className="py-2">Contact</th>
            <th className="py-2">Status</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {[...open, ...rest].map((r) => {
            const dupes = matchesByRequest.get(r.id);
            const hasDupes =
              !!dupes &&
              (dupes.accounts.length > 0 || dupes.requests.length > 0);
            const primaryAccount = dupes?.accounts[0] ?? null;
            return (
              <tr key={r.id} className="border-t align-top">
                <td className="py-2">
                  <p className="font-medium">{r.organization_name}</p>
                  <p className="text-xs text-slate-500">
                    {r.program_name || r.school_district}
                    {r.school_city || r.school_state
                      ? ` · ${[r.school_city, r.school_state].filter(Boolean).join(", ")}`
                      : ""}
                  </p>
                  <p className="text-xs text-slate-500">{formatPaymentAddress(r)}</p>
                  {hasDupes ? (
                    <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-950">
                      <p className="font-semibold">Possible duplicate</p>
                      {dupes.accounts.map((a) => (
                        <p key={a.id}>
                          Account: {a.organization_name} ({a.status}
                          {a.owner_email ? ` · ${a.owner_email}` : ""})
                        </p>
                      ))}
                      {dupes.requests.map((o) => (
                        <p key={o.id}>
                          Request: {o.organization_name} ({o.status} ·{" "}
                          {o.admin_email})
                        </p>
                      ))}
                    </div>
                  ) : null}
                </td>
                <td className="py-2">
                  {contactName(r)}
                  {r.signer_title ? (
                    <>
                      <br />
                      <span className="text-xs text-slate-500">{r.signer_title}</span>
                    </>
                  ) : null}
                  <br />
                  <span className="text-xs">{r.admin_email}</span>
                  {r.admin_phone ? (
                    <>
                      <br />
                      <span className="text-xs">{r.admin_phone}</span>
                    </>
                  ) : null}
                </td>
                <td className="py-2">
                  <Badge
                    variant={r.status === "approved" ? "approved" : "pending"}
                  >
                    {r.status}
                  </Badge>
                  {hasDupes ? (
                    <Badge variant="paperwork" className="ml-1">
                      Duplicate?
                    </Badge>
                  ) : null}
                </td>
                <td className="py-2">
                  <div className="flex flex-col items-stretch gap-2 sm:items-end">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setViewOpen(r)}
                    >
                      View
                    </Button>
                  {r.status === "pending" ? (
                    <>
                      {!hasDupes ? (
                        <Button
                          size="sm"
                          disabled={pending}
                          onClick={() =>
                            run(async () => {
                              const res = await approvePaymentRequest(r.id);
                              setLaunch({
                                code: res.code,
                                email: res.email,
                                organizationName: r.organization_name,
                                programName: r.program_name,
                                adminName: r.admin_name,
                                emailSent: res.emailSent,
                                emailError: res.emailError,
                                emailSkipped: res.emailSkipped,
                              });
                              if (res.emailSent) {
                                return `Approved and emailed ${res.email}.`;
                              }
                              if (res.emailSkipped) {
                                return `Approved. Email not configured — copy the launch email for ${res.email}.`;
                              }
                              return `Approved. Email failed (${res.emailError ?? "unknown"}). Copy the launch email for ${res.email}.`;
                            })
                          }
                        >
                          Approve + code
                        </Button>
                      ) : (
                        <>
                          {primaryAccount ? (
                            <Button
                              size="sm"
                              disabled={pending}
                              onClick={() =>
                                run(async () => {
                                  const res =
                                    await invitePaymentRequesterToExistingAccount(
                                      {
                                        requestId: r.id,
                                        existingAccountId: primaryAccount.id,
                                      }
                                    );
                                  setInviteUrl(res.joinUrl);
                                  return `Invited ${res.email} to existing account “${res.organizationName}” and rejected this request as duplicate.`;
                                })
                              }
                            >
                              Invite to Existing Account
                            </Button>
                          ) : null}
                          {primaryAccount ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={pending}
                              onClick={() =>
                                run(async () => {
                                  await rejectPaymentRequestAsDuplicate(
                                    r.id,
                                    primaryAccount.id
                                  );
                                  return "Rejected as duplicate.";
                                })
                              }
                            >
                              Reject as Duplicate
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={pending}
                              onClick={() =>
                                run(async () => {
                                  await rejectPaymentRequest(
                                    r.id,
                                    "Rejected as duplicate of another open/approved request."
                                  );
                                  return "Rejected as duplicate.";
                                })
                              }
                            >
                              Reject as Duplicate
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pending}
                            onClick={() =>
                              run(async () => {
                                const res = await approvePaymentRequest(r.id, {
                                  forceDespiteDuplicate: true,
                                });
                                setLaunch({
                                  code: res.code,
                                  email: res.email,
                                  organizationName: r.organization_name,
                                  programName: r.program_name,
                                  adminName: r.admin_name,
                                  emailSent: res.emailSent,
                                  emailError: res.emailError,
                                  emailSkipped: res.emailSkipped,
                                });
                                return `Approved anyway (duplicate override) for ${res.email}.`;
                              })
                            }
                          >
                            Approve Anyway
                          </Button>
                          {primaryAccount &&
                          primaryAccount.status === "active" ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-amber-900"
                              disabled={pending}
                              onClick={() =>
                                run(async () => {
                                  await adminSetPaymentAccountStatus(
                                    primaryAccount.id,
                                    "cancelled"
                                  );
                                  return `Cancelled existing account “${primaryAccount.organization_name}”. You can approve this request after refresh if still needed.`;
                                })
                              }
                            >
                              Cancel Existing Account
                            </Button>
                          ) : null}
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={pending}
                        onClick={() =>
                          run(async () => {
                            await rejectPaymentRequest(r.id, "");
                            return "Rejected.";
                          })
                        }
                      >
                        Reject
                      </Button>
                    </>
                  ) : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {requests.length === 0 ? (
        <p className="text-sm text-slate-500">No payment-collection requests.</p>
      ) : null}

      <Dialog
        open={!!viewOpen}
        onOpenChange={(open) => {
          if (!open) setViewOpen(null);
        }}
      >
        <DialogContent className="max-h-[min(85vh,720px)] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Registration form</DialogTitle>
            <DialogDescription>
              Full submitted details
              {viewOpen ? ` — ${viewOpen.organization_name}` : ""}. Use this to
              confirm the organization and contact are legitimate before
              approving.
            </DialogDescription>
          </DialogHeader>
          {viewOpen ? (
            <dl className="space-y-3 text-sm text-slate-800">
              <Detail label="Request type">{requestKindLabel(viewOpen)}</Detail>
              <Detail label="Organization name">
                {viewOpen.organization_name}
              </Detail>
              <Detail label="District or legal entity">
                {dash(viewOpen.school_district)}
              </Detail>
              <Detail label="Program">{dash(viewOpen.program_name)}</Detail>
              <Detail label="Address">{formatPaymentAddress(viewOpen)}</Detail>
              <Detail label="Street">{dash(viewOpen.school_street)}</Detail>
              <Detail label="City">{dash(viewOpen.school_city)}</Detail>
              <Detail label="State">{dash(viewOpen.school_state)}</Detail>
              <Detail label="ZIP">{dash(viewOpen.school_zip)}</Detail>
              <Detail label="Contact name">{contactName(viewOpen)}</Detail>
              <Detail label="Title / role">{dash(viewOpen.signer_title)}</Detail>
              <Detail label="Email">{viewOpen.admin_email}</Detail>
              <Detail label="Phone">{dash(viewOpen.admin_phone)}</Detail>
              <Detail label="Typed legal name (signature)">
                {dash(viewOpen.signer_name)}
              </Detail>
              <Detail label="Sales tax acknowledgment">
                {viewOpen.sales_tax_org_acknowledged === true
                  ? "Yes — organization is responsible for any sales tax"
                  : viewOpen.sales_tax_org_acknowledged === false
                    ? "No"
                    : "—"}
              </Detail>
              <Detail label="Organization Agreement">
                {viewOpen.payment_agreement_id
                  ? `Signed${
                      viewOpen.agreement_version
                        ? ` · version ${viewOpen.agreement_version}`
                        : ""
                    }${
                      viewOpen.agreement_signed_at
                        ? ` · ${formatDisplayDateTime(viewOpen.agreement_signed_at)}`
                        : ""
                    }`
                  : "No signed agreement linked"}
              </Detail>
              {viewOpen.agreement_signer_email ? (
                <Detail label="Agreement signer email">
                  {viewOpen.agreement_signer_email}
                </Detail>
              ) : null}
              <Detail label="Notes">{dash(viewOpen.notes)}</Detail>
              <Detail label="Status">{viewOpen.status}</Detail>
              <Detail label="Submitted">
                {formatDisplayDateTime(viewOpen.created_at)}
              </Detail>
            </dl>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewOpen(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!launch} onOpenChange={() => setLaunch(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Payment Collection code generated</DialogTitle>
            <DialogDescription>
              {launch?.emailSent
                ? `Email sent to ${launch.email} from no-reply@hearthustlefund.com. You can still copy the draft below.`
                : launch?.emailSkipped
                  ? "Automatic email is not configured (RESEND_API_KEY). Copy the draft below and send it yourself."
                  : launch?.emailError
                    ? `Automatic email failed: ${launch.emailError}. Copy the draft below and send it yourself.`
                    : "Copy the email below if you need a backup."}
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-md bg-slate-100 p-4 text-center font-mono text-lg">
            {launch?.code}
          </p>
          <p className="text-xs text-slate-600">
            Assigned Email:{" "}
            <span className="font-medium text-slate-800">
              {launch?.email ?? "—"}
            </span>
          </p>
          <Textarea
            readOnly
            value={
              launch
                ? formatPaymentLaunchEmailDraft({
                    code: launch.code,
                    email: launch.email,
                    organizationName: launch.organizationName,
                    programName: launch.programName,
                    adminName: launch.adminName,
                  })
                : ""
            }
            rows={16}
            className="text-xs leading-relaxed"
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() =>
                launch && void navigator.clipboard.writeText(launch.code)
              }
            >
              Copy code only
            </Button>
            <Button
              onClick={() =>
                launch &&
                void navigator.clipboard.writeText(
                  formatPaymentLaunchEmailDraft({
                    code: launch.code,
                    email: launch.email,
                    organizationName: launch.organizationName,
                    programName: launch.programName,
                    adminName: launch.adminName,
                  })
                )
              }
            >
              Copy full email
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
