"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { isMyEvent } from "@/lib/my-app-client";
import { MembershipCard } from "../membership-card";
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
  const events = memberships.filter(isMyEvent);
  const waiting = events.some((m) => m.ticketStatus === "issued" && !m.passes?.length);

  useEffect(() => {
    if (!waiting) return;
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshMemberships();
    }, 10000);
    return () => window.clearInterval(poll);
  }, [waiting, refreshMemberships]);

  return (
    <>
      <PageHeading title="My Events" lede="Show the admit code at the door. Each code works once." />
      <Suspense><SavedNote /></Suspense>
      {events.length ? (
        <>
          {events.map((m) => <MembershipCard key={m.participantId} m={m} />)}
          <EnterCodeLink />
        </>
      ) : (
        <EmptyState>No event tickets yet.</EmptyState>
      )}
    </>
  );
}
