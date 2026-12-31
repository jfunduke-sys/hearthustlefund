"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FREE_STUDENT_PASS_NAME, formatStudentPassCode, linkedPersonLabel, studentPassClaimPath } from "@heart-and-hustle/shared";
import type { EventPassDashboard, OrganizerPass } from "@/lib/event-pass-dashboard";
import { refundProgramPayment } from "@/app/actions/payment-campaigns";
import { CopyQrButton } from "@/components/copy-qr-button";
import { OutsideGuestBadges } from "@/components/event-pass-cards";
import { EMPTY_GUEST, GuestDetailsFields, type GuestDraft } from "@/components/guest-details-fields";
import { InfoTip } from "@/components/ui/info-tip";
import { Button } from "@/components/ui/button";
import { CollapsibleSection } from "./collapsible-section";

export const DOUBLE_REFUND_CONFIRM =
  "Refund this double ticket? The full amount charged will be returned to the payer and both passes will be voided.";

export function usePassAction(campaignId: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function exec(fn: () => Promise<string>) {
    setBusy(true);
    setNote(null);
    try {
      setNote({ ok: true, text: await fn() });
      router.refresh();
      return true;
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "Something went wrong." });
      return false;
    } finally {
      setBusy(false);
    }
  }
  const send = (body: Record<string, unknown>) =>
    exec(async () => {
      const res = await fetch("/api/org/event-passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId, ...body }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      return data.message ?? "Saved.";
    });
  return { busy, note, send, exec };
}

type PassAction = ReturnType<typeof usePassAction>;

export function PassActionNote({ action }: { action: PassAction }) {
  if (!action.note) return null;
  return (
    <p role="status" className={`mt-3 text-sm ${action.note.ok ? "text-emerald-700" : "text-red-600"}`}>
      {action.note.text}
    </p>
  );
}

export function pendingGuests(d: EventPassDashboard | null | undefined): OrganizerPass[] {
  return (d?.passes ?? []).filter((p) => p.status === "issued" && p.approvalStatus === "pending");
}

export function PassHolderInfo({ pass }: { pass: OrganizerPass }) {
  const linked = linkedPersonLabel(pass.kind, pass.linkedName);
  return (
    <div className="mt-1 space-y-1 text-xs text-slate-600">
      {linked ? <p className="font-medium text-slate-700">{linked}</p> : null}
      {pass.outsideGuest ? (
        <>
          <OutsideGuestBadges pass={pass} />
          <p>School: {pass.school}</p>
        </>
      ) : null}
      {pass.decidedAt && pass.approvalStatus !== "pending" ? (
        <p>
          {pass.approvalStatus === "approved" ? "Approved" : "Declined"} by {pass.decidedBy || "an organizer"} on{" "}
          <span suppressHydrationWarning>{new Date(pass.decidedAt).toLocaleString()}</span>
        </p>
      ) : null}
    </div>
  );
}

export function passTypeLabel(pass: OrganizerPass): string {
  if (pass.kind === "student") return FREE_STUDENT_PASS_NAME;
  return pass.kind === "double_guest" ? "Double · Guest" : "Double";
}

function DecisionButtons({ pass, action }: { pass: OrganizerPass; action: PassAction }) {
  return (
    <>
      <Button type="button" size="sm" className="bg-emerald-700 text-white hover:bg-emerald-800" disabled={action.busy}
        onClick={() => void action.send({ action: "decide", ticketId: pass.ticketId, decision: "approved" })}>
        Approve
      </Button>
      <Button type="button" size="sm" variant="secondary" disabled={action.busy}
        onClick={() => {
          if (window.confirm(`Decline ${pass.holderName}? Their pass stays locked and no refund is issued.`)) {
            void action.send({ action: "decide", ticketId: pass.ticketId, decision: "declined" });
          }
        }}>
        Decline
      </Button>
    </>
  );
}

