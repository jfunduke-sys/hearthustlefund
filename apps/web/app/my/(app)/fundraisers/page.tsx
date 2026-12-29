"use client";

import Link from "next/link";
import { AppStoreLinks } from "@/components/app-store-links";
import { Button } from "@/components/ui/button";
import { CopyShare, PageHeading, useMyData } from "../shell";

export default function MyFundraisersPage() {
  const { fundraisers } = useMyData();
  return (
    <>
      <PageHeading title="My Fundraisers" lede="Share your donation link from here." />
      {fundraisers.length === 0 ? (
        <p className="rounded-2xl border bg-white p-8 text-center text-slate-600">No fundraisers yet.</p>
      ) : (
        fundraisers.map((f) => {
          const logo = f.teamLogoUrl || f.schoolLogoUrl;
          const path = f.donateToken ? `/donate/${encodeURIComponent(f.donateToken)}` : null;
          const url = path ? `${window.location.origin}${path}` : "";
          return (
            <section key={f.athleteId} className="space-y-3 rounded-2xl border bg-white p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-hh-dark">{f.teamName}</h2>
                  <p className="text-sm text-slate-600">{f.schoolName}</p>
                  <p className="mt-1 text-sm font-medium text-slate-800">{f.fullName}</p>
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {logo ? <img src={logo} alt="" className="h-14 w-14 rounded-lg object-contain" /> : null}
              </div>
              {path ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button asChild><Link href={path}>View donation page</Link></Button>
                  <CopyShare title={f.teamName} copyValue={url} copyLabel="Copy Link" shareUrl={url}
                    shareText={`Support ${f.fullName} and ${f.teamName}:`} />
                </div>
              ) : null}
            </section>
          );
        })
      )}
      <AppStoreLinks title="Fundraise in the app"
        description="Use the Heart & Hustle app to join a fundraiser, track progress, send messages, and manage teams." />
    </>
  );
}
