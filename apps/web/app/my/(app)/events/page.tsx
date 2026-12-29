"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MY_EVENTS_LEDE, groupMyEvents } from "@heart-and-hustle/shared";
import { isMyEvent } from "@/lib/my-app-client";
import { CollapsibleEventCard } from "../membership-card";
import { EmptyState, EnterCodeLink, PageHeading, useMyData } from "../shell";

function SavedNote() {
  if (!useSearchParams().get("saved")) return null;
  return (
    <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
      Your ticket is saved. Sign in anytime at {window.location.host}/my to find it again.
    </p>
  );
}

export default function MyEventsPage() {
  const { memberships, refreshMemberships } = useMyData();
  const [openIds, setOpenIds] = useState<string[]>([]);
  const toggle = (id: string) => setOpenIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const events = memberships.filter(isMyEvent);
  const sections = groupMyEvents(events);
  const waiting = events.some((m) => m.ticketStatus === "issued" && !m.eventEnded);

  useEffect(() => {
    if (!waiting) return;
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshMemberships();
    }, 10000);
    return () => window.clearInterval(poll);
  }, [waiting, refreshMemberships]);

  return (
    <>
      <PageHeading title="My Events" lede={MY_EVENTS_LEDE} />
      <Suspense><SavedNote /></Suspense>
      {events.length ? (
        <>
          {sections[0]?.key !== "active" ? <p className="py-4 text-center text-slate-600">No upcoming tickets.</p> : null}
          {sections.map((s) => (
            <section key={s.key} className="space-y-4" aria-label={s.title ?? "Upcoming tickets"}>
              {s.title ? (
                <div className="pt-4">
                  <h2 className="text-xl font-extrabold text-hh-dark">{s.title}</h2>
                  <p className="text-sm text-slate-600">{s.note}</p>
                </div>
              ) : null}
              {s.items.map((m) => (
                <CollapsibleEventCard key={m.participantId} m={m} open={openIds.includes(m.participantId)} onToggle={() => toggle(m.participantId)} />
              ))}
            </section>
          ))}
          <EnterCodeLink />
        </>
      ) : (
        <EmptyState>No event tickets yet.</EmptyState>
      )}
    </>
  );
}
