"use client";

import { useState, useTransition } from "react";
import {
  approvePaymentRequest,
  rejectPaymentRequest,
} from "@/app/actions/admin";
import { formatPaymentLaunchEmailDraft } from "@/lib/organizer-launch-emails";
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
  emailSent?: boolean;
  emailError?: string | null;
  emailSkipped?: boolean;
};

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
        Illinois fundraising FSA. Approving issues a PP- code and emails
        instructions from no-reply@hearthustlefund.com when Resend is configured.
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
            Assigned email:{" "}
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
