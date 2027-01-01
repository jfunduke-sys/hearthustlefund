"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { BRAND } from "@/lib/brand";
import type { Athlete, Donation, Fundraiser } from "@heart-and-hustle/shared";
import {
  PLATFORM,
  campaignDonationsBlockedMessage,
  campaignOutreachBlockedMessage,
  formatDisplayDate,
  formatDisplayDateTime,
  getCampaignWindowPhase,
  getDefaultDonorPageAboutText,
} from "@heart-and-hustle/shared";
import { UnsavedChangesGuard } from "@/components/unsaved-changes-guard";
import CoachParticipantCard from "./coach-participant-card";
import CoachGroupsSetup, {
  type CoachGroupRow,
} from "./coach-groups-setup";
import {
  updateCoachFundraiserDonorPageAbout,
  updateCoachFundraiserUsesCampaignGroups,
} from "@/app/actions/coach";
import { CoachPayoutCard } from "@/components/coach-payout-card";
import { fundraiserIsClosed } from "@/lib/campaign-archive";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type Props = {
  fundraiser: Fundraiser;
  coachAthlete: Athlete | null;
  coachEmail: string | null;
  coachUsername: string | null;
  athletes: Athlete[];
  /** One page of donations for the table (see pagination props). */
  donations: Donation[];
  /** Sum of all donations on this campaign (not just the current page). */
  campaignTotalRaised: number;
  donationsTotalCount: number;
  donationsPage: number;
  donationsPageSize: number;
  donationsSort: "newest" | "oldest";
  textsByAthlete: Record<string, number>;
  donationsByAthlete: Record<string, number>;
  raisedByAthlete: Record<string, number>;
  groupsSetup: {
    groups: CoachGroupRow[];
    memberGroupByAthleteId: Record<string, string | null>;
    managerUserIdByGroupId: Record<string, string | null>;
  } | null;
  payoutAvailable: number;
};

function coachDashboardDonationsHref(
  page: number,
  sort: "newest" | "oldest"
): string {
  const p = new URLSearchParams();
  if (page > 1) p.set("donationsPage", String(page));
  if (sort === "oldest") p.set("donationsSort", "oldest");
  const q = p.toString();
  return q ? `/coach/dashboard?${q}` : "/coach/dashboard";
}

/** Campaign-level per-athlete target from setup (not athlete-specific overrides). */
function fundraiserImpliedPerAthleteGoal(fr: Fundraiser): number | null {
  const gpa =
    fr.goal_per_athlete != null ? Number(fr.goal_per_athlete) : NaN;
  if (Number.isFinite(gpa) && gpa > 0) return gpa;
  const exp = fr.expected_participants;
  const total = Number(fr.total_goal);
  if (exp != null && exp > 0 && Number.isFinite(total) && total > 0) {
    return total / exp;
  }
  return null;
}

/**
 * Amount we use for "personal goal" and % columns: athlete row if set, else
 * campaign default (goal_per_athlete, else total_goal ÷ expected_participants).
 */
function effectivePersonalGoal(athlete: Athlete, fr: Fundraiser): number | null {
  const pg =
    athlete.personal_goal != null ? Number(athlete.personal_goal) : NaN;
  if (Number.isFinite(pg) && pg > 0) return pg;
  return fundraiserImpliedPerAthleteGoal(fr);
}

function progressMotivation(pct: number): string {
  if (pct >= 100) return "Team goal reached—outstanding work.";
  if (pct >= 75) return "Almost there—finish strong with your team.";
  if (pct >= 50) return "Past halfway—momentum is on your side.";
  if (pct > 0) return "Strong start—keep sharing those links.";
  return "Invite participants and share links to see donations roll in.";
}

const statTones = {
  rose: "border-rose-300/80 bg-gradient-to-br from-rose-100 via-rose-100/90 to-rose-200/70 shadow-md shadow-rose-900/10 ring-1 ring-rose-900/[0.06]",
  amber:
    "border-amber-300/80 bg-gradient-to-br from-amber-100 via-amber-100/90 to-amber-200/65 shadow-md shadow-amber-900/10 ring-1 ring-amber-900/[0.06]",
  sky: "border-sky-300/80 bg-gradient-to-br from-sky-100 via-sky-100/90 to-sky-200/65 shadow-md shadow-sky-900/10 ring-1 ring-sky-900/[0.06]",
  coral:
    "border-red-300/75 bg-gradient-to-br from-red-100 via-rose-100/95 to-orange-100/70 shadow-md shadow-red-900/10 ring-1 ring-red-900/[0.06]",
  violet:
    "border-violet-300/75 bg-gradient-to-br from-violet-100 via-violet-100/90 to-fuchsia-200/55 shadow-md shadow-violet-900/10 ring-1 ring-violet-900/[0.06]",
  emerald:
    "border-emerald-300/75 bg-gradient-to-br from-emerald-100 via-emerald-100/90 to-teal-200/60 shadow-md shadow-emerald-900/10 ring-1 ring-emerald-900/[0.06]",
} as const;

