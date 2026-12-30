"use client";

import Link from "next/link";
import { collapsedTicketLabels, formatAdmitCodeDisplay, inactiveTicketCopy, myEventDateParts, myEventSection } from "@heart-and-hustle/shared";
import { EventPassCards } from "@/components/event-pass-cards";
import { Button } from "@/components/ui/button";
import { isMyEvent, localPath, type MyMembership } from "@/lib/my-app-client";
import { CopyShare } from "./shell";

const money = (n: number) => `$${n.toFixed(2)}`;
const qr = (url: string) => `/api/qr?url=${encodeURIComponent(url)}`;

/** A My Events ticket that stays collapsed to its title and date until opened. */
export function CollapsibleEventCard({ m, open, onToggle }: { m: MyMembership; open: boolean; onToggle: () => void }) {
  const past = myEventSection(m) === "past";
  const date = myEventDateParts(m.eventDateLabel);
  const bodyId = `ticket-${m.participantId}`;
  return (
    <section className={`overflow-hidden rounded-2xl border ${past ? "bg-slate-100" : "bg-white"}`}>
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={onToggle}
          className={`flex w-full items-center justify-between gap-3 p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-hh-primary sm:px-5 ${past ? "hover:bg-slate-200/60" : "hover:bg-slate-50"}`}
        >
          <span className="block min-w-0">
            <span className="flex flex-wrap items-center gap-2">
              <span className={`text-lg font-extrabold ${past ? "text-slate-600" : "text-hh-dark"}`}>{m.campaignTitle}</span>
              {(open && !m.passes?.length ? [] : collapsedTicketLabels(m)).map((label) => (
                <span key={label.text} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                  label.tone === "good" ? "bg-emerald-100 text-emerald-900"
                  : label.tone === "wait" ? "bg-amber-100 text-amber-900"
                  : label.tone === "bad" ? "bg-red-100 text-red-900"
                  : label.tone === "info" ? "bg-violet-100 text-violet-900"
                  : "bg-slate-200 text-slate-700"
                }`}>{label.text}</span>
              ))}
            </span>
            {date ? (
              <span className={`mt-1 block text-sm font-semibold ${past ? "text-slate-600" : "text-slate-700"}`}>
                {date.day}
                {date.hours ? <span className="block font-medium text-slate-600 sm:inline"><span className="hidden sm:inline"> · </span>{date.hours}</span> : null}
              </span>
            ) : null}
          </span>
          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
            className={`h-5 w-5 shrink-0 text-hh-primary transition-transform ${open ? "rotate-180" : ""}`}>
            <path d="M5 8l5 5 5-5" />
          </svg>
        </button>
      </h2>
      <div id={bodyId} hidden={!open} className="border-t">
        {open ? <MembershipCard m={m} embedded /> : null}
      </div>
    </section>
  );
}

export function MembershipCard({ m, embedded = false }: { m: MyMembership; embedded?: boolean }) {
  const event = isMyEvent(m);
  const org = [m.organizationName, m.programName].filter(Boolean).join(" · ");
  const payHref = m.token ? `/pay/${encodeURIComponent(m.token)}` : null;
  const past = event && myEventSection(m) === "past";
  const card = embedded ? "space-y-3 p-4 sm:p-5" : `space-y-3 rounded-2xl border p-4 sm:p-5 ${past ? "bg-slate-100" : "bg-white"}`;
  const Wrap = embedded ? "div" : "section";
  const heading = (
    <div className="min-w-0">
      {embedded ? null : <h2 className={`text-lg font-extrabold ${past ? "text-slate-600" : "text-hh-dark"}`}>{m.campaignTitle}</h2>}
      <p className="text-sm text-slate-600">{org}</p>
      {!m.passes?.length ? <p className="mt-1 text-sm font-medium text-slate-800">{m.fullName}</p> : null}
      {m.eventDateLabel && !embedded ? <p className="mt-1 text-sm font-semibold text-slate-700">{m.eventDateLabel}</p> : null}
    </div>
  );

  if (m.passes?.length) {
    const passes = m.passes.map((p) => ({
      ...p,
      passPath: localPath(p.passPath) ?? p.passPath,
      qrSrc: localPath(p.qrSrc),
      lightShowPath: localPath(p.lightShowPath),
    }));
    return (
      <Wrap className={card}>
        {heading}
        {m.amountDue > 0 ? (
          <p className="font-semibold tabular-nums text-hh-dark">
            {money(m.amountDue)}{passes.length > 1 ? " · Double ticket" : ""}
          </p>
        ) : null}
        <div className="mx-auto max-w-md">
          <EventPassCards initial={{ campaignTitle: m.campaignTitle, organizationName: m.organizationName, eventEnded: m.eventEnded, passes }} />
        </div>
      </Wrap>
    );
  }

  const ready = m.paid || (event && m.amountDue === 0 && Boolean(m.admitCode));
  const hasTicket = ready && Boolean(m.admitCode && m.admitUrl);
  const inactive = event ? inactiveTicketCopy(m.ticketStatus, m.eventEnded) : null;
  const showTicket = hasTicket && !inactive;
  const used = m.ticketStatus === "checked_in";
  const voided = m.ticketStatus === "void";
  const badge = inactive ? inactive.badge : event
    ? ready ? (m.complimentary || m.amountDue === 0 ? "Ready" : "Paid") : "Unpaid"
    : m.paid ? (m.amountDue === 0 ? "Claimed" : "Paid") : "Unpaid";
  const amount = m.complimentary ? "Comp ticket" : m.amountDue === 0 ? "Free" : money(m.amountDue);
  const code = m.admitCode ? formatAdmitCodeDisplay(m.admitCode) : "";

  return (
    <Wrap className={card}>
      <div className="flex items-start justify-between gap-3">
        {heading}
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
          inactive ? "bg-slate-200 text-slate-700" : ready ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"
        }`}>{badge}</span>
      </div>
      <p className="font-semibold tabular-nums text-hh-dark">
        {amount}{m.amountPaid > 0 && !m.paid ? ` · ${money(m.amountPaid)} received` : ""}
      </p>

      {inactive ? (
        <p className="text-sm font-semibold text-slate-600">{inactive.note}</p>
      ) : showTicket ? (
        <div className="space-y-2 text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">Admit code · scan once</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr(m.admitUrl!)} alt={`Admit QR code for ${m.fullName}`} className="mx-auto h-52 w-52 rounded-xl border bg-white p-2" />
          <p className="font-mono text-2xl font-bold tracking-wider text-hh-dark">{code}</p>
          <p className="text-sm font-semibold text-emerald-800">Ready to scan at the door.</p>
        </div>
      ) : event ? (
        <p className="text-sm text-slate-600">Pay for this ticket to receive the admit code.</p>
      ) : m.payUrl ? (
        <div className="space-y-2 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr(m.payUrl)} alt="Payment QR code" className="mx-auto h-44 w-44 rounded-xl border bg-white p-2" />
          <p className="break-all text-xs text-slate-500">{m.payUrl}</p>
        </div>
      ) : null}

      {event && hasTicket && !voided && !m.eventEnded && m.lightShowJoinCode ? (
        <div className="space-y-2 rounded-xl bg-slate-100 p-3">
          <p className="text-sm text-slate-700">
            {used
              ? "Join the flashlight show now and keep that page open for every sequence."
              : "You can join the flashlight show now, or after you are checked in. Keep that page open for every sequence."}
          </p>
          <Button asChild className="w-full">
            <Link href={`/show/${encodeURIComponent(m.lightShowJoinCode)}`}>Join the flashlight show</Link>
          </Button>
        </div>
      ) : null}

      {inactive ? null : (
      <div className="flex flex-wrap items-center gap-2">
        {showTicket ? (
          <>
            <Button asChild><Link href={`/admit/${encodeURIComponent(m.admitCode!)}`}>Show Ticket</Link></Button>
            <CopyShare title={m.campaignTitle} copyValue={code} copyLabel="Copy Code" shareUrl={m.admitUrl!}
              shareText={`Admit code for ${m.fullName} — ${m.campaignTitle}: ${code}`} />
          </>
        ) : payHref && m.payUrl ? (
          <>
            <Button asChild><Link href={payHref}>{m.paid ? "View Receipt / Pay Page" : "Open Pay Page"}</Link></Button>
            {!event ? (
              <CopyShare title={m.campaignTitle} copyValue={m.payUrl} copyLabel="Copy Link" shareUrl={m.payUrl}
                shareText={`Pay ${money(m.amountDue)} for ${m.fullName} — ${m.campaignTitle} (${m.organizationName}):`} />
            ) : null}
          </>
        ) : null}
      </div>
      )}
    </Wrap>
  );
}
