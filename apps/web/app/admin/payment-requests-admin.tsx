"use client";

import { useState, useTransition } from "react";
import {
  approvePaymentRequest,
  rejectPaymentRequest,
} from "@/app/actions/admin";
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
  program_name: string | null;
  admin_name: string;
  admin_email: string;
  status: string;
  created_at: string;
};

type LaunchPayload = {
  code: string;
  email: string;
  organizationName: string;
  programName: string | null;
  adminName: string;
};

function buildPaymentLaunchEmail(payload: LaunchPayload) {
  const appName = "Heart & Hustle";
  const webBase =
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "") ||
    "[your live website URL]";
  const loginUrl = `${webBase}/coach/login?next=/org/activate`;
  const activateUrl = `${webBase}/org/activate`;
  const paymentsUrl = `${webBase}/org/payments`;
  const programLine = payload.programName?.trim()
    ? `Program: ${payload.programName.trim()}\n`
    : "";

  return `Subject: ${appName} — your payment collection account is approved

Hello${payload.adminName ? ` ${payload.adminName.split(" ")[0]}` : ""},

Your payment collection account is approved.

Organization: ${payload.organizationName}
${programLine}Setup code: ${payload.code}
(Use with this email only: ${payload.email})

This is for invoices, dues, and payment requests — not charitable fundraising.

What to do next

1) Sign in
${loginUrl}
Use the email above. If you are new, create your password from Organizer login.

2) Activate your payment account
${activateUrl}
Enter the setup code above. You become the account admin.

3) Connect Stripe (required for payouts)
Open ${paymentsUrl} → Connect Stripe → finish onboarding → Refresh status.

4) Create a payment campaign
Example: field trip, team dues, banquet. No end date is required.

5) Create pay links and share QR / flyer
Parents or payers open the link and pay. Card fee is 3.9% + $0.30 (ACH 1%). This is not a donation.

6) Invite co-organizers (optional)
From the payments dashboard, invite teachers or coaches by email. They can create campaigns and links. Only the account admin can Connect Stripe, payout, or close campaigns.

7) Payout
When you are ready, click Payout on a campaign. Only that campaign’s current net balance is transferred to your connected Stripe account — not other campaigns, and not fundraising donations.

Questions? Reply to this email.

Links
Activate: ${activateUrl}
Payments dashboard: ${paymentsUrl}
`;
}

export function PaymentRequestsAdmin({
  requests,
}: {
  requests: PaymentRequestRow[];
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [launch, setLaunch] = useState<LaunchPayload | null>(null);

  const open = requests.filter((r) => r.status === "pending");
  const rest = requests.filter((r) => r.status !== "pending");

  function run(fn: () => Promise<string>) {
    setErr(null);
    setMsg(null);
    start(async () => {
      try {
        setMsg(await fn());
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Failed");
      }
    });
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Payment collection requests use the commercial agreement, not the
        Illinois fundraising FSA. Approving issues a PP- code. The platform does
        not send email automatically — copy the launch email and send it to the
        contact (same workflow as fundraiser approvals).
      </p>
      {err ? <p className="text-sm text-red-600">{err}</p> : null}
      {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}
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
          {[...open, ...rest].map((r) => (
            <tr key={r.id} className="border-t">
              <td className="py-2">
                <p className="font-medium">{r.organization_name}</p>
                <p className="text-xs text-slate-500">
                  {r.program_name || r.school_district}
                </p>
              </td>
              <td className="py-2">
                {r.admin_name}
                <br />
                <span className="text-xs">{r.admin_email}</span>
              </td>
              <td className="py-2">
                <Badge variant={r.status === "approved" ? "approved" : "pending"}>
                  {r.status}
                </Badge>
              </td>
              <td className="py-2">
                {r.status === "pending" ? (
                  <div className="flex gap-2">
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
                          });
                          return `Approved. Copy the launch email and send it to ${res.email}.`;
                        })
                      }
                    >
                      Approve + code
                    </Button>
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
                  </div>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {requests.length === 0 ? (
        <p className="text-sm text-slate-500">No payment-collection requests.</p>
      ) : null}

      <Dialog open={!!launch} onOpenChange={() => setLaunch(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Payment collection code generated</DialogTitle>
            <DialogDescription>
              Copy the email below and send it to the account contact. It covers
              activation, Connect, campaigns, co-organizers, and payout.
            </DialogDescription>
          </DialogHeader>
          <p className="rounded-md bg-slate-100 p-4 text-center font-mono text-lg">
            {launch?.code}
          </p>
          <p className="text-xs text-slate-600">
            Assigned email:{" "}
            <span className="font-medium text-slate-800">
              {launch?.email ?? "—"}
            </span>
          </p>
          <Textarea
            readOnly
            value={launch ? buildPaymentLaunchEmail(launch) : ""}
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
                  buildPaymentLaunchEmail(launch)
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