type StatTone = keyof typeof statTones;

const statLabelTones: Record<
  StatTone,
  string
> = {
  rose: "text-rose-800/75",
  amber: "text-amber-900/70",
  sky: "text-sky-800/75",
  coral: "text-red-900/70",
  violet: "text-violet-900/70",
  emerald: "text-emerald-900/70",
};

function CommandStat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone: StatTone;
}) {
  return (
    <div
      className={`relative overflow-hidden rounded-2xl p-4 ${statTones[tone]}`}
    >
      <p
        className={`text-[10px] font-bold uppercase tracking-wider ${statLabelTones[tone]}`}
      >
        {label}
      </p>
      <p className="mt-1.5 text-xl font-bold tabular-nums tracking-tight text-hh-dark md:text-2xl">
        {value}
      </p>
      {hint ? (
        <p className="mt-1 text-[11px] leading-snug text-slate-600/85">{hint}</p>
      ) : null}
    </div>
  );
}

export default function CoachDashboardClient({
  fundraiser,
  coachAthlete,
  coachEmail,
  coachUsername,
  athletes,
  donations,
  campaignTotalRaised,
  donationsTotalCount,
  donationsPage,
  donationsPageSize,
  donationsSort,
  textsByAthlete,
  donationsByAthlete,
  raisedByAthlete,
  groupsSetup,
  payoutAvailable,
}: Props) {
  const router = useRouter();
  const [settingsPending, startSettingsTransition] = useTransition();
  const [groupsPending, startGroupsTransition] = useTransition();
  const [donorPageAbout, setDonorPageAbout] = useState(
    () => fundraiser.donor_page_about ?? ""
  );
  const [donorPageEditOpen, setDonorPageEditOpen] = useState(false);
  const [donorAboutStatus, setDonorAboutStatus] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [joinCodeCopied, setJoinCodeCopied] = useState(false);
  const [joinPageUrl, setJoinPageUrl] = useState("");
  const [accountOpen, setAccountOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [accountMsg, setAccountMsg] = useState<string | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);

  const [usesCampaignGroupsLocal, setUsesCampaignGroupsLocal] = useState(
    () => fundraiser.uses_campaign_groups === true
  );
  const [campaignStructureExpanded, setCampaignStructureExpanded] = useState(
    () =>
      !(
        fundraiser.uses_campaign_groups === true &&
        (groupsSetup?.groups?.length ?? 0) > 0
      )
  );
  const [groupsOffConfirmOpen, setGroupsOffConfirmOpen] = useState(false);
  const [groupsMsg, setGroupsMsg] = useState<string | null>(null);
  const [groupNamesDirty, setGroupNamesDirty] = useState(false);
  const donorPageDirty =
    donorPageEditOpen &&
    donorPageAbout !== (fundraiser.donor_page_about ?? "");

  useEffect(() => {
    setDonorPageAbout(fundraiser.donor_page_about ?? "");
    setDonorPageEditOpen(false);
  }, [fundraiser.id, fundraiser.donor_page_about]);

  useEffect(() => {
    setUsesCampaignGroupsLocal(fundraiser.uses_campaign_groups === true);
  }, [fundraiser.id, fundraiser.uses_campaign_groups]);
  useEffect(() => {
    const hasEstablishedGroups =
      fundraiser.uses_campaign_groups === true &&
      (groupsSetup?.groups?.length ?? 0) > 0;
    setCampaignStructureExpanded(!hasEstablishedGroups);
  }, [fundraiser.id, fundraiser.uses_campaign_groups, groupsSetup?.groups?.length]);
  useEffect(() => {
    const code = fundraiser.join_code?.trim() ?? "";
    if (!code) {
      setJoinPageUrl("");
      return;
    }
    setJoinPageUrl(
      `${window.location.origin}/join/${encodeURIComponent(code)}`
    );
  }, [fundraiser.join_code]);
  const baseUrl =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "";

  const totalRaised = campaignTotalRaised;
  const goal = Number(fundraiser.total_goal);
  const pct = goal > 0 ? Math.min(100, (totalRaised / goal) * 100) : 0;
  const end = new Date(fundraiser.end_date);
  const daysLeft = Math.max(
    0,
    Math.ceil((end.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
  );

  const campaignPhase = useMemo(
    () =>
      getCampaignWindowPhase(fundraiser.start_date, fundraiser.end_date),
    [fundraiser.start_date, fundraiser.end_date]
  );

  const sortedAthletes = [...athletes].sort(
    (a, b) =>
      (raisedByAthlete[b.id] ?? 0) - (raisedByAthlete[a.id] ?? 0)
  );
  const groupCount = groupsSetup?.groups?.length ?? 0;
  const assignedCount = useMemo(() => {
    if (!groupsSetup) return 0;
    return Object.values(groupsSetup.memberGroupByAthleteId).filter(
      (groupId) => typeof groupId === "string" && groupId.length > 0
    ).length;
  }, [groupsSetup]);

  const analytics = useMemo(() => {
    const donationCount = donationsTotalCount;
    const textsSentTotal = Object.values(textsByAthlete).reduce(
      (s, v) => s + v,
      0
    );
    const avgDonation =
      donationCount > 0 ? totalRaised / donationCount : null;
    const dollarsPerText =
      textsSentTotal > 0 ? totalRaised / textsSentTotal : null;
    const donationsPerText =
      textsSentTotal > 0 ? donationCount / textsSentTotal : null;
    return {
      donationCount,
      textsSentTotal,
      avgDonation,
      dollarsPerText,
      donationsPerText,
    };
  }, [donationsTotalCount, textsByAthlete, totalRaised]);

  async function signOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/");
    router.refresh();
  }

  async function updateCoachPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAccountMsg(null);
    if (!coachEmail?.trim()) {
      setAccountMsg("Account email is missing. Contact support.");
      return;
    }
    if (!currentPassword) {
      setAccountMsg("Enter your current password.");
      return;
    }
    if (newPassword.length < 8) {
      setAccountMsg("New Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setAccountMsg("New Password and confirmation do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setAccountMsg("Use a different password than your current one.");
      return;
    }

    setAccountBusy(true);
    try {
      const supabase = createClient();
      const { error: reauthErr } = await supabase.auth.signInWithPassword({
        email: coachEmail.trim(),
        password: currentPassword,
      });
      if (reauthErr) {
        setAccountMsg("Current Password is incorrect.");
        return;
      }
      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateErr) {
        setAccountMsg(updateErr.message);
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setAccountMsg("Password updated successfully.");
    } finally {
      setAccountBusy(false);
    }
  }

  const joinCode = fundraiser.join_code ?? "";
  const accountIdentity = coachEmail || coachUsername || "—";

  const participantInviteMessage = useMemo(() => {
    const ios =
      process.env.NEXT_PUBLIC_IOS_APP_STORE_URL?.trim() ||
      "https://apps.apple.com/us/app/heart-hustle/id6763072369";
    const android =
      process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL?.trim() ||
      "https://play.google.com/store/apps/details?id=com.hearthustlefund.app";
    const codeLine = joinCode || "[team code from dashboard]";
    return `Hi team — we're using ${PLATFORM.shortName} for our fundraiser. All participants join in the mobile app (not the website).

1) Download the app:
   • iPhone: ${ios}
   • Android: ${android}
   If a link doesn't work yet, search "${PLATFORM.shortName}" in the App Store or Google Play.

2) Open the app → tap Team code → enter this code:
   ${codeLine}

3) Create your account with your email and a password you'll remember.

4) First time texting: go to Send Messages, allow contacts when asked, pick people to message, then Save & send. Your personal donation link is included in each message.

More tips will show inside the app once you're in. Thanks!`;
  }, [joinCode]);

  async function copyParticipantInvite() {
    if (!participantInviteMessage.trim()) return;
    await navigator.clipboard.writeText(participantInviteMessage);
    setInviteCopied(true);
    window.setTimeout(() => setInviteCopied(false), 2500);
  }

  async function copyJoinCodeOnly() {
    if (!joinCode.trim()) return;
    await navigator.clipboard.writeText(joinCode);
    setJoinCodeCopied(true);
    window.setTimeout(() => setJoinCodeCopied(false), 2000);
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 to-slate-50">
      <UnsavedChangesGuard dirty={donorPageDirty || groupNamesDirty} />
      <header className="border-b border-white/10 bg-gradient-to-r from-hh-dark via-[#252540] to-hh-dark text-white shadow-lg shadow-hh-dark/20">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
              Organizer Dashboard
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight md:text-3xl">
              {fundraiser.school_name}
            </h1>
            <p className="mt-0.5 text-lg font-semibold text-white/90">
              {fundraiser.team_name}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="border-white/20 bg-white/10 text-white hover:bg-white/20"
              onClick={() => {
                setAccountOpen((v) => !v);
                setAccountMsg(null);
              }}
            >
              My Account Info
            </Button>
            <Button
              variant="secondary"
              className="border-white/20 bg-white/10 text-white hover:bg-white/20"
              asChild
            >
              <Link href="/coach/new-fundraiser">New Fundraiser</Link>
            </Button>
            <Button
              variant="secondary"
              className="border-white/20 bg-white/10 text-white hover:bg-white/20"
              asChild
            >
              <a
                href={`/api/coach/export?fundraiserId=${fundraiser.id}`}
                download
              >
                Export CSV
              </a>
            </Button>
            <Button
              variant="secondary"
              className="bg-hh-primary text-white hover:bg-hh-primary/90"
              onClick={() => signOut()}
            >
              Sign Out
            </Button>
          </div>
        </div>
        {accountOpen ? (
          <div className="mx-auto max-w-6xl px-4 pb-5">
            <div className="rounded-xl border border-white/20 bg-white/10 p-4 text-white backdrop-blur">
              <p className="text-xs font-semibold uppercase tracking-wide text-white/75">
                Account
              </p>
              <p className="mt-2 text-sm">
                <span className="text-white/75">Email/Username:</span>{" "}
                <span className="font-semibold">{accountIdentity}</span>
              </p>
              <form className="mt-4 grid gap-3 md:grid-cols-3" onSubmit={updateCoachPassword}>
                <input
                  type="password"
                  placeholder="Current Password"
                  className="h-10 rounded-md border border-white/25 bg-white/95 px-3 text-sm text-slate-900 placeholder:text-slate-500"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
                <input
                  type="password"
                  placeholder="New Password"
                  className="h-10 rounded-md border border-white/25 bg-white/95 px-3 text-sm text-slate-900 placeholder:text-slate-500"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
                <input
                  type="password"
                  placeholder="Confirm New Password"
                  className="h-10 rounded-md border border-white/25 bg-white/95 px-3 text-sm text-slate-900 placeholder:text-slate-500"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
                <div className="md:col-span-3 flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    className="bg-hh-primary text-white hover:bg-hh-primary/90"
                    disabled={accountBusy}
                  >
                    {accountBusy ? "Updating…" : "Update Password"}
                  </Button>
                </div>
              </form>
              {accountMsg ? (
                <p className="mt-3 text-sm text-white/90">{accountMsg}</p>
              ) : null}
            </div>
          </div>
        ) : null}
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        {campaignPhase !== "active" ? (
          <div
            className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 shadow-sm"
            role="status"
          >
            <p className="font-semibold text-amber-900">
              Outside active campaign dates (Central Time)
            </p>
            <p className="mt-1 leading-snug">
              {campaignOutreachBlockedMessage(
                campaignPhase,
                fundraiser.start_date,
                fundraiser.end_date
              )}
            </p>
            <p className="mt-2 leading-snug text-amber-900/90">
              {campaignDonationsBlockedMessage(
                campaignPhase,
                fundraiser.start_date,
                fundraiser.end_date
              )}{" "}
              Team setup, join codes, and roster changes are still fine.
            </p>
          </div>
        ) : null}
        <div className="rounded-xl border border-sky-200/80 bg-sky-50/90 px-4 py-4 text-sm text-sky-950 shadow-sm">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-sky-800">
            Quick reference
          </p>
          <ul className="list-disc space-y-1.5 pl-5 leading-snug text-sky-950">
            <li>
              <span className="font-medium">{PLATFORM.shortName} app</span> —
              same Organizer Login. Text Contacts and send reminders.
            </li>
            <li>
              <span className="font-medium">This site</span> — campaign setup,
              this dashboard, CSV export.
            </li>
          </ul>
        </div>

        <Card className="border-slate-200/90 shadow-sm">
          <CardHeader className="space-y-1 pb-3 pt-4">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
              Donation pages
            </p>
            <CardTitle className="text-lg font-semibold text-hh-dark">
              Donor Page Message
            </CardTitle>
            <p className="text-xs text-slate-500">
              Shown under &quot;About This Fundraiser&quot; on each participant&apos;s
              public donation link.
            </p>
          </CardHeader>
          <CardContent className="space-y-3 pb-5 pt-0">
            {donorPageEditOpen ? (
              <>
                <Textarea
                  id="coach-donor-about"
                  value={donorPageAbout}
                  onChange={(e) => {
                    setDonorPageAbout(e.target.value);
                    setDonorAboutStatus(null);
                  }}
                  rows={5}
                  maxLength={4000}
                  placeholder={getDefaultDonorPageAboutText(
                    fundraiser.team_name,
                    fundraiser.school_name
                  )}
                  className="resize-y text-sm placeholder:text-slate-400"
                  disabled={settingsPending}
                />
                <p className="text-xs text-slate-500">
                  {donorPageAbout.length.toLocaleString()} / 4,000 · leave blank
                  to use default after save
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={settingsPending}
                    onClick={() => {
                      setDonorAboutStatus(null);
                      startSettingsTransition(async () => {
                        try {
                          await updateCoachFundraiserDonorPageAbout({
                            fundraiserId: fundraiser.id,
                            donorPageAbout,
                          });
                          setDonorAboutStatus(
                            "Saved. Donation pages will show this text."
                          );
                          router.refresh();
                        } catch (e: unknown) {
                          setDonorAboutStatus(
                            e instanceof Error ? e.message : "Could not save."
                          );
                        }
                      });
                    }}
                  >
                    {settingsPending ? "Saving…" : "Save"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={settingsPending}
                    onClick={() => {
                      setDonorPageAbout(fundraiser.donor_page_about ?? "");
                      setDonorAboutStatus(null);
                      setDonorPageEditOpen(false);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
                {donorAboutStatus ? (
                  <p className="text-sm text-slate-700" role="status">
                    {donorAboutStatus}
                  </p>
                ) : null}
              </>
            ) : (
              <>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/90 p-3 text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
                  {donorPageAbout.trim()
                    ? donorPageAbout
                    : getDefaultDonorPageAboutText(
                        fundraiser.team_name,
                        fundraiser.school_name
                      )}
                </div>
                {!donorPageAbout.trim() ? (
                  <p className="text-xs font-medium text-amber-900/80">
                    Using default copy — tap Edit to write your own.
                  </p>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setDonorAboutStatus(null);
                    setDonorPageEditOpen(true);
                  }}
                >
                  Edit
                </Button>
              </>
            )}
            {!donorPageEditOpen && donorAboutStatus ? (
              <p className="text-sm text-slate-700" role="status">
                {donorAboutStatus}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card className="border-slate-200/90 shadow-md ring-1 ring-slate-900/5">
          <CardHeader className="space-y-1 border-b border-slate-100 bg-slate-50/60 pb-4 pt-5">
            <button
              type="button"
              onClick={() => setCampaignStructureExpanded((v) => !v)}
              className="flex w-full items-start justify-between gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-hh-primary/40"
              aria-expanded={campaignStructureExpanded}
              aria-controls="campaign-structure-content"
            >
              <span className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
                  Campaign Structure
                </p>
                <CardTitle className="text-lg font-semibold text-hh-dark">
                  Teams / Groups for This Campaign
                </CardTitle>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  Choose one. You can change this later, but turning groups off deletes
                  group names, manager picks, and who was in which group.
                </p>
                {!campaignStructureExpanded && usesCampaignGroupsLocal && groupCount > 0 ? (
                  <p className="mt-2 text-xs font-medium text-slate-500">
                    {groupCount} group{groupCount === 1 ? "" : "s"} configured ·{" "}
                    {assignedCount} assigned
                  </p>
                ) : null}
              </span>
              <span
                className={cn(
                  "mt-1 shrink-0 text-slate-500 transition-transform",
                  campaignStructureExpanded ? "rotate-180" : ""
                )}
                aria-hidden
              >
                ▼
              </span>
            </button>
          </CardHeader>
          {campaignStructureExpanded ? (
            <CardContent
              id="campaign-structure-content"
              className="space-y-4 pb-6 pt-5"
            >
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <button
                type="button"
                disabled={groupsPending}
                onClick={() => {
                  if (usesCampaignGroupsLocal) {
                    setGroupsMsg(null);
                    setGroupsOffConfirmOpen(true);
                  }
                }}
                className={cn(
                  "flex w-full gap-3 rounded-lg border p-3.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-hh-primary/40",
                  !usesCampaignGroupsLocal
                    ? "border-hh-primary/45 bg-white shadow-sm ring-2 ring-hh-primary/20"
                    : "border-transparent bg-white/50 hover:bg-white/90"
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
                    !usesCampaignGroupsLocal
                      ? "border-hh-primary bg-hh-primary"
                      : "border-slate-400 bg-white"
                  )}
                  aria-hidden
                >
                  {!usesCampaignGroupsLocal ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  ) : null}
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-hh-dark">
                    Single roster
                  </span>
                  <span className="mt-1 block text-sm leading-snug text-slate-600">
                    One participant list and one team total. Use this when you are
                    not splitting into sub-teams or group managers.
                  </span>
                </span>
              </button>
              <button
                type="button"
                disabled={groupsPending}
                onClick={() => {
                  if (!usesCampaignGroupsLocal) {
                    setGroupsMsg(null);
                    startGroupsTransition(async () => {
                      try {
                        await updateCoachFundraiserUsesCampaignGroups({
                          fundraiserId: fundraiser.id,
                          usesCampaignGroups: true,
                        });
                        setUsesCampaignGroupsLocal(true);
                        router.refresh();
                      } catch (e: unknown) {
                        setGroupsMsg(
                          e instanceof Error ? e.message : "Could not update."
                        );
                      }
                    });
                  }
                }}
                className={cn(
                  "flex w-full gap-3 rounded-lg border p-3.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-hh-primary/40",
                  usesCampaignGroupsLocal
                    ? "border-hh-primary/45 bg-white shadow-sm ring-2 ring-hh-primary/20"
                    : "border-transparent bg-white/50 hover:bg-white/90"
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
                    usesCampaignGroupsLocal
                      ? "border-hh-primary bg-hh-primary"
                      : "border-slate-400 bg-white"
                  )}
                  aria-hidden
                >
                  {usesCampaignGroupsLocal ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-white" />
                  ) : null}
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-hh-dark">
                    Teams and groups
                  </span>
                  <span className="mt-1 block text-sm leading-snug text-slate-600">
                    Create named groups, assign each participant to a group, and set
                    one group manager per group (they use the app on this campaign).
                    Managers see a Teams tab for their group scoreboard.
                  </span>
                </span>
              </button>
            </div>

            {usesCampaignGroupsLocal ? (
              <p
                className="rounded-lg border border-amber-200/90 bg-amber-50 px-3 py-2 text-xs font-medium leading-relaxed text-amber-950"
                role="note"
              >
                If you turn this off, all groups, group manager assignments, and
                which participant was in which group will be permanently deleted.
                Turning teams and groups back on later will require setting everyone
                up again from scratch.
              </p>
            ) : null}

            {groupsMsg ? (
              <p className="text-sm text-red-700" role="status">
                {groupsMsg}
              </p>
            ) : null}

            {fundraiser.uses_campaign_groups && groupsSetup ? (
              <div className="border-t border-slate-100 pt-5">
                <CoachGroupsSetup
                  fundraiserId={fundraiser.id}
                  groups={groupsSetup.groups}
                  memberGroupByAthleteId={groupsSetup.memberGroupByAthleteId}
                  managerUserIdByGroupId={groupsSetup.managerUserIdByGroupId}
                  athletes={athletes.map((a) => ({
                    id: a.id,
                    full_name: a.full_name,
                    user_id: a.user_id,
                  }))}
                  onNamesDirtyChange={setGroupNamesDirty}
                />
              </div>
            ) : null}
            </CardContent>
          ) : null}
        </Card>

        <Dialog open={groupsOffConfirmOpen} onOpenChange={setGroupsOffConfirmOpen}>
          <DialogContent
            onPointerDownOutside={(e) => {
              if (groupsPending) e.preventDefault();
            }}
            onEscapeKeyDown={(e) => {
              if (groupsPending) e.preventDefault();
            }}
          >
            <DialogHeader>
              <DialogTitle>Turn Off Teams and Groups?</DialogTitle>
              <DialogDescription asChild>
                <div className="space-y-2 text-sm text-slate-600">
                  <p>
                    This will permanently delete all groups on this campaign, every
                    group manager assignment, and every participant&apos;s group
                    placement.
                  </p>
                  <p className="font-medium text-amber-950">
                    If you turn teams and groups back on later, you will need to
                    recreate groups, reassign managers, and place participants again.
                  </p>
                </div>
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                disabled={groupsPending}
                onClick={() => setGroupsOffConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="outline"
                className="border-red-300 bg-red-50 font-semibold text-red-900 hover:bg-red-100"
                disabled={groupsPending}
                onClick={() => {
                  setGroupsMsg(null);
                  startGroupsTransition(async () => {
                    try {
                      await updateCoachFundraiserUsesCampaignGroups({
                        fundraiserId: fundraiser.id,
                        usesCampaignGroups: false,
                      });
                      setUsesCampaignGroupsLocal(false);
                      setGroupsOffConfirmOpen(false);
                      router.refresh();
                    } catch (e: unknown) {
                      setGroupsMsg(
                        e instanceof Error ? e.message : "Could not update."
                      );
                    }
                  });
                }}
              >
                {groupsPending ? "Working…" : "Turn off and clear groups"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Card className="overflow-hidden border-0 shadow-xl shadow-hh-dark/10 ring-1 ring-slate-200/80">
          <div className="relative overflow-hidden bg-gradient-to-br from-hh-dark via-[#252542] to-slate-900 px-5 pb-8 pt-6 text-white md:px-8 md:pb-10 md:pt-8">
            <div
              className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-hh-primary/25 blur-3xl"
              aria-hidden
            />
            <div
              className="pointer-events-none absolute -bottom-16 left-1/4 h-48 w-48 rounded-full bg-amber-400/10 blur-3xl"
              aria-hidden
            />
            <div className="relative flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-amber-200/95">
                    Live campaign
                  </span>
                  <span className="text-xs text-white/70">
                    {formatDisplayDate(fundraiser.start_date)} →{" "}
                    {formatDisplayDate(fundraiser.end_date)}
                  </span>
                </div>
                <h2 className="mt-3 text-2xl font-extrabold tracking-tight md:text-3xl">
                  Campaign Command Center
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/75">
                  {progressMotivation(pct)}
                </p>
                <p className="mt-3 text-xs font-medium text-amber-200/90">
                  {daysLeft} day{daysLeft === 1 ? "" : "s"} left in the window
                </p>
              </div>
              <div className="relative w-full shrink-0 md:max-w-sm md:text-right">
                <p className="text-xs font-semibold uppercase tracking-wider text-white/60">
                  Team total raised
                </p>
                <p className="mt-1 text-4xl font-black tabular-nums tracking-tight md:text-5xl">
                  ${totalRaised.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </p>
                <p className="mt-1 text-sm text-white/80">
                  Goal ${goal.toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{" "}
                  ·{" "}
                  <span className="font-semibold text-amber-300">
                    {pct.toFixed(0)}%
                  </span>
                </p>
              </div>
            </div>
            <div className="relative mt-8">
              <div className="mb-2 flex justify-between text-xs font-medium text-white/70">
                <span>Progress to team goal</span>
                <span>
                  ${totalRaised.toFixed(2)} / ${goal.toFixed(2)}
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-white/15 shadow-inner">
                <div
                  className="h-full min-h-[12px] rounded-full shadow-sm transition-all duration-500"
                  style={{
                    width: `${pct}%`,
                    background:
                      "linear-gradient(to right, #C0392B 0%, #EAB308 42%, #22C55E 100%)",
                  }}
                />
              </div>
            </div>
            <div className="relative mt-6 flex flex-col gap-3 rounded-xl border border-white/15 bg-white/10 px-4 py-4 backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-white/55">
                  Participant app · team join code
                </p>
                <p className="mt-1 break-all font-mono text-2xl font-bold tracking-[0.14em] sm:text-3xl">
                  {joinCode || "—".repeat(7)}
                </p>
                <p className="mt-2 text-xs leading-snug text-white/65">
                  Organizers: sign in to the app with this website&apos;s email—do
                  not use this code.
                </p>
              </div>
              <div className="flex flex-col items-start gap-3 sm:items-end">
                {joinPageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/qr?url=${encodeURIComponent(joinPageUrl)}`}
                    alt="QR code for the team join page"
                    width={132}
                    height={132}
                    className="rounded-lg border border-white/20 bg-white"
                  />
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="shrink-0 border-white/30 bg-white/95 text-hh-dark hover:bg-white"
                  disabled={!joinCode}
                  onClick={() => void copyJoinCodeOnly()}
                >
                  {joinCodeCopied ? "Copied!" : "Copy code"}
                </Button>
              </div>
            </div>
          </div>

          <CardContent className="space-y-6 bg-gradient-to-b from-slate-50/90 to-white px-5 py-6 md:px-8">
            <CoachPayoutCard
              fundraiserId={fundraiser.id}
              available={payoutAvailable}
              campaignTotal={totalRaised}
              connectReady={Boolean(fundraiser.stripe_connect_payouts_enabled)}
              hasConnectAccount={Boolean(fundraiser.stripe_connect_account_id)}
              payoutAllowed={fundraiserIsClosed(fundraiser.status, fundraiser.end_date)}
            />

            <div className="rounded-2xl border border-slate-200/60 bg-gradient-to-br from-rose-100/70 via-amber-100/55 to-sky-100/65 p-5 shadow-inner ring-1 ring-slate-900/[0.05] md:p-6">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-600">
                Pulse and Analytics
              </h3>
              <p className="mt-1 text-xs text-slate-600/90">
                Snapshot from donations and logged texts on this campaign.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
                <CommandStat
                  tone="rose"
                  label="Avg gift"
                  value={
                    analytics.avgDonation != null
                      ? `$${analytics.avgDonation.toFixed(2)}`
                      : "—"
                  }
                  hint={
                    analytics.donationCount > 0
                      ? "Per donation received"
                      : "No donations yet"
                  }
                />
                <CommandStat
                  tone="amber"
                  label="Donations"
                  value={String(analytics.donationCount)}
                  hint="All gifts to your participants"
                />
                <CommandStat
                  tone="sky"
                  label="Texts sent"
                  value={String(analytics.textsSentTotal)}
                  hint="Contacts messaged (app)"
                />
                <CommandStat
                  tone="coral"
                  label="$ / text"
                  value={
                    analytics.dollarsPerText != null
                      ? `$${analytics.dollarsPerText.toFixed(2)}`
                      : "—"
                  }
                  hint={
                    analytics.textsSentTotal > 0
                      ? "Raised per text logged"
                      : "No texts logged yet"
                  }
                />
                <CommandStat
                  tone="violet"
                  label="Donations / text"
                  value={
                    analytics.donationsPerText != null
                      ? analytics.donationsPerText.toFixed(2)
                      : "—"
                  }
                  hint={
                    analytics.textsSentTotal > 0
                      ? "Gifts per outreach logged"
                      : "—"
                  }
                />
                <CommandStat
                  tone="emerald"
                  label="Participants"
                  value={String(athletes.length)}
                  hint="On this roster"
                />
              </div>
            </div>

            <details className="group rounded-xl border border-slate-300/90 bg-slate-50/50 shadow-sm [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-t-xl border-b border-slate-300/70 bg-gradient-to-r from-hh-primary/12 via-rose-100/80 to-amber-100/70 px-3 py-2.5 text-left transition-colors hover:from-hh-primary/18 hover:to-amber-100 sm:px-4 sm:py-3">
                <span className="text-xs font-extrabold uppercase leading-tight tracking-wide text-hh-dark sm:text-[13px]">
                  Invite message for participants — tap to view or copy
                </span>
                <span className="shrink-0 text-slate-500 transition-transform group-open:rotate-180">
                  ▼
                </span>
              </summary>
              <div className="border-t border-slate-200/80 px-4 py-4">
                <pre
                  className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-white px-3 py-3 text-left text-xs leading-relaxed text-slate-700"
                  tabIndex={0}
                  aria-label="Instructions to send to participants"
                >
                  {participantInviteMessage}
                </pre>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  disabled={!joinCode}
                  onClick={() => void copyParticipantInvite()}
                >
                  {inviteCopied ? "Copied!" : "Copy full message"}
                </Button>
              </div>
            </details>
          </CardContent>
        </Card>

        <CoachParticipantCard
          fundraiser={fundraiser}
          coachAthlete={coachAthlete}
          baseUrl={baseUrl}
        />

        <Card className="overflow-hidden border-slate-200/90 shadow-md ring-1 ring-slate-900/5">
          <CardHeader className="border-b border-slate-100 bg-slate-50/60">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
              Roster
            </p>
            <CardTitle className="mt-1 text-lg font-semibold text-hh-dark">
              Participant Roster
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Jersey</TableHead>
                  <TableHead>Personal goal</TableHead>
                  <TableHead>Raised</TableHead>
                  <TableHead>% goal</TableHead>
                  <TableHead>Texts sent</TableHead>
                  <TableHead>Donations</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedAthletes.map((a) => {
                  const raised = raisedByAthlete[a.id] ?? 0;
                  const target = effectivePersonalGoal(a, fundraiser);
                  const pctOfTarget =
                    target != null && target > 0
                      ? Math.round((raised / target) * 100)
                      : null;
                  const usesCampaignDefault =
                    target != null &&
                    (a.personal_goal == null ||
                      !Number.isFinite(Number(a.personal_goal)) ||
                      Number(a.personal_goal) <= 0);
                  return (
                    <TableRow key={a.id}>
                      <TableCell className="font-medium">{a.full_name}</TableCell>
                      <TableCell>{a.jersey_number ?? "—"}</TableCell>
                      <TableCell>
                        {target != null ? (
                          <span
                            title={
                              usesCampaignDefault
                                ? "Uses campaign default; participant can set a personal goal in the app when supported."
                                : undefined
                            }
                          >
                            ${target.toFixed(2)}
                            {usesCampaignDefault ? (
                              <span className="ml-1 text-xs font-normal text-slate-500">
                                (default)
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell>${raised.toFixed(2)}</TableCell>
                      <TableCell>
                        {pctOfTarget != null ? `${pctOfTarget}%` : "—"}
                      </TableCell>
                      <TableCell>{textsByAthlete[a.id] ?? 0}</TableCell>
                      <TableCell>{donationsByAthlete[a.id] ?? 0}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card className="overflow-hidden border-slate-200/90 shadow-md ring-1 ring-slate-900/5">
          <CardHeader className="border-b border-slate-100 bg-slate-50/60">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
              Revenue
            </p>
            <CardTitle className="mt-1 text-lg font-semibold text-hh-dark">
              All Donations
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <p className="text-xs text-slate-600">
              {donationsTotalCount === 0
                ? "No donations yet."
                : `Showing ${donations.length} of ${donationsTotalCount} donation${donationsTotalCount === 1 ? "" : "s"} (page ${donationsPage} of ${Math.max(1, Math.ceil(donationsTotalCount / donationsPageSize))}).`}
            </p>

            {donationsTotalCount > 0 ? (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium text-slate-600">Sort by date:</span>
                <Link
                  href={coachDashboardDonationsHref(1, "newest")}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-sm font-medium transition-colors",
                    donationsSort === "newest"
                      ? "bg-hh-primary text-white"
                      : "text-hh-primary underline underline-offset-2 hover:bg-slate-100"
                  )}
                >
                  Newest first
                </Link>
                <Link
                  href={coachDashboardDonationsHref(1, "oldest")}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-sm font-medium transition-colors",
                    donationsSort === "oldest"
                      ? "bg-hh-primary text-white"
                      : "text-hh-primary underline underline-offset-2 hover:bg-slate-100"
                  )}
                >
                  Oldest first
                </Link>
              </div>
            ) : null}

            <div className={cn(donationsTotalCount > 0 && "mt-4")}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Donor</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Participant</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {donations.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={4}
                        className="py-8 text-center text-sm text-slate-500"
                      >
                        No donations on this page.
                      </TableCell>
                    </TableRow>
                  ) : (
                    donations.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell>
                          {formatDisplayDateTime(d.created_at)}
                        </TableCell>
                        <TableCell>
                          {d.anonymous ? "Anonymous" : d.donor_name ?? "—"}
                        </TableCell>
                        <TableCell>${Number(d.amount).toFixed(2)}</TableCell>
                        <TableCell>
                          {athletes.find((a) => a.id === d.athlete_id)?.full_name ??
                            "—"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>

            {donationsTotalCount > donationsPageSize ? (
              <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                <Button variant="outline" size="sm" asChild disabled={donationsPage <= 1}>
                  <Link
                    href={coachDashboardDonationsHref(
                      donationsPage - 1,
                      donationsSort
                    )}
                  >
                    Previous
                  </Link>
                </Button>
                <span className="text-sm tabular-nums text-slate-600">
                  Page {donationsPage} /{" "}
                  {Math.max(
                    1,
                    Math.ceil(donationsTotalCount / donationsPageSize)
                  )}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  disabled={
                    donationsPage >=
                    Math.ceil(donationsTotalCount / donationsPageSize)
                  }
                >
                  <Link
                    href={coachDashboardDonationsHref(
                      donationsPage + 1,
                      donationsSort
                    )}
                  >
                    Next
                  </Link>
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <p className="text-center text-sm text-slate-500">
          <Link href="/" className="underline">
            {BRAND.name}
          </Link>
        </p>
      </main>
    </div>
  );
}
