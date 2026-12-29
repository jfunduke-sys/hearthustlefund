"use client";

import { isMyEvent } from "@/lib/my-app-client";
import { MembershipCard } from "../membership-card";
import { EmptyState, EnterCodeLink, PageHeading, useMyData } from "../shell";

export default function MyPaymentsPage() {
  const rows = useMyData().memberships.filter((m) => !isMyEvent(m));
  return (
    <>
      <PageHeading title="My Payments" lede="Share your personal pay link or QR. Event tickets are in My Events." />
      {rows.length ? (
        <>
          {rows.map((m) => <MembershipCard key={m.participantId} m={m} />)}
          <EnterCodeLink />
        </>
      ) : (
        <EmptyState>No payment campaigns yet.</EmptyState>
      )}
    </>
  );
}
