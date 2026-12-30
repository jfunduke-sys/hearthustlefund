"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { startVisiblePoll, ticketPollDelay } from "@/lib/visible-poll";
import {
  EVENT_EXPIRED_NOTE,
  FREE_STUDENT_PASS_LABEL,
  GUEST_APPROVAL_LABEL,
  OUTSIDE_GUEST_BADGE,
  STUDENT_ID_NOTE,
  formatAdmitCodeDisplay,
  groupApprovalMemo,
  linkedPersonLabel,
  type EventPassDetails,
  type GuestApprovalStatus,
  type PublicEventPass,
  type PublicEventPassGroup,
} from "@heart-and-hustle/shared";
import { Button } from "@/components/ui/button";
import { ApprovalMemo } from "@/components/approval-memo";

const APPROVAL_STYLE: Record<GuestApprovalStatus, string> = {
  pending: "bg-amber-100 text-amber-900",
  approved: "bg-emerald-100 text-emerald-900",
  declined: "bg-red-100 text-red-900",
};

export function OutsideGuestBadges({ pass }: { pass: EventPassDetails }) {
  if (!pass.outsideGuest) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-900">
        {OUTSIDE_GUEST_BADGE}
      </span>
      {pass.approvalStatus ? (
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${APPROVAL_STYLE[pass.approvalStatus]}`}>
          {GUEST_APPROVAL_LABEL[pass.approvalStatus]}
        </span>
      ) : null}
    </span>
  );
}

function ShareGuestPass({ pass, eventTitle }: { pass: PublicEventPass; eventTitle: string }) {
  const [copied, setCopied] = useState(false);
  const url = () => `${window.location.origin}${pass.passPath}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this link", url());
    }
  }
  async function share() {
    if (!navigator.share) return copy();
    try {
      await navigator.share({ title: eventTitle, text: `Your pass for ${eventTitle}`, url: url() });
    } catch {
      /* dismissed */
    }
  }
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <Button type="button" variant="secondary" onClick={() => void copy()}>
        {copied ? "Copied" : "Copy guest pass link"}
      </Button>
      <Button type="button" variant="secondary" onClick={() => void share()}>
        Share guest pass
      </Button>
    </div>
  );
}

function PassCard({ pass, eventTitle, canShare, ended }: { pass: PublicEventPass; eventTitle: string; canShare: boolean; ended: boolean }) {
  const student = pass.kind === "student";
  const used = pass.status === "checked_in";
  const voided = pass.status === "void";
  const linked = linkedPersonLabel(pass.kind, pass.linkedName);
  return (
    <section
      aria-label={`Pass for ${pass.holderName}`}
      className={`overflow-hidden rounded-2xl border-2 text-center ${ended ? "bg-slate-50" : "bg-white"} ${student && !ended ? "border-violet-600" : "border-slate-200"}`}
    >
      {student && ended ? (
        <p className="bg-slate-200 px-4 py-2 text-xs font-semibold uppercase tracking-widest text-slate-600">
          {FREE_STUDENT_PASS_LABEL}
        </p>
      ) : student ? (
        <p className="bg-violet-700 px-4 py-3 text-xl font-black tracking-widest text-white">
          {FREE_STUDENT_PASS_LABEL}
        </p>
      ) : (
        <p className="bg-slate-100 px-4 py-2 text-xs font-semibold uppercase tracking-widest text-slate-600">
          Double ticket · {pass.kind === "double_guest" ? "Guest" : "Ticket holder"}
        </p>
      )}
      <div className="space-y-3 p-5">
        <div className="space-y-1">
          <h2 className={`font-bold text-hh-dark ${student ? "text-2xl" : "text-xl"}`}>{pass.holderName}</h2>
          {linked ? <p className="text-sm font-medium text-slate-700">{linked}</p> : null}
          {pass.outsideGuest && !ended ? (
            <>
              <OutsideGuestBadges pass={pass} />
              <p className="text-sm text-slate-600">School: {pass.school}</p>
            </>
          ) : null}
        </div>

        {voided ? (
          <p className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
            {student ? "This pass was revoked." : "This pass is no longer valid."}
          </p>
        ) : ended ? (
          <p className="rounded-lg bg-slate-200 px-4 py-3 text-sm font-semibold text-slate-700">
            {used ? "This ticket has already been scanned." : EVENT_EXPIRED_NOTE}
          </p>
        ) : pass.approvalStatus === "pending" ? (
          <p className="rounded-lg bg-amber-50 px-4 py-4 text-sm text-amber-950">
            <strong className="block">Pass locked: Pending Approval</strong>
            The QR code appears here after the organizer approves this guest.
          </p>
        ) : pass.approvalStatus === "declined" ? (
          <p className="rounded-lg bg-red-50 px-4 py-4 text-sm text-red-900">
            <strong className="block">Pass locked: Declined</strong>
            The organizer did not approve this guest. Contact the organizer to replace the guest or ask
            about a refund.
          </p>
        ) : used ? (
          <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
            Checked in.
          </p>
        ) : pass.qrSrc && pass.admitCode ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pass.qrSrc} alt={`Admit QR code for ${pass.holderName}`}
              className="mx-auto h-52 w-52 rounded-xl border bg-white p-2" />
            <p className="font-mono text-2xl font-bold tracking-wider text-hh-dark">
              {formatAdmitCodeDisplay(pass.admitCode)}
            </p>
            <p className="rounded-lg bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800">
              Ready to scan. This code works once.
            </p>
          </>
        ) : null}

        {student && !voided && !used && !ended ? (
          <p className="rounded-lg bg-violet-50 px-4 py-3 text-sm font-semibold text-violet-900">{STUDENT_ID_NOTE}</p>
        ) : null}

        {pass.lightShowPath ? (
          <Link href={pass.lightShowPath}
            className="inline-flex w-full items-center justify-center rounded-md bg-hh-primary px-4 py-3 text-sm font-semibold text-white">
            Join the flashlight show
          </Link>
        ) : null}

        {canShare && pass.kind === "double_guest" && !voided && !used && !ended ? (
          <ShareGuestPass pass={pass} eventTitle={eventTitle} />
        ) : null}
      </div>
    </section>
  );
}

const passesAwaitingCheckIn = (g: PublicEventPassGroup) =>
  g.eventEnded !== true && g.passes.some((p) => p.status === "issued");

export function EventPassCards({ initial }: { initial: PublicEventPassGroup }) {
  const [group, setGroup] = useState(initial);
  const token = initial.passes[0]?.token;
  const initiallyWaiting = passesAwaitingCheckIn(initial);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    let waiting = initiallyWaiting;
    const load = async () => {
      try {
        const res = await fetch(`/api/public/event-pass/${encodeURIComponent(token)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as PublicEventPassGroup;
        if (!cancelled && Array.isArray(data.passes)) {
          waiting = passesAwaitingCheckIn(data);
          setGroup(data);
        }
      } catch {
        /* keep the last state */
      }
    };
    const stop = startVisiblePoll(load, (ms) => ticketPollDelay(waiting, ms));
    return () => {
      cancelled = true;
      stop();
    };
  }, [initiallyWaiting, token]);

  const memo = groupApprovalMemo(group.passes, group.eventEnded === true);

  return (
    <div className="space-y-4">
      {memo ? <ApprovalMemo memo={memo} /> : null}
      {group.passes.map((pass) => (
        <PassCard key={pass.token} pass={pass} eventTitle={group.campaignTitle} canShare={group.passes.length > 1} ended={group.eventEnded === true} />
      ))}
    </div>
  );
}
