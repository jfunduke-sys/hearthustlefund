"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  createFundraiserAction,
  getNewFundraiserPrefillAction,
} from "@/app/actions/coach";
import { BRAND } from "@/lib/brand";
import {
  CAMPAIGN_SETUP_CODE,
  getDefaultDonorPageAboutText,
  normalizeFundraiserSetupCode,
} from "@heart-and-hustle/shared";
import { UnsavedChangesGuard } from "@/components/unsaved-changes-guard";
import { confirmUnsavedLeave } from "@/lib/unsaved-changes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LabelWithInfo } from "@/components/ui/info-tip";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type Props = {
  initialCode: string | null;
};

const PENDING_EMAIL_KEY = "hh_pending_activation_email";
const PENDING_CODE_KEY = "hh_pending_activation_code";

function hasPendingActivationKeys(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (
      !!sessionStorage.getItem(PENDING_EMAIL_KEY) &&
      !!sessionStorage.getItem(PENDING_CODE_KEY)
    );
  } catch {
    return false;
  }
}

function parsePositiveInt(s: string): number | null {
  const n = parseInt(s, 10);
  if (!Number.isFinite(n) || n < 1) return null;
  return n;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export default function NewFundraiserClient({ initialCode }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(() => (initialCode ? 2 : 1));
  const [code, setCode] = useState(() =>
    initialCode ? normalizeFundraiserSetupCode(initialCode) : ""
  );
  const [showActivationReadyNote, setShowActivationReadyNote] = useState(
    () => !!initialCode
  );
  const [resolvingPending, setResolvingPending] = useState(
    () => !initialCode && hasPendingActivationKeys()
  );
  const [codeError, setCodeError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [doneInfo, setDoneInfo] = useState<{
    slug: string;
    joinCode: string;
  } | null>(null);

  const lastPrefilledCodeRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialCode) {
      setResolvingPending(false);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        let storedEmail: string | null = null;
        let storedCode: string | null = null;
        try {
          storedEmail = sessionStorage.getItem(PENDING_EMAIL_KEY);
          storedCode = sessionStorage.getItem(PENDING_CODE_KEY);
        } catch {
          return;
        }
        if (!storedEmail || !storedCode) return;

        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        const u = user?.email?.toLowerCase().trim();
        if (!u || u !== storedEmail.toLowerCase().trim()) {
          try {
            sessionStorage.removeItem(PENDING_EMAIL_KEY);
            sessionStorage.removeItem(PENDING_CODE_KEY);
          } catch {
            /* private mode */
          }
          return;
        }
        if (cancelled) return;

        try {
          sessionStorage.removeItem(PENDING_EMAIL_KEY);
          sessionStorage.removeItem(PENDING_CODE_KEY);
        } catch {
          /* private mode */
        }

        setCode(storedCode);
        setStep(2);
        setShowActivationReadyNote(true);
      } finally {
        if (!cancelled) setResolvingPending(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [initialCode]);

  const [schoolName, setSchoolName] = useState("");
  const [teamName, setTeamName] = useState("");
  const [participantCount, setParticipantCount] = useState("");
  const [goalEntryMode, setGoalEntryMode] = useState<"total" | "per">("total");
  const [totalGoal, setTotalGoal] = useState("");
  const [perAthlete, setPerAthlete] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [donorPageAbout, setDonorPageAbout] = useState("");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [usesCampaignGroupsFromIntake, setUsesCampaignGroupsFromIntake] =
    useState(false);

  useEffect(() => {
    if (step !== 2) return;
    const codeNorm = normalizeFundraiserSetupCode(code);
    if (!codeNorm) return;
    if (lastPrefilledCodeRef.current === codeNorm) return;
    lastPrefilledCodeRef.current = codeNorm;

    void (async () => {
      try {
        const p = await getNewFundraiserPrefillAction(codeNorm);
        if (!p) return;
        if (p.school_name) setSchoolName(p.school_name);
        if (p.team_name) setTeamName(p.team_name);
        if (p.start_date) setStartDate(p.start_date);
        if (p.end_date) setEndDate(p.end_date);
        if (p.participant_count != null) {
          setParticipantCount(String(p.participant_count));
        }
        setUsesCampaignGroupsFromIntake(p.wants_campaign_groups === true);
      } catch {
        /* prefill is best-effort */
      }
    })();
  }, [step, code]);

  async function validateCode() {
    setCodeError(null);
    setLoading(true);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user?.email) {
      setCodeError("You must be signed in.");
      setLoading(false);
      return;
    }
    const email = user.email.toLowerCase().trim();
    const codeNorm = normalizeFundraiserSetupCode(code);
    const { data: row } = await supabase
      .from("fundraiser_codes")
      .select("*")
      .eq("code", codeNorm)
      .maybeSingle();

    if (!row) {
      setCodeError("Code not found.");
      setLoading(false);
      return;
    }
    if (row.used) {
      setCodeError("This code has already been used.");
      setLoading(false);
      return;
    }
    if (row.expires_at && new Date(row.expires_at) < new Date()) {
      setCodeError("This code has expired.");
      setLoading(false);
      return;
    }
    const assigned = row.assigned_to_email?.trim().toLowerCase();
    if (!assigned) {
      setCodeError(
        "This code is not assigned to an Organizer Email. Contact Heart & Hustle support."
      );
      setLoading(false);
      return;
    }
    if (assigned !== email) {
      setCodeError(
        "This code is for a different Organizer. Sign in with the email that received the code."
      );
      setLoading(false);
      return;
    }

    setCode(codeNorm);
    setLoading(false);
    setStep(2);
  }

  async function uploadLogo(file: File | null) {
    if (!file) return null;
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw new Error("Not signed in");
    const path = `${user.id}/school-team-${Date.now()}-${file.name.replace(/[^\w.-]/g, "")}`;
    const { error } = await supabase.storage.from("logos").upload(path, file, {
      upsert: false,
      contentType: file.type || undefined,
    });
    if (error) throw new Error(error.message);
    const { data } = supabase.storage.from("logos").getPublicUrl(path);
    return data.publicUrl;
  }

  const n = parsePositiveInt(participantCount);
  const totalParsed = parseFloat(totalGoal);
  const perParsed = parseFloat(perAthlete);

  const computedPerFromTotal =
    goalEntryMode === "total" &&
    n != null &&
    Number.isFinite(totalParsed) &&
    totalParsed > 0
      ? Math.ceil(totalParsed / n)
      : null;

  const computedTotalFromPer =
    goalEntryMode === "per" &&
    n != null &&
    Number.isFinite(perParsed) &&
    perParsed > 0
      ? roundMoney(n * perParsed)
      : null;

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const participants = parsePositiveInt(participantCount);
    if (participants == null) {
      setFormError("Enter a valid number of participants (at least 1).");
      return;
    }

    let finalTotal: number;
    let finalPer: number | null;

    if (goalEntryMode === "total") {
      const g = parseFloat(totalGoal);
      if (!Number.isFinite(g) || g <= 0) {
        setFormError("Enter a valid total fundraising goal.");
        return;
      }
      finalTotal = g;
      finalPer = Math.ceil(g / participants);
    } else {
      const p = parseFloat(perAthlete);
      if (!Number.isFinite(p) || p <= 0) {
        setFormError("Enter a valid goal per participant.");
        return;
      }
      finalPer = p;
      finalTotal = roundMoney(participants * p);
    }

    if (!startDate || !endDate) {
      setFormError("Start and end dates are required.");
      return;
    }

    setLoading(true);
    try {
      const logoUrl = await uploadLogo(logoFile);
      const res = await createFundraiserAction({
        code: normalizeFundraiserSetupCode(code),
        school_name: schoolName.trim(),
        team_name: teamName.trim(),
        total_goal: finalTotal,
        goal_per_athlete: finalPer,
        expected_participants: participants,
        start_date: startDate,
        end_date: endDate,
        school_logo_url: logoUrl,
        team_logo_url: logoUrl,
        donor_page_about: donorPageAbout.trim() || null,
        uses_campaign_groups: usesCampaignGroupsFromIntake,
      });
      setDoneInfo({
        slug: res.unique_slug,
        joinCode: res.join_code,
      });
      try {
        sessionStorage.removeItem(PENDING_EMAIL_KEY);
        sessionStorage.removeItem(PENDING_CODE_KEY);
      } catch {
        /* private mode */
      }
      router.refresh();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Could not create fundraiser");
    } finally {
      setLoading(false);
    }
  }

  const fundraiserDirty =
    !doneInfo &&
    step === 2 &&
    Boolean(
      schoolName.trim() ||
        teamName.trim() ||
        participantCount.trim() ||
        totalGoal.trim() ||
        perAthlete.trim() ||
        startDate ||
        endDate ||
        donorPageAbout.trim() ||
        logoFile
    );

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <UnsavedChangesGuard dirty={fundraiserDirty} />
      <div className="mx-auto max-w-lg">
        <Card className="border-hh-dark/10">
          <CardHeader>
            <CardTitle className="text-hh-dark">New Fundraiser</CardTitle>
            <CardDescription>{BRAND.name}</CardDescription>
          </CardHeader>
          <CardContent>
            {doneInfo ? (
              <div className="space-y-5">
                <p className="font-semibold text-emerald-800">
                  Your fundraiser is live!
                </p>
                <div className="rounded-xl border border-hh-dark/10 bg-gradient-to-br from-hh-dark to-slate-800 p-4 text-center text-white shadow-inner">
                  <p className="text-xs font-medium uppercase tracking-wider text-white/70">
                    Team join code — for participants only
                  </p>
                  <p className="mt-1 font-mono text-3xl font-bold tracking-[0.2em]">
                    {doneInfo.joinCode}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="mt-3"
                    onClick={() =>
                      void navigator.clipboard.writeText(doneInfo.joinCode)
                    }
                  >
                    Copy code
                  </Button>
                </div>
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm leading-relaxed text-amber-950">
                  <strong>You (Organizer):</strong> On the mobile app, use{" "}
                  <strong>Sign in</strong> with the same email and password as this
                  website—<strong>not</strong> this team code. Send the code only to
                  participants.
                </p>
                <p className="text-sm text-slate-600">
                  <strong>Participants</strong> must use the{" "}
                  <strong>mobile app</strong> with this code:{" "}
                  <span className="font-mono font-semibold tracking-wider text-slate-900">
                    {doneInfo.joinCode}
                  </span>{" "}
                  to participate in this fundraising campaign.
                </p>
                <Button variant="outline" asChild>
                  <Link href="/coach/dashboard">Go to Fundraisers</Link>
                </Button>
              </div>
            ) : resolvingPending ? (
              <p className="text-sm text-slate-600">
                Checking your fundraiser setup…
              </p>
            ) : step === 1 ? (
              <div className="space-y-4">
                <p className="text-sm text-slate-600">
                  Enter the fundraiser code you received from Heart & Hustle. If
                  you just used <strong>Organizer Login → Start With My Code</strong>,
                  you can skip this step—you&apos;re already verified.
                </p>
                <div className="space-y-2">
                  <Label htmlFor="code"><LabelWithInfo info="The HH code Heart & Hustle sends after approving your fundraiser request.">Fundraiser code</LabelWithInfo></Label>
                  <Input
                    id="code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    onBlur={() =>
                      setCode((c) =>
                        c.trim() ? normalizeFundraiserSetupCode(c) : c
                      )
                    }
                    placeholder="HH-XXXX-XXXX"
                    className="font-mono"
                  />
                  <p className="text-xs leading-relaxed text-slate-500">
                    {CAMPAIGN_SETUP_CODE.inputFormatHint}
                  </p>
                </div>
                {codeError ? (
                  <p className="text-sm text-red-600">{codeError}</p>
                ) : null}
                <Button
                  type="button"
                  className="w-full"
                  disabled={
                    loading || !normalizeFundraiserSetupCode(code).trim()
                  }
                  onClick={() => void validateCode()}
                >
                  {loading ? "Checking…" : "Continue"}
                </Button>
              </div>
            ) : (
              <form className="space-y-4" onSubmit={onCreate}>
                {showActivationReadyNote ? (
                  <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    Code <span className="font-mono font-medium">{code}</span> is
                    ready. Complete your campaign details below.
                  </p>
                ) : null}
                <div className="space-y-2">
                  <Label htmlFor="school">School Name</Label>
                  <Input
                    id="school"
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="team">Team Name</Label>
                  <Input
                    id="team"
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="participants"><LabelWithInfo info="How many students will raise money. Each gets their own donation link.">Number of participants</LabelWithInfo></Label>
                  <Input
                    id="participants"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={participantCount}
                    onChange={(e) =>
                      setParticipantCount(e.target.value.replace(/\D/g, ""))
                    }
                    required
                  />
                  <p className="text-xs text-slate-500">
                    Prefilled from your school request when available; you can change
                    it.
                  </p>
                </div>

                {usesCampaignGroupsFromIntake ? (
                  <p className="rounded-lg border border-amber-200/80 bg-amber-50/90 px-3 py-2 text-xs leading-relaxed text-amber-950">
                    You requested this fundraiser include{" "}
                    <strong>teams or groups</strong> with assigned managers. After you
                    finish this setup and your campaign is active, open your{" "}
                    <strong>Organizer Dashboard</strong> on this site to create groups,
                    assign participants, and designate managers under{" "}
                    <strong>Teams / Groups for This Campaign</strong>. If you change your
                    mind, you can turn teams and groups off there too (that clears group
                    setup).
                  </p>
                ) : null}

                <fieldset className="space-y-4 rounded-md border border-slate-200 p-3">
                  <legend className="px-1 text-sm font-medium text-slate-800">
                    <LabelWithInfo info="Pick one. Team goal splits across participants. Per participant multiplies by the number of students.">Fundraising goal</LabelWithInfo>
                  </legend>

                  <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <label className="flex min-w-[11rem] cursor-pointer items-center gap-2 sm:min-w-[13rem]">
                        <input
                          type="radio"
                          name="goalMode"
                          checked={goalEntryMode === "total"}
                          onChange={() => {
                            setGoalEntryMode("total");
                            if (
                              n != null &&
                              Number.isFinite(perParsed) &&
                              perParsed > 0
                            ) {
                              setTotalGoal(String(roundMoney(n * perParsed)));
                            }
                          }}
                          className="accent-hh-primary"
                        />
                        <span className="text-sm font-medium text-slate-800">
                          Team Goal Amount
                        </span>
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm text-slate-500">$</span>
                        <Input
                          id="total"
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          disabled={goalEntryMode !== "total"}
                          value={totalGoal}
                          onChange={(e) => setTotalGoal(e.target.value)}
                          className="h-9 w-[7.5rem]"
                          required={goalEntryMode === "total"}
                          aria-label="Team goal amount in dollars"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <label className="flex min-w-[11rem] cursor-pointer items-center gap-2 sm:min-w-[13rem]">
                        <input
                          type="radio"
                          name="goalMode"
                          checked={goalEntryMode === "per"}
                          onChange={() => {
                            setGoalEntryMode("per");
                            if (
                              n != null &&
                              Number.isFinite(totalParsed) &&
                              totalParsed > 0
                            ) {
                              setPerAthlete(String(Math.ceil(totalParsed / n)));
                            }
                          }}
                          className="accent-hh-primary"
                        />
                        <span className="text-sm font-medium text-slate-800">
                          Per Participant Goal
                        </span>
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm text-slate-500">$</span>
                        <Input
                          id="per"
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          disabled={goalEntryMode !== "per"}
                          value={perAthlete}
                          onChange={(e) => setPerAthlete(e.target.value)}
                          className="h-9 w-[7.5rem]"
                          required={goalEntryMode === "per"}
                          aria-label="Per participant goal in dollars"
                        />
                      </div>
                    </div>
                  </div>

                  {goalEntryMode === "total" && computedPerFromTotal != null ? (
                    <p className="text-sm text-slate-700">
                      Per participant:{" "}
                      <strong>${computedPerFromTotal}</strong>
                      <span className="text-slate-500">
                        {" "}
                        (rounded up to the nearest whole dollar)
                      </span>
                    </p>
                  ) : null}
                  {goalEntryMode === "per" && computedTotalFromPer != null ? (
                    <p className="text-sm text-slate-700">
                      Total team goal:{" "}
                      <strong>
                        ${computedTotalFromPer.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </strong>
                    </p>
                  ) : null}
                </fieldset>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label htmlFor="start">Start date</Label>
                    <Input
                      id="start"
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="end">End date</Label>
                    <Input
                      id="end"
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="donor-about">
                    Donor Page Message (optional — shown under &quot;About this
                    fundraiser&quot; on each participant&apos;s donation link; leave
                    blank for default text in gray)
                  </Label>
                  <Textarea
                    id="donor-about"
                    value={donorPageAbout}
                    onChange={(e) => setDonorPageAbout(e.target.value)}
                    placeholder={getDefaultDonorPageAboutText(
                      teamName.trim() || "your team",
                      schoolName.trim() || "your school"
                    )}
                    rows={5}
                    maxLength={4000}
                    className="resize-y text-sm placeholder:text-slate-400"
                  />
                  <p className="text-xs text-slate-500">
                    Optional. If empty, donors see the default wording (same idea
                    as the gray placeholder — with each participant&apos;s name on
                    their page).
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="logo">School/Team Logo Upload</Label>
                  <Input
                    id="logo"
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={(e) => setLogoFile(e.target.files?.[0] ?? null)}
                  />
                  {logoFile ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm text-slate-700">{logoFile.name}</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setLogoFile(null);
                          if (logoInputRef.current) logoInputRef.current.value = "";
                        }}
                      >
                        Remove logo
                      </Button>
                    </div>
                  ) : null}
                  <p className="text-xs text-slate-500">Optional.</p>
                </div>
                {formError ? (
                  <p className="text-sm text-red-600">{formError}</p>
                ) : null}
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      if (!confirmUnsavedLeave()) return;
                      setStep(1);
                    }}
                  >
                    Back
                  </Button>
                  <Button type="submit" className="flex-1" disabled={loading}>
                    {loading ? "Creating…" : "Create fundraiser"}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
