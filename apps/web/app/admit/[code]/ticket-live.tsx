"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { EVENT_EXPIRED_NOTE, formatAdmitCodeDisplay } from "@heart-and-hustle/shared";
import { AppStoreLinks } from "@/components/app-store-links";
import { RememberedSaveTicketCard } from "@/components/save-ticket-card";

type TicketLiveState = {
  status: string;
  eventEnded: boolean;
  holderName: string;
  campaignTitle: string;
  organizationName: string;
  lightShowEnabled: boolean;
  lightShowJoinCode: string | null;
};

export default function TicketLive({
  admitCode,
  qrSrc,
  eventDateLabel,
  initial,
}: {
  admitCode: string;
  qrSrc: string;
  eventDateLabel: string | null;
  initial: TicketLiveState;
}) {
  const [ticket, setTicket] = useState(initial);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(
          `/api/public/event-ticket/${encodeURIComponent(admitCode)}`,
          { cache: "no-store" }
        );
        const data = (await res.json().catch(() => ({}))) as Partial<TicketLiveState>;
        if (!res.ok || cancelled || typeof data.status !== "string") return;
        setTicket({
          status: data.status,
          eventEnded: data.eventEnded === true,
          holderName: data.holderName || initial.holderName,
          campaignTitle: data.campaignTitle || initial.campaignTitle,
          organizationName: data.organizationName || initial.organizationName,
          lightShowEnabled: data.lightShowEnabled === true,
          lightShowJoinCode:
            data.lightShowEnabled === true && data.lightShowJoinCode
              ? data.lightShowJoinCode
              : null,
        });
      } catch {
        /* keep the last ticket state */
      }
    };
    const poll = window.setInterval(() => {
      void load();
    }, 2000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [admitCode, initial.campaignTitle, initial.holderName, initial.organizationName]);

  const used = ticket.status === "checked_in";
  const voided = ticket.status === "void";
  const expired = ticket.eventEnded && !used && !voided;
  const showHref = ticket.lightShowJoinCode
    ? `/show/${encodeURIComponent(ticket.lightShowJoinCode)}`
    : null;

  return (
    <main className="mx-auto max-w-lg space-y-5 px-4 py-8 text-center">
      <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
        {used ? "Checked in" : expired ? "Expired ticket" : "Event ticket — show this at the door"}
      </p>
      <h1 className="text-2xl font-extrabold text-hh-dark">{ticket.campaignTitle}</h1>
      <p className="text-slate-600">{ticket.organizationName}</p>
      <p className="text-lg font-semibold text-hh-dark">{ticket.holderName}</p>
      {eventDateLabel ? <p className="font-medium text-slate-700">{eventDateLabel}</p> : null}

      {used ? (
        <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
          {ticket.eventEnded ? "This ticket has already been scanned." : "You are checked in. Keep this page open."}
        </p>
      ) : expired ? (
        <p className="rounded-lg bg-slate-200 px-4 py-3 text-sm font-semibold text-slate-700">{EVENT_EXPIRED_NOTE}</p>
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={qrSrc}
            alt="Admit QR code"
            className="mx-auto h-56 w-56 rounded-xl border bg-white p-3"
          />
          <p className="font-mono text-2xl font-bold tracking-wider text-hh-dark">
            {formatAdmitCodeDisplay(admitCode)}
          </p>
          <p
            className={`rounded-lg px-4 py-3 text-sm font-semibold ${
              voided ? "bg-red-50 text-red-800" : "bg-emerald-50 text-emerald-800"
            }`}
          >
            {voided
              ? "This ticket is no longer valid."
              : "Ready to scan. This code works once."}
          </p>
          <p className="text-xs text-slate-500">
            Door staff will scan this code with a camera or barcode scanner.
          </p>
        </>
      )}

      {showHref && !voided ? (
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-sm text-slate-600">
            {used
              ? "Join the flashlight show now and keep that page open for every sequence."
              : "You can join the flashlight show now, or after you are checked in. Keep that page open for every sequence."}
          </p>
          <Link
            href={showHref}
            className="inline-flex w-full items-center justify-center rounded-md bg-hh-primary px-4 py-3 text-sm font-semibold text-white"
          >
            Join the flashlight show
          </Link>
        </div>
      ) : null}

      {ticket.eventEnded ? null : <RememberedSaveTicketCard admitCode={admitCode} />}
      <AppStoreLinks description="Download the app to keep this ticket with your events, payments, and fundraising in one place." />
    </main>
  );
}
