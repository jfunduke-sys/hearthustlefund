"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ORGANIZER_NAV,
  organizerBackTarget,
  organizerNavStep,
  organizerSection,
  recordOrganizerStep,
  showsOrganizerNav,
} from "@/lib/organizer-nav";
import { confirmUnsavedLeave } from "@/lib/unsaved-changes";

const KEY = "hh-organizer-trail";
const SECTION_EVENT = "hh-organizer-section";
let detail: { path: string; section: string } | null = null;

function readTrail(): string[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved)
      ? saved.filter((s): s is string => typeof s === "string" && showsOrganizerNav(s.split("?")[0]!))
      : [];
  } catch {
    return [];
  }
}

function writeTrail(trail: string[]) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {
    /* Back falls back to the parent page. */
  }
}

export function clearOrganizerTrail() {
  writeTrail([]);
}

/** Tells the menu whether an open campaign page is an event or a payment campaign. */
export function useOrganizerDetailSection(isEvent: boolean) {
  const path = usePathname();
  useEffect(() => {
    detail = { path, section: isEvent ? "/org/events" : "/org/payments" };
    window.dispatchEvent(new Event(SECTION_EVENT));
  }, [isEvent, path]);
}

function Bar({ path, search }: { path: string; search: string }) {
  const router = useRouter();
  const step = organizerNavStep(path, search);
  const [trail, setTrail] = useState<string[]>([]);
  const [detailSection, setDetailSection] = useState<string | null>(null);

  useEffect(() => {
    const next = recordOrganizerStep(readTrail(), step);
    writeTrail(next);
    setTrail(next);
  }, [step]);

  useEffect(() => {
    const sync = () => setDetailSection(detail?.path === path ? detail.section : null);
    sync();
    window.addEventListener(SECTION_EVENT, sync);
    return () => window.removeEventListener(SECTION_EVENT, sync);
  }, [path]);

  const active = organizerSection(path, detailSection);
  const back = organizerBackTarget(trail, step, detailSection);

  return (
    <nav aria-label="Organizer" className="border-b border-slate-200 bg-white print:hidden">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-1 gap-y-1 px-3 py-2 text-sm sm:px-6">
        {back ? (
          <button
            type="button"
            onClick={() => {
              if (!confirmUnsavedLeave()) return;
              // Replace the trail so a fallback destination starts fresh.
              if (trail[trail.length - 2] !== back) writeTrail([back]);
              router.push(back);
            }}
            className="mr-2 rounded-md border border-slate-300 px-3 py-1.5 font-semibold text-slate-800 hover:bg-slate-100"
          >
            ← Back
          </button>
        ) : null}
        {ORGANIZER_NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active === item.href ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 font-medium ${
              active === item.href ? "bg-hh-dark text-white" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

function BarWithSearch({ path }: { path: string }) {
  return <Bar path={path} search={useSearchParams().toString()} />;
}

export function OrganizerNav() {
  const path = usePathname() ?? "";
  const visible = showsOrganizerNav(path);
  useEffect(() => {
    // A new sign-in starts a new history.
    if (path.startsWith("/coach/login")) clearOrganizerTrail();
  }, [path]);
  if (!visible) return null;
  return (
    <Suspense fallback={null}>
      <BarWithSearch path={path} />
    </Suspense>
  );
}
