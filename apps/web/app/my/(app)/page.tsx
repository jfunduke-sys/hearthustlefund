"use client";

import Link from "next/link";
import { myEventsSummary } from "@heart-and-hustle/shared";
import { isMyEvent } from "@/lib/my-app-client";
import { PageHeading, useMyData } from "./shell";

const count = (n: number, one: string, empty: string) => (n === 0 ? empty : `${n} ${one}${n === 1 ? "" : "s"}`);

export default function MyHomePage() {
  const { memberships, fundraisers, profile } = useMyData();
  const events = memberships.filter(isMyEvent).length;
  const cards = [
    { href: "/my/events", title: "My Events", copy: myEventsSummary(memberships.filter(isMyEvent)) ?? "No tickets yet. Enter a code to join." },
    { href: "/my/payments", title: "My Payments", copy: count(memberships.length - events, "campaign", "No payment campaigns yet. Enter a code to join.") },
    { href: "/my/fundraisers", title: "My Fundraisers", copy: count(fundraisers.length, "fundraiser", "No fundraisers yet.") },
  ];
  return (
    <>
      <PageHeading title={`Hi ${profile?.firstName || "there"}`} lede="Enter a new code, or open your events, payments, and fundraisers." />
      <Link href="/my/join" className="block rounded-2xl bg-hh-dark p-5 text-white hover:bg-hh-dark/90">
        <span className="block text-lg font-extrabold">Enter Code</span>
        <span className="mt-1 block text-sm text-slate-300">Join a new event or payment campaign.</span>
      </Link>
      <div className="grid gap-3 sm:grid-cols-3">
        {cards.map((c) => (
          <Link key={c.href} href={c.href} className="rounded-2xl border bg-white p-5 hover:border-slate-400">
            <span className="block text-lg font-extrabold text-hh-dark">{c.title}</span>
            <span className="mt-1 block text-sm text-slate-600">{c.copy}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
