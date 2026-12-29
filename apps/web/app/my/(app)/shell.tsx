"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { ANDROID_PLAY_STORE_URL, IOS_APP_STORE_URL } from "@/lib/mobile-store-urls";
import { myApi, type MyFundraiser, type MyMembership } from "@/lib/my-app-client";
import type { ParticipantProfile } from "@/lib/participant-account";

type MyData = {
  memberships: MyMembership[];
  fundraisers: MyFundraiser[];
  profile: ParticipantProfile | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  refreshMemberships: () => Promise<void>;
  setProfile: (p: ParticipantProfile) => void;
};

const Ctx = createContext<MyData | null>(null);
export const useMyData = () => useContext(Ctx)!;

const TABS = [
  { href: "/my", label: "Home" },
  { href: "/my/events", label: "Events" },
  { href: "/my/payments", label: "Payments" },
  { href: "/my/fundraisers", label: "Fundraisers" },
  { href: "/my/account", label: "Account" },
];

function StoreButtons() {
  const cls = "rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-hh-dark hover:bg-slate-100";
  return (
    <div className="flex items-center gap-2" aria-label="Download the app" role="group">
      <span className="text-xs text-slate-500">Get the app</span>
      <a href={IOS_APP_STORE_URL} target="_blank" rel="noreferrer" className={cls}>App Store</a>
      <a href={ANDROID_PLAY_STORE_URL} target="_blank" rel="noreferrer" className={cls}>Google Play</a>
    </div>
  );
}

export function MyAppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [memberships, setMemberships] = useState<MyMembership[]>([]);
  const [fundraisers, setFundraisers] = useState<MyFundraiser[]>([]);
  const [profile, setProfile] = useState<ParticipantProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [m, f, p] = await Promise.all([
        myApi<{ memberships: MyMembership[] }>("/api/mobile/payment-participant"),
        myApi<{ fundraisers: MyFundraiser[] }>("/api/mobile/participant-fundraisers"),
        myApi<{ profile: ParticipantProfile }>("/api/mobile/participant-account"),
      ]);
      setMemberships(m.memberships ?? []);
      setFundraisers(f.fundraisers ?? []);
      setProfile(p.profile);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your account.");
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshMemberships = useCallback(async () => {
    try {
      const m = await myApi<{ memberships: MyMembership[] }>("/api/mobile/payment-participant");
      setMemberships(m.memberships ?? []);
    } catch {
      /* keep the last state */
    }
  }, []);

  useEffect(() => {
    void reload();
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  return (
    <Ctx.Provider value={{ memberships, fundraisers, profile, loading, error, reload, refreshMemberships, setProfile }}>
      <div className="min-h-screen bg-slate-50">
        <header className="border-b bg-white">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
            <Link href="/my" aria-label="Home"><BrandLogo className="h-9 w-auto" /></Link>
            <StoreButtons />
          </div>
          <nav aria-label="My account" className="mx-auto flex max-w-3xl justify-between overflow-x-auto px-2 sm:justify-start sm:gap-2">
            {TABS.map((t) => (
              <Link key={t.href} href={t.href} aria-current={path === t.href ? "page" : undefined}
                className={`whitespace-nowrap border-b-2 px-2 py-2.5 text-[13px] font-semibold sm:px-3 sm:text-sm ${
                  path === t.href ? "border-hh-primary text-hh-primary" : "border-transparent text-slate-600 hover:text-hh-dark"
                }`}>
                {t.label}
              </Link>
            ))}
          </nav>
        </header>
        <main className="mx-auto max-w-3xl space-y-4 px-4 py-6">
          {error ? (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
              {error}
              <Button size="sm" variant="outline" onClick={() => void reload()}>Try again</Button>
            </div>
          ) : null}
          {loading ? <p className="py-10 text-center text-slate-500" role="status">Loading…</p> : children}
        </main>
      </div>
    </Ctx.Provider>
  );
}

export function PageHeading({ title, lede }: { title: string; lede?: string }) {
  return (
    <div>
      <h1 className="text-2xl font-extrabold text-hh-dark">{title}</h1>
      {lede ? <p className="mt-1 text-slate-600">{lede}</p> : null}
    </div>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-4 rounded-2xl border bg-white p-8 text-center">
      <p className="text-slate-600">{children}</p>
      <Button asChild><Link href="/my/join">Enter Code</Link></Button>
    </div>
  );
}

export function EnterCodeLink() {
  return (
    <p className="text-center text-sm">
      <Link href="/my/join" className="font-medium text-hh-primary underline">Enter Code</Link>
    </p>
  );
}

export function CopyShare({ copyValue, copyLabel, shareText, shareUrl, title }: {
  copyValue: string; copyLabel: string; shareText: string; shareUrl: string; title: string;
}) {
  const [note, setNote] = useState<string | null>(null);
  async function copy(value: string, done: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNote(done);
      setTimeout(() => setNote(null), 2000);
    } catch {
      window.prompt("Copy this", value);
    }
  }
  async function share() {
    if (!navigator.share) return copy(shareUrl, "Link copied");
    try {
      await navigator.share({ title, text: shareText, url: shareUrl });
    } catch {
      /* dismissed */
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="secondary" onClick={() => void copy(copyValue, "Copied")}>{copyLabel}</Button>
      <Button type="button" variant="outline" onClick={() => void share()}>Share</Button>
      <span role="status" className="text-sm text-emerald-700">{note}</span>
    </div>
  );
}