export function PendingGuestApprovals({ dashboard, campaignId }: { dashboard: EventPassDashboard; campaignId: string }) {
  const action = usePassAction(campaignId);
  const pending = pendingGuests(dashboard);
  // Stays up after the last decision so the organizer sees the confirmation.
  if (pending.length === 0 && !action.note && !action.busy) return null;
  return (
    <section id="pending-guest-approvals" className="rounded-xl border border-amber-300 bg-white p-5">
      <h2 className="font-semibold text-hh-dark">Pending Guest Approvals ({pending.length})</h2>
      <p className="mt-1 text-sm text-slate-600">
        Guests from another school cannot use their pass until you approve them. We email the buyer your decision.
      </p>
      <PassActionNote action={action} />
      {pending.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">No guests are waiting for approval.</p>
      ) : (
        <ul className="mt-3 divide-y">
          {pending.map((p) => (
            <li key={p.ticketId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-medium text-hh-dark">{p.holderName}</p>
                <PassHolderInfo pass={p} />
              </div>
              <div className="flex gap-2"><DecisionButtons pass={p} action={action} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PassRowActions({
  pass,
  action,
  refund,
}: {
  pass: OrganizerPass;
  action: PassAction;
  refund?: { paymentAccountId: string; campaignId: string; paymentId: string } | null;
}) {
  const [draft, setDraft] = useState<GuestDraft | null>(null);
  const btn = "text-hh-primary underline disabled:opacity-50";

  if (pass.kind === "student") {
    return (
      <button type="button" className="text-red-700 underline disabled:opacity-50" disabled={action.busy}
        onClick={() => {
          if (window.confirm(`Revoke the Free Student Pass for ${pass.holderName}? This cannot be undone.`)) {
            void action.send({ action: "revoke", ticketId: pass.ticketId });
          }
        }}>
        Revoke
      </button>
    );
  }
  if (pass.kind !== "double_guest" || pass.status !== "issued") return null;
  const declined = pass.approvalStatus === "declined";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {pass.approvalStatus === "pending" ? <DecisionButtons pass={pass} action={action} /> : null}
        <button type="button" className={btn} disabled={action.busy}
          onClick={() =>
            setDraft(
              draft
                ? null
                : declined
                  ? EMPTY_GUEST
                  : { firstName: pass.guestFirstName, lastName: pass.guestLastName, outsideSchool: pass.outsideGuest, school: pass.school ?? "" }
            )
          }>
          {declined ? "Replace guest" : "Edit guest"}
        </button>
        {declined && refund ? (
          <button type="button" className={btn} disabled={action.busy}
            onClick={() => {
              if (!window.confirm(DOUBLE_REFUND_CONFIRM)) return;
              void action.exec(async () => {
                await refundProgramPayment(refund);
                return "Refund issued. Both passes are void.";
              });
            }}>
            Refund
          </button>
        ) : null}
      </div>
      {draft ? (
        <form className="min-w-[16rem] space-y-3 rounded-lg border bg-slate-50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void action.send({ action: "edit_guest", ticketId: pass.ticketId, guest: draft }).then((ok) => {
              if (ok) setDraft(null);
            });
          }}>
          <GuestDetailsFields idPrefix={`edit-${pass.ticketId}`} value={draft} onChange={setDraft}
            outsideLabel="Guest is from another school"
            outsideHint="Saving starts a new approval. The pass stays locked until it is approved." />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={action.busy} className="bg-hh-primary text-white">Save guest</Button>
            <Button type="button" size="sm" variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

export function StudentPassPanel({
  dashboard,
  campaignId,
  appBase,
  eventTitle,
  isAdmin,
}: {
  dashboard: EventPassDashboard;
  campaignId: string;
  appBase: string;
  eventTitle: string;
  isAdmin: boolean;
}) {
  const action = usePassAction(campaignId);
  const [copied, setCopied] = useState<string | null>(null);
  const [large, setLarge] = useState(false);
  const { studentCode, studentCounts, settings } = dashboard;
  const url = studentCode
    ? `${appBase || (typeof window !== "undefined" ? window.location.origin : "")}${studentPassClaimPath(studentCode)}`
    : "";
  const qrSrc = `/api/qr?url=${encodeURIComponent(url)}`;
  const code = studentCode ? formatStudentPassCode(studentCode) : "";

  async function copy(label: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  }
  async function share() {
    if (!navigator.share) return copy("link", url);
    try {
      await navigator.share({ title: eventTitle, text: `Claim your Free Student Pass for ${eventTitle}. Code: ${code}`, url });
    } catch {
      /* dismissed */
    }
  }

  const stats: Array<[string, string | number]> = [
    ["Claimed", studentCounts.claimed],
    ["Checked in", studentCounts.checkedIn],
    ["Limit", settings.studentCap ?? "No limit"],
  ];
  if (studentCounts.revoked) stats.push(["Revoked", studentCounts.revoked]);

  return (
    <CollapsibleSection
      title={FREE_STUDENT_PASS_NAME}
      className="border-violet-200"
      summary={`${studentCounts.claimed}${settings.studentCap != null ? ` of ${settings.studentCap}` : ""} claimed${studentCode ? "" : " · Claims off"}`}
    >
      <p className="text-sm text-slate-600">
        {studentCode
          ? "Share this private code only with students. Each student signs in to claim one pass, and staff check their student ID at the door."
          : "New claims are off. Passes already claimed still work."}
      </p>
      <dl className="mt-3 flex flex-wrap gap-6">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs uppercase text-slate-500">{label}</dt>
            <dd className="text-lg font-bold tabular-nums text-hh-dark">{value}</dd>
          </div>
        ))}
      </dl>
      <PassActionNote action={action} />
      {studentCode ? (
        <div className="mt-4 space-y-3">
          <p className="font-mono text-2xl font-bold tracking-wider text-violet-800">{code}</p>
          <p className="break-all text-sm text-slate-700" suppressHydrationWarning>{url}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => void copy("code", code)}>
              {copied === "code" ? "Copied" : "Copy code"}
            </Button>
            <Button type="button" variant="secondary" onClick={() => void copy("link", url)}>
              {copied === "link" ? "Copied" : "Copy link"}
            </Button>
            <Button type="button" variant="secondary" onClick={() => void share()}>Share</Button>
            {isAdmin ? (
              <Button type="button" variant="secondary" disabled={action.busy}
                onClick={() => {
                  if (window.confirm("Reset this code? The current code, link, and QR code stop working right away. Passes already claimed stay valid.")) {
                    void action.send({ action: "reset_code" });
                  }
                }}>
                Reset code
              </Button>
            ) : null}
            {isAdmin && studentCode ? (
              <InfoTip text="Makes a new code. The old code, link, and QR code stop working. Passes already claimed stay valid." className="self-center" />
            ) : null}
          </div>
          <div className="flex flex-wrap items-start gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrSrc} alt="QR code for the Free Student Pass link" width={200} height={200}
              className="rounded-lg border border-slate-200 bg-white" />
            <div className="flex flex-col items-start gap-2 text-sm">
              <Button type="button" variant="secondary" onClick={() => setLarge(true)}>Display QR code</Button>
              <CopyQrButton qrSrc={qrSrc} />
              <a href={qrSrc} download="free-student-pass-qr.png" className="text-hh-primary underline">Download PNG</a>
            </div>
          </div>
          {large ? (
            <div role="dialog" aria-modal="true" aria-label="Free Student Pass QR code"
              className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-white p-6 text-center"
              onKeyDown={(e) => e.key === "Escape" && setLarge(false)}>
              <p className="text-2xl font-black tracking-widest text-violet-800">FREE STUDENT PASS</p>
              <p className="text-xl font-semibold text-hh-dark">{eventTitle}</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qrSrc} alt="Large QR code for the Free Student Pass link" className="aspect-square w-full max-w-[min(60vh,480px)]" />
              <p className="font-mono text-3xl font-bold tracking-wider">{code}</p>
              <Button type="button" variant="secondary" autoFocus onClick={() => setLarge(false)}>Close</Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </CollapsibleSection>
  );
}
