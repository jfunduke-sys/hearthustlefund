"use client";

import { useState, useTransition } from "react";
import {
  approvePaymentRequest,
  rejectPaymentRequest,
} from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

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

export function PaymentRequestsAdmin({
  requests,
}: {
  requests: PaymentRequestRow[];
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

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
        Illinois fundraising FSA. Approving issues a PP- code for the contact
        email.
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
                          return `Code ${res.code} for ${res.email}. They activate at /org/activate.`;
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
    </div>
  );
}
