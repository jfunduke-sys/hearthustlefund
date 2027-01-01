"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useOrganizerDetailSection } from "@/components/organizer-nav";
import { UnsavedChangesGuard } from "@/components/unsaved-changes-guard";
import { confirmUnsavedLeave } from "@/lib/unsaved-changes";
import {
  formatAdmitCodeDisplay,
  formatEventSchedule,
  formatShortUsDateRange,
  getEventDisplayStatus,
  type PaymentAccountMemberRole,
  type PaymentCampaignStatus,
  type PayoutMethod,
  END_EVENT_CONFIRM,
  eventRequiresVerifiedEmail,
  verifiedEmailSettingCopy,
  comparePersonName,
  nameMatchesQuery,
  personNameFromParts,
} from "@heart-and-hustle/shared";
import { StatusBadge } from "@/components/status-badge";
import { createClient } from "@/lib/supabase/client";
import {
  closePaymentCampaign,
  ensurePaymentCampaignHasJoinCode,
  invitePaymentCampaignCoOrganizers,
  reopenPaymentCampaign,
  refundProgramPayment,
  requestCampaignPayout,
  setPaymentCampaignLogo,
  startPaymentAccountConnectOnboarding,
  updatePaymentCampaign,
} from "@/app/actions/payment-campaigns";
import {
  addEventCompTickets,
  resendEventCompTicket,
  resendPaidEventTicket,
  revokeEventCompTicket,
} from "@/app/actions/event-comp-tickets";
import { PayoutChooser } from "@/components/payout-chooser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { LabelWithInfo } from "@/components/ui/info-tip";
import LightShowController from "./light-show/light-show-controller";
import { CollapsibleSection } from "./collapsible-section";
import { CopyQrButton } from "@/components/copy-qr-button";
import {
  MAX_CAMPAIGN_LOGO_BYTES,
  MAX_CAMPAIGN_LOGO_MB,
} from "@/lib/campaign-logo";
import { campaignIsArchived } from "@/lib/campaign-archive";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { redirectToStripeConnect } from "@/lib/connect-onboarding";
import type { EventPassDashboard } from "@/lib/event-pass-dashboard";
import {
  EventPassSettingsFields,
  eventPassDraft,
  eventPassSettingsFromDraft,
} from "@/components/event-pass-settings-fields";
import {
  DOUBLE_REFUND_CONFIRM,
  PassActionNote,
  PassHolderInfo,
  PassRowActions,
  PendingGuestApprovals,
  StudentPassPanel,
  passTypeLabel,
  pendingGuests,
  usePassAction,
} from "./event-pass-panels";

type Campaign = {
  id: string;
  title: string;
  description: string | null;
  activityName: string | null;
  status: PaymentCampaignStatus;
  startDate: string | null;
  endDate: string | null;
  campaignTotal: number;
  netBalance: number;
  lastPayoutAmount: number | null;
  lastPayoutAt: string | null;
  closedAt: string | null;
  logoUrl: string | null;
  payerCoversEpf: boolean;
  /** Preset amount for participant join / personal pay links. */
  amountDue: number | null;
  joinCode: string | null;
  kind?: "payment" | "event";
  maxTickets?: number | null;
  requireVerifiedEmail?: boolean | null;
  lightShowJoinCode?: string | null;
  lightShowEnabled?: boolean;
  eventDate?: string | null;
  eventStartTime?: string | null;
  eventFinishTime?: string | null;
  accountAdmin: {
    name: string | null;
    email: string | null;
    title?: string | null;
    role: "Account Admin";
  } | null;
  coOrganizers: {
    name: string | null;
    email: string | null;
    role: "Co-Organizer";
  }[];
  pendingInvites: { email: string }[];
  participants: {
    id: string;
    fullName: string;
    firstName?: string;
    lastName?: string;
    email: string | null;
    phone: string | null;
    paid: number;
    claimed?: boolean;
    complimentary?: boolean;
    billToken: string | null;
    createdAt: string | null;
  }[];
  checkedInTickets?: {
    id: string;
    holderName: string;
    admitCode: string;
    checkedInAt: string | null;
    station: string | null;
  }[];
  eventTickets?: {
    id: string;
    holderName: string;
    email: string | null;
    admitCode: string;
    status: string;
    checkedInAt: string | null;
    ticketType: "purchased" | "free" | "comp";
    participantId: string | null;
    paymentId: string | null;
    canRefund: boolean;
    refunded: boolean;
  }[];
};

type PaymentRow = {
  id: string;
  amount: number;
  /** Full amount charged to the payer (org amount + fee when added at checkout). */
  totalCharged: number | null;
  studentName: string;
  studentFirstName?: string;
  studentLastName?: string;
  payerName: string;
  payerFirstName?: string;
  payerLastName?: string;
  payerEmail: string | null;
  method: string | null;
  createdAt: string | null;
  billToken: string | null;
  billTitle: string | null;
  participantId?: string | null;
  refundedAt: string | null;
  canRefund: boolean;
};

export default function CampaignDetailClient({
  paymentAccountId,
  schoolName,
  teamName,
  appBase,
  role,
  connect,
  campaign,
  payments,
  passDashboard = null,
}: {
  paymentAccountId: string;
  schoolName: string;
  teamName: string;
  appBase: string;
  brand?: string;
  role: PaymentAccountMemberRole;
  connect: {
    accountId: string | null;
    payoutsEnabled: boolean;
    detailsSubmitted: boolean;
  };
  campaign: Campaign;
  payments: PaymentRow[];
  passDashboard?: EventPassDashboard | null;
}) {
  const router = useRouter();
  const isAdmin = role === "owner";
  useOrganizerDetailSection(campaign.kind === "event");
  const searchParams = useSearchParams();
  const editing = searchParams.get("edit") === "1" && isAdmin;
  const showOpen = searchParams.get("show") === "1" && campaign.kind === "event";
  const justCreated = searchParams.get("created") === "1";
  const [noteAt, setNoteAt] = useState("top");
  const [qrOpen, setQrOpen] = useState(justCreated);
  const [editSavedMsg, setEditSavedMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState(campaign.title);
  const [editActivityName, setEditActivityName] = useState(
    campaign.activityName ?? ""
  );
  const [editDesc, setEditDesc] = useState(campaign.description ?? "");
  const [editStartDate, setEditStartDate] = useState(campaign.startDate ?? "");
  const [editEndDate, setEditEndDate] = useState(campaign.endDate ?? "");
  const [editAmountDue, setEditAmountDue] = useState(
    campaign.amountDue != null ? String(campaign.amountDue) : ""
  );
  const [editFreeEvent, setEditFreeEvent] = useState(
    campaign.kind === "event" && (campaign.amountDue ?? 0) === 0
  );
  const [editMaxTickets, setEditMaxTickets] = useState(
    campaign.maxTickets != null ? String(campaign.maxTickets) : ""
  );
  const [editVerified, setEditVerified] = useState<boolean | null>(campaign.requireVerifiedEmail ?? null);
  const editVerifiedOn = editVerified ?? Number(editMaxTickets) > 0;
  const [editEventDate, setEditEventDate] = useState(campaign.eventDate ?? "");
  const [editEventStartTime, setEditEventStartTime] = useState(
    (campaign.eventStartTime ?? "").slice(0, 5)
  );
  const [editEventFinishTime, setEditEventFinishTime] = useState(
    (campaign.eventFinishTime ?? "").slice(0, 5)
  );
  const [shareEmails, setShareEmails] = useState("");
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [logoErr, setLogoErr] = useState<string | null>(null);
  const [logoMsg, setLogoMsg] = useState<string | null>(null);
  const [joinCopied, setJoinCopied] = useState(false);
  const [copiedParticipantId, setCopiedParticipantId] = useState<string | null>(
    null
  );
  const [compName, setCompName] = useState("");
  const [compEmail, setCompEmail] = useState("");
  const [compBulk, setCompBulk] = useState("");

  const [editPasses, setEditPasses] = useState(() => eventPassDraft(passDashboard?.settings));
  const [holderFilter, setHolderFilter] = useState<"all" | "pending" | "double" | "student">("all");
  const [holderSearch, setHolderSearch] = useState("");
  const [participantSearch, setParticipantSearch] = useState("");
  const [paymentSearch, setPaymentSearch] = useState("");
  const passAction = usePassAction(campaign.id);
  const savedPasses = JSON.stringify(passDashboard?.settings ?? null);
  useEffect(() => {
    // Leaving the editor drops unsaved changes.
    setEditPasses(eventPassDraft(JSON.parse(savedPasses)));
  }, [savedPasses, editing]);



  const passById = new Map((passDashboard?.passes ?? []).map((p) => [p.ticketId, p]));
  const allPasses = passDashboard?.passes ?? [];
  const hasDouble = allPasses.some((p) => p.orderId);
  const hasStudent = allPasses.some((p) => p.kind === "student");
  const pendingCount = pendingGuests(passDashboard).length;
  const holderQuery = holderSearch.trim().toLowerCase();
  const visibleHolders = (campaign.eventTickets ?? []).filter((t) => {
    const pass = passById.get(t.id);
    if (holderQuery) {
      const haystack = [t.holderName, t.email, pass?.linkedName].join(" ").toLowerCase();
      if (!haystack.includes(holderQuery)) return false;
    }
    if (holderFilter === "pending") return pass?.approvalStatus === "pending";
    if (holderFilter === "double") return Boolean(pass?.orderId);
    if (holderFilter === "student") return pass?.kind === "student";
    return true;
  });

  const freeEvent = campaign.kind === "event" && (campaign.amountDue ?? 0) === 0;
  const visibleParticipants = campaign.participants
    .filter((p) => {
      const name = personNameFromParts({
        firstName: p.firstName,
        lastName: p.lastName,
        fullName: p.fullName,
      });
      return nameMatchesQuery(
        participantSearch,
        name.firstName,
        name.lastName,
        name.fullName,
        p.email,
        p.phone
      );
    })
    .slice()
    .sort((a, b) =>
      comparePersonName(
        personNameFromParts({
          firstName: a.firstName,
          lastName: a.lastName,
          fullName: a.fullName,
        }),
        personNameFromParts({
          firstName: b.firstName,
          lastName: b.lastName,
          fullName: b.fullName,
        })
      )
    );
  const visiblePayments = payments
    .filter((p) => {
      const student = personNameFromParts({
        firstName: p.studentFirstName,
        lastName: p.studentLastName,
        fullName: p.studentName,
      });
      const payer = personNameFromParts({
        firstName: p.payerFirstName,
        lastName: p.payerLastName,
        fullName: p.payerName,
      });
      return nameMatchesQuery(
        paymentSearch,
        student.firstName,
        student.lastName,
        student.fullName,
        payer.firstName,
        payer.lastName,
        payer.fullName,
        p.payerEmail
      );
    })
    .slice()
    .sort((a, b) =>
      comparePersonName(
        personNameFromParts({
          firstName: a.studentFirstName,
          lastName: a.studentLastName,
          fullName: a.studentName,
        }),
        personNameFromParts({
          firstName: b.studentFirstName,
          lastName: b.studentLastName,
          fullName: b.studentName,
        })
      )
    );
  const participantsPaidCount = campaign.participants.filter((p) => {
    if (freeEvent) return Boolean(p.claimed);
    if (p.complimentary && p.claimed) return true;
    if (campaign.amountDue != null && campaign.amountDue > 0) {
      return p.paid + 1e-9 >= campaign.amountDue;
    }
    return p.paid > 0;
  }).length;

  useEffect(() => {
    setEditTitle(campaign.title);
    setEditActivityName(campaign.activityName ?? "");
    setEditDesc(campaign.description ?? "");
    setEditStartDate(campaign.startDate ?? "");
    setEditEndDate(campaign.endDate ?? "");
    setEditAmountDue(
      campaign.amountDue != null ? String(campaign.amountDue) : ""
    );
    setEditFreeEvent(
      campaign.kind === "event" && (campaign.amountDue ?? 0) === 0
    );
    setEditMaxTickets(
      campaign.maxTickets != null ? String(campaign.maxTickets) : ""
    );
    setEditVerified(campaign.requireVerifiedEmail ?? null);
    setEditEventDate(campaign.eventDate ?? "");
    setEditEventStartTime((campaign.eventStartTime ?? "").slice(0, 5));
    setEditEventFinishTime((campaign.eventFinishTime ?? "").slice(0, 5));
  }, [
    campaign.id,
    campaign.title,
    campaign.activityName,
    campaign.description,
    campaign.amountDue,
    campaign.startDate,
    campaign.endDate,
    campaign.kind,
    campaign.maxTickets,
    campaign.requireVerifiedEmail,
    campaign.eventDate,
    campaign.eventStartTime,
    campaign.eventFinishTime,
    editing,
  ]);

  const isEvent = campaign.kind === "event";
  const displayStatus = isEvent
    ? getEventDisplayStatus({
        status: campaign.status,
        eventDate: campaign.eventDate,
        eventStartTime: campaign.eventStartTime,
        eventFinishTime: campaign.eventFinishTime,
      })
    : campaign.status;
  const archived = campaignIsArchived(campaign.status, campaign.netBalance);
  const editLabel = isEvent ? "Edit Event" : "Edit Payment Campaign";
  const savedPassDraft = JSON.stringify(
    eventPassDraft(passDashboard?.settings)
  );
  const editDirty =
    editing &&
    (editTitle !== campaign.title ||
      editActivityName !== (campaign.activityName ?? "") ||
      editDesc !== (campaign.description ?? "") ||
      editStartDate !== (campaign.startDate ?? "") ||
      editEndDate !== (campaign.endDate ?? "") ||
      editAmountDue !==
        (campaign.amountDue != null ? String(campaign.amountDue) : "") ||
      editFreeEvent !==
        (campaign.kind === "event" && (campaign.amountDue ?? 0) === 0) ||
      editMaxTickets !==
        (campaign.maxTickets != null ? String(campaign.maxTickets) : "") ||
      editVerified !== (campaign.requireVerifiedEmail ?? null) ||
      editEventDate !== (campaign.eventDate ?? "") ||
      editEventStartTime !== (campaign.eventStartTime ?? "").slice(0, 5) ||
      editEventFinishTime !== (campaign.eventFinishTime ?? "").slice(0, 5) ||
      (isEvent && JSON.stringify(editPasses) !== savedPassDraft));

  function openEditor() {
    setEditSavedMsg(null);
    setLogoErr(null);
    setLogoMsg(null);
    setErr(null);
    setMsg(null);
    window.history.pushState(null, "", "?edit=1");
    window.scrollTo(0, 0);
  }

  function openShow() {
    window.history.pushState(null, "", "?show=1");
    window.scrollTo(0, 0);
  }

  function closeEditor() {
    if (!confirmUnsavedLeave()) return;
    setErr(null);
    setEditSavedMsg(null);
    window.history.replaceState(null, "", window.location.pathname);
    window.scrollTo(0, 0);
  }

  function payUrl(token: string) {
    return `${appBase}/pay/${encodeURIComponent(token)}`;
  }

  function joinUrl(code: string) {
    return `${appBase}/pay/join/${encodeURIComponent(code)}`;
  }

  function run(fn: () => Promise<string>) {
    runIn("top", fn);
  }

  /** Runs an action and shows its result in the section it came from. */
  function runIn(where: string, fn: () => Promise<string>) {
    setNoteAt(where);
    setErr(null);
    setMsg(null);
    start(async () => {
      try {
        setMsg(await fn());
      } catch (e) {
        const raw = e instanceof Error ? e.message : "Something went wrong.";
        setErr(
          raw.includes("Server Components render") || raw.includes("digest")
            ? "Something went wrong. Check that Supabase migrations for payment campaigns are applied, then try again."
            : raw
        );
      }
    });
  }

  function runLogo(fn: () => Promise<string>) {
    setLogoErr(null);
    setLogoMsg(null);
    start(async () => {
      try {
        setLogoMsg(await fn());
      } catch (e) {
        setLogoErr(e instanceof Error ? e.message : "Could not update logo.");
      }
    });
  }

  if (archived) {
    return (
      <div className="min-h-screen bg-slate-50">
        <header className="bg-hh-dark text-white">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
                Past {isEvent ? "event" : "payment campaign"}
              </p>
              <h1 className="text-2xl font-extrabold">{campaign.title}</h1>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
          <section className="rounded-xl border bg-white p-5">
            <p className="text-sm text-slate-600">
              This {isEvent ? "event" : "campaign"} is closed and paid out.
              Download the CSV if you need the records.
            </p>
            <a
              className="mt-4 inline-flex items-center rounded-md bg-hh-primary px-3 py-2 text-sm font-semibold text-white hover:bg-hh-primary/90"
              href={`/api/org/payment-campaign-export?campaignId=${encodeURIComponent(campaign.id)}`}
            >
              Download CSV
            </a>
          </section>
        </main>
      </div>
    );
  }

  const tickets = campaign.eventTickets ?? [];
  const ticketCount = String(tickets.length);
  const validTicketCount = tickets.filter((t) => !t.refunded).length;
  const checkedInCount = campaign.checkedInTickets?.length ?? 0;
  const compCount = campaign.participants.filter((p) => p.complimentary && p.claimed).length;
  const organizerCount = (campaign.accountAdmin ? 1 : 0) + campaign.coOrganizers.length;
  const inviteCount = campaign.pendingInvites.length;
  const logoLabel = isEvent ? "Event Logo" : "Campaign Logo";

  function note(where: string) {
    if (noteAt !== where) return null;
    if (err) {
      return (
        <p className="mt-4 text-sm text-red-600" role="alert">
          {err}
        </p>
      );
    }
    return msg ? (
      <p className="mt-4 text-sm text-emerald-700" role="status">
        {msg}
      </p>
    ) : null;
  }

  const logoFields = (
    <>
          <p className={`${isAdmin ? "mt-1 " : ""}text-xs text-slate-600`}>
            Optional. Shown on pay links and flyers. PNG, JPG, or WebP up to{" "}
            {MAX_CAMPAIGN_LOGO_MB} MB. AI-created event images are accepted.
            {isAdmin ? " Logo changes save right away." : ""}
          </p>
          {campaign.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={campaign.logoUrl}
              alt=""
              className="mt-3 h-20 w-auto max-w-[220px] object-contain"
            />
          ) : (
            <p className="mt-3 text-sm text-slate-500">No logo yet.</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Input
              type="file"
              aria-label={logoLabel}
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={pending}
              className="max-w-xs text-sm"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = "";
                if (!file) return;
                runLogo(async () => {
                  if (!file.type.startsWith("image/")) {
                    throw new Error("Choose an image file (PNG, JPG, or WebP).");
                  }
                  if (file.size > MAX_CAMPAIGN_LOGO_BYTES) {
                    throw new Error(
                      `Logo must be ${MAX_CAMPAIGN_LOGO_MB} MB or smaller.`
                    );
                  }
                  const supabase = createClient();
                  const {
                    data: { user },
                  } = await supabase.auth.getUser();
                  if (!user) throw new Error("Not signed in.");
                  const safeName = file.name.replace(/[^\w.-]/g, "");
                  const path = `${user.id}/payment-campaigns/${campaign.id}-${Date.now()}-${safeName}`;
                  const { error: upErr } = await supabase.storage
                    .from("logos")
                    .upload(path, file, {
                      upsert: false,
                      contentType: file.type || undefined,
                    });
                  if (upErr) throw new Error(upErr.message);
                  const { data: pub } = supabase.storage
                    .from("logos")
                    .getPublicUrl(path);
                  await setPaymentCampaignLogo({
                    paymentAccountId,
                    campaignId: campaign.id,
                    logoUrl: pub.publicUrl,
                  });
                  router.refresh();
                  return isEvent ? "Event Logo updated." : "Campaign Logo updated.";
                });
              }}
            />
            {campaign.logoUrl ? (
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  runLogo(async () => {
                    await setPaymentCampaignLogo({
                      paymentAccountId,
                      campaignId: campaign.id,
                      logoUrl: null,
                    });
                    router.refresh();
                    return isEvent
                      ? "Event Logo removed."
                      : "Campaign Logo removed.";
                  })
                }
              >
                Remove Logo
              </Button>
            ) : null}
          </div>
          {logoErr ? (
            <p className="mt-2 text-sm text-red-600" role="alert">
              {logoErr}
            </p>
          ) : null}
          {logoMsg ? (
            <p className="mt-2 text-sm text-emerald-700">{logoMsg}</p>
          ) : null}
    </>
  );

  return (
    <div className={`min-h-screen ${showOpen ? "bg-slate-950 text-white" : "bg-slate-50"}`}>
      <header className="bg-hh-dark text-white">
        <div className={`mx-auto flex ${editing ? "max-w-3xl" : showOpen ? "max-w-4xl" : "max-w-5xl"} flex-wrap items-center justify-between gap-3 px-4 py-6`}>
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
              {editing ? editLabel : showOpen ? "Flashlight Show" : isEvent ? "Event" : "Payment campaign"}
            </p>
            <h1 className="text-2xl font-extrabold">{campaign.title}</h1>
            {campaign.activityName ? (
              <p className="mt-1 text-base text-white/90">
                {campaign.activityName}
              </p>
            ) : null}
            <p className="mt-1 text-sm text-white/80">
              {teamName} · {schoolName}
            </p>
            <p className="mt-1 text-xs text-white/70">
              Payment collection — not fundraising.
            </p>
          </div>
          {editing || showOpen ? (
            <button
              type="button"
              onClick={closeEditor}
              className="rounded-md border border-white/20 px-3 py-2 text-sm hover:bg-white/10"
            >
              {isEvent ? "← Back to Event" : "← Back to Campaign"}
            </button>
          ) : null}
        </div>
      </header>

      <UnsavedChangesGuard dirty={editDirty} />
      {editing ? (
        <main className="mx-auto max-w-3xl px-4 py-8">
            <section aria-label={editLabel} className="rounded-xl border bg-white p-5 sm:p-6">
              <div className="space-y-4">
                <div>
                  <Label>{isEvent ? "Event name" : "Campaign name"}</Label>
                  <Input
                    className="mt-1"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                  />
                </div>
                {campaign.kind === "event" ? (
                  <ToggleSwitch
                    id="free-event-edit"
                    checked={editFreeEvent}
                    onCheckedChange={setEditFreeEvent}
                    label="Free Event"
                    info="Guests get an admit code when they join. No payment."
                    description={
                      editFreeEvent
                        ? "On — new guests get an admit code when they join. No ticket payment."
                        : "Off — new guests pay the ticket price before they receive an admit code."
                    }
                  />
                ) : null}
                <div>
                  <Label>
                    {campaign.kind === "event"
                      ? editPasses.doubleEnabled && !editFreeEvent
                        ? "Single ticket price ($)"
                        : "Ticket price per person ($)"
                      : "Amount due per participant ($)"}
                  </Label>
                  {campaign.kind === "event" && editFreeEvent ? (
                    <p className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-hh-dark">
                      Free — $0.00
                    </p>
                  ) : (
                    <div className="relative mt-1">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
                        $
                      </span>
                      <Input
                        className="pl-7"
                        inputMode="decimal"
                        value={editAmountDue}
                        onChange={(e) =>
                          setEditAmountDue(e.target.value.replace(/[^0-9.]/g, ""))
                        }
                        placeholder="75.00"
                      />
                    </div>
                  )}
                  {campaign.kind !== "event" ? (
                    <p className="mt-1 text-xs text-slate-500">
                      Minimum ${MIN_DONATION_DOLLARS.toFixed(2)}
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-slate-500">
                    Applies to new participant join links. Existing personal links
                    keep the amount they were created with.
                  </p>
                </div>
                {campaign.kind === "event" ? (
                  <div>
                    <Label><LabelWithInfo info="Stops new tickets when this many are issued. Leave blank for no limit.">Ticket limit (optional)</LabelWithInfo></Label>
                    <Input
                      className="mt-1"
                      inputMode="numeric"
                      value={editMaxTickets}
                      onChange={(e) =>
                        setEditMaxTickets(e.target.value.replace(/[^0-9]/g, ""))
                      }
                      placeholder="No limit"
                    />
                    <p className="mt-1 text-xs text-slate-500">
                      Leave blank for no cap. Used tickets count until they are
                      refunded or revoked.
                    </p>
                  </div>
                ) : null}
                {isEvent && editFreeEvent ? (
                  <ToggleSwitch id="verify-email-edit" checked={editVerifiedOn} onCheckedChange={setEditVerified}
                    label="Require verified email" info="Only people with a verified email can receive a ticket. One ticket per email." description={verifiedEmailSettingCopy(editVerifiedOn)} />
                ) : null}
                {isEvent ? (
                  <div>
                    <Label>Event date</Label>
                    <Input
                      className="mt-1"
                      type="date"
                      value={editEventDate}
                      onChange={(e) => setEditEventDate(e.target.value)}
                    />
                  </div>
                ) : null}
                <details open className="rounded-lg border border-slate-200 p-4">
                  <summary className="cursor-pointer text-sm font-semibold text-hh-dark">
                    More options
                  </summary>
                  <div className="mt-3 space-y-4">
                    <div>
                      <Label>Team / club / activity (optional)</Label>
                      <Input
                        className="mt-1"
                        value={editActivityName}
                        onChange={(e) => setEditActivityName(e.target.value)}
                        placeholder="Varsity Soccer"
                      />
                    </div>
                    <div>
                      <Label>Description (optional)</Label>
                      <Input
                        className="mt-1"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                      />
                    </div>
                    {isEvent && !editFreeEvent ? (
                      <EventPassSettingsFields idPrefix="edit" value={editPasses} onChange={setEditPasses} editing />
                    ) : null}
                    {isEvent ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div>
                          <Label>Start time (optional)</Label>
                          <Input
                            className="mt-1"
                            type="time"
                            value={editEventStartTime}
                            onChange={(e) => setEditEventStartTime(e.target.value)}
                          />
                        </div>
                        <div>
                          <Label><LabelWithInfo info="The event closes and unused tickets expire after this time. Leave blank to close at 11:59pm Central.">Finish time (optional)</LabelWithInfo></Label>
                          <Input
                            className="mt-1"
                            type="time"
                            value={editEventFinishTime}
                            onChange={(e) => setEditEventFinishTime(e.target.value)}
                          />
                          <p className="mt-1 text-xs text-slate-500">
                            If blank, the event stays Active through 11:59pm Central,
                            then closes.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div>
                          <Label><LabelWithInfo info="Payments open at 12:01am Central on this date. Leave blank to open right away.">Start date (optional)</LabelWithInfo></Label>
                          <Input
                            className="mt-1"
                            type="date"
                            value={editStartDate}
                            onChange={(e) => setEditStartDate(e.target.value)}
                          />
                        </div>
                        <div>
                          <Label><LabelWithInfo info="The campaign stays open through 11:59pm Central, then closes. Leave blank to close it yourself.">End date (optional)</LabelWithInfo></Label>
                          <Input
                            className="mt-1"
                            type="date"
                            value={editEndDate}
                            onChange={(e) => setEditEndDate(e.target.value)}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </details>
                {err && noteAt === "edit" ? (
                  <p className="text-sm text-red-600" role="alert">
                    {err}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2 border-t pt-4">
                <Button
                  disabled={pending}
                  onClick={() =>
                    runIn("edit", async () => {
                      const amountDue =
                        campaign.kind === "event" && editFreeEvent
                          ? 0
                          : Number(editAmountDue);
                      if (
                        !(campaign.kind === "event" && editFreeEvent) &&
                        (!Number.isFinite(amountDue) || amountDue <= 0)
                      ) {
                        throw new Error(
                          campaign.kind === "event"
                            ? "Enter a ticket price, or turn on Free Event."
                            : "Enter the amount due per participant."
                        );
                      }
                      await updatePaymentCampaign({
                        paymentAccountId,
                        campaignId: campaign.id,
                        title: editTitle,
                        activityName: editActivityName || null,
                        description: editDesc,
                        amountDue,
                        freeEvent: campaign.kind === "event" && editFreeEvent,
                        requireVerifiedEmail: isEvent && editFreeEvent ? editVerified : undefined,
                        maxTickets:
                          campaign.kind === "event"
                            ? editMaxTickets.trim()
                              ? Number(editMaxTickets)
                              : null
                            : undefined,
                        startDate: isEvent ? null : editStartDate || null,
                        endDate: isEvent ? null : editEndDate || null,
                        eventDate: isEvent ? editEventDate || null : null,
                        eventStartTime: isEvent
                          ? editEventStartTime || null
                          : null,
                        eventFinishTime: isEvent
                          ? editEventFinishTime || null
                          : null,
                        passSettings: isEvent ? eventPassSettingsFromDraft(editPasses, amountDue) : null,
                      });
                      router.refresh();
                      setEditSavedMsg(
                        isEvent ? "Event updated." : "Payment campaign updated."
                      );
                      return "";
                    })
                  }
                >
                  {pending ? "Saving…" : "Save Changes"}
                </Button>
                <Button type="button" variant="outline" disabled={pending} onClick={closeEditor}>
                  Cancel
                </Button>
                </div>
                {editSavedMsg ? (
                  <p className="text-sm text-emerald-700" role="status">
                    {editSavedMsg}
                  </p>
                ) : null}
              </div>
            </section>
            <section className="rounded-xl border bg-white p-5 sm:p-6">
              <h2 className="font-semibold text-hh-dark">{logoLabel}</h2>
              {logoFields}
            </section>
        </main>
      ) : null}

      {/* Stays mounted behind the other screens so a running flashlight show keeps going. */}
      <main hidden={editing} className={showOpen ? "" : "mx-auto max-w-5xl space-y-4 px-4 py-8"}>
        <div hidden={showOpen} className="space-y-4">
        {isEvent ? (
          <section className="rounded-xl border border-hh-primary/30 bg-white p-5">
            <h2 className="font-semibold text-hh-dark">Event controls</h2>
            <p className="mt-1 text-sm text-slate-600">
              Use these on event night. Share tickets, scan at the door, approve waiting guests, then end the event after everyone has arrived.
            </p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <a
                href="#share-tickets"
                className="inline-flex items-center justify-center rounded-md bg-hh-primary px-3 py-2.5 text-sm font-semibold text-white hover:bg-hh-primary/90"
              >
                Share tickets
              </a>
              <Link
                href={`/org/payments/c/${encodeURIComponent(campaign.id)}/check-in`}
                className="inline-flex items-center justify-center rounded-md bg-hh-dark px-3 py-2.5 text-sm font-semibold text-white hover:bg-hh-dark/90"
              >
                Door check-in
              </Link>
              {passDashboard && (passDashboard.settings.doubleEnabled || hasDouble) ? (
                <a
                  href="#pending-guest-approvals"
                  className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-hh-dark hover:bg-slate-50"
                >
                  Approve guests{pendingCount ? ` (${pendingCount})` : ""}
                </a>
              ) : null}
              {isAdmin && campaign.status === "open" ? (
                <button
                  type="button"
                  disabled={pending}
                  className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-hh-dark hover:bg-slate-50"
                  onClick={() => {
                    if (!window.confirm(END_EVENT_CONFIRM)) return;
                    run(async () => {
                      await closePaymentCampaign({
                        paymentAccountId,
                        campaignId: campaign.id,
                      });
                      router.refresh();
                      return "Event ended.";
                    });
                  }}
                >
                  End Event
                </button>
              ) : null}
            </div>
          </section>
        ) : null}

        <section id="share-tickets" className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold text-hh-dark">
            {justCreated
              ? isEvent
                ? "Share this event"
                : "Share this campaign"
              : campaign.kind === "event"
                ? "Ticket Join Link"
                : "Participant Join Link"}
          </h2>
          {justCreated ? (
            <p className="mt-1 text-sm font-medium text-emerald-800">
              Created. Copy the link or show the QR code. That is the next step.
            </p>
          ) : null}
          <p className="mt-1 text-sm text-slate-600">
            {campaign.kind === "event"
              ? freeEvent
                ? "Share this so each guest can join and receive a one-time admit code. This is a free event — no payment."
                : "Share this so each guest can enter their name and pay. After payment they receive a one-time admit code for the door."
              : "Share this so each participant gets a personal pay link for the preset amount due, credited to their name on this campaign."}
          </p>
          {campaign.amountDue != null ? (
            <p className="mt-2 text-sm font-semibold tabular-nums text-hh-dark">
              {freeEvent
                ? `Free Event — $0.00 · Require verified email: ${
                    eventRequiresVerifiedEmail({ kind: "event", amount_due: 0, max_tickets: campaign.maxTickets, require_verified_email: campaign.requireVerifiedEmail }) ? "On" : "Off"
                  }`
                : passDashboard?.settings.doubleEnabled && passDashboard.settings.doublePrice != null
                ? `Single ticket: $${campaign.amountDue.toFixed(2)} · Double ticket: $${passDashboard.settings.doublePrice.toFixed(2)}`
                : `Amount due per participant: $${campaign.amountDue.toFixed(2)}`}
            </p>
          ) : (
            <p className="mt-2 text-sm text-amber-800">
              {isAdmin ? (
                <>
                  Set an amount due in{" "}
                  <button type="button" onClick={openEditor} className="font-semibold underline">
                    {editLabel}
                  </button>{" "}
                  before participants can join.
                </>
              ) : (
                "The account admin needs to set an amount due before participants can join."
              )}
            </p>
          )}
          {campaign.joinCode ? (
            <div className="mt-4">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <p className="rounded-md bg-slate-100 px-3 py-1.5 font-mono text-lg font-semibold tracking-wider text-hh-dark">
                {campaign.joinCode}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(joinUrl(campaign.joinCode!))
                      .then(() => {
                        setJoinCopied(true);
                        setTimeout(() => setJoinCopied(false), 2000);
                      })
                  }
                >
                  {joinCopied ? "Copied" : "Copy Join Link"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  aria-expanded={qrOpen}
                  aria-controls="join-qr"
                  onClick={() => setQrOpen((open) => !open)}
                >
                  {qrOpen ? "Hide QR" : "Show QR"}
                </Button>
                <CopyQrButton
                  qrSrc={`/api/qr?url=${encodeURIComponent(joinUrl(campaign.joinCode))}`}
                />
                <a
                  className="ml-1 inline-flex items-center text-sm text-hh-primary underline"
                  href={joinUrl(campaign.joinCode)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open
                </a>
              </div>
              </div>
              {qrOpen ? (
              <div id="join-qr" className="mt-4 flex flex-wrap items-start gap-4 border-t pt-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/qr?url=${encodeURIComponent(joinUrl(campaign.joinCode))}`}
                  alt={
                    campaign.kind === "event"
                      ? "QR code for the event ticket join link"
                      : "QR code for the payment campaign join link"
                  }
                  width={220}
                  height={220}
                  className="rounded-lg border border-slate-200 bg-white"
                />
                <div className="space-y-2 text-sm text-slate-600">
                  <p className="font-medium text-hh-dark">
                    {campaign.kind === "event"
                      ? "Scan to open the ticket join page"
                      : "Scan to open the payment join page"}
                  </p>
                  <p>
                    Display this QR or share it so participants can join from
                    the Heart & Hustle app or their phone camera.
                  </p>
                  <p className="break-all text-slate-700">{joinUrl(campaign.joinCode)}</p>
                </div>
              </div>
              ) : null}
            </div>
          ) : (
            <Button
              className="mt-3"
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  await ensurePaymentCampaignHasJoinCode({
                    paymentAccountId,
                    campaignId: campaign.id,
                  });
                  router.refresh();
                  return "Join Code created.";
                })
              }
            >
              Generate join code
            </Button>
          )}
        </section>

        <section className="rounded-xl border bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                <StatusBadge status={displayStatus} />
                <span>
                  {isEvent ? "Event" : "Campaign"} total ${campaign.campaignTotal.toFixed(2)} · Current
                  net ${campaign.netBalance.toFixed(2)}
                </span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {isEvent
                  ? formatEventSchedule({
                      eventDate: campaign.eventDate,
                      eventStartTime: campaign.eventStartTime,
                      eventFinishTime: campaign.eventFinishTime,
                    })
                  : campaign.startDate || campaign.endDate
                    ? formatShortUsDateRange(campaign.startDate, campaign.endDate)
                    : "No start/end dates"}
              </p>
              {campaign.description ? (
                <p className="mt-2 text-sm text-slate-700">
                  {campaign.description}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {campaign.kind === "event" ? (
                <Link
                  href={`/org/payments/c/${encodeURIComponent(campaign.id)}/check-in`}
                  className="inline-flex items-center rounded-md bg-hh-primary px-3 py-2 text-sm font-semibold text-white hover:bg-hh-primary/90"
                >
                  Door Check-in
                </Link>
              ) : null}
              {isAdmin ? (
                <button
                  type="button"
                  onClick={openEditor}
                  className="inline-flex items-center rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-hh-dark hover:bg-slate-50"
                >
                  {editLabel}
                </button>
              ) : null}
              <a
                className="inline-flex items-center rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-hh-dark hover:bg-slate-50"
                href={`/api/org/payment-campaign-export?campaignId=${encodeURIComponent(campaign.id)}`}
              >
                Download CSV
              </a>
              {isAdmin && campaign.status === "closed" && campaign.netBalance > 0 ? (
                <Button
                  className="bg-hh-primary text-white"
                  disabled={pending}
                  onClick={() => setPayoutOpen(true)}
                >
                  Get Payout
                </Button>
              ) : null}
              {isAdmin && campaign.status === "open" ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() => {
                    if (isEvent && !window.confirm(END_EVENT_CONFIRM)) return;
                    run(async () => {
                      await closePaymentCampaign({
                        paymentAccountId,
                        campaignId: campaign.id,
                      });
                      router.refresh();
                      return isEvent ? "Event ended." : "Campaign closed.";
                    });
                  }}
                >
                  {isEvent ? "End Event" : "Close Campaign"}
                </Button>
              ) : null}
              {isAdmin && campaign.status === "closed" ? (
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      await reopenPaymentCampaign({
                        paymentAccountId,
                        campaignId: campaign.id,
                      });
                      router.refresh();
                      return isEvent ? "Event reopened." : "Campaign reopened.";
                    })
                  }
                >
                  {isEvent ? "Reopen Event" : "Reopen Campaign"}
                </Button>
              ) : null}
            </div>
          </div>

          {note("top")}
        </section>

        {passDashboard && (passDashboard.settings.doubleEnabled || hasDouble) ? (
          <PendingGuestApprovals dashboard={passDashboard} campaignId={campaign.id} />
        ) : null}

        {campaign.kind === "event" ? (
          <CollapsibleSection title="Ticket Holders" summary={ticketCount}>
              <p className="text-sm text-slate-600">
                Everyone who has a ticket for this event, including purchased,
                free, and comp tickets.
              </p>
              {allPasses.length > 0 ? (
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Filter ticket holders">
                    {(
                      [
                        ["all", "All", true],
                        ["pending", `Pending Guest Approvals (${pendingCount})`, hasDouble],
                        ["double", "Double tickets", hasDouble],
                        ["student", "Free Student Pass", hasStudent],
                      ] as const
                    )
                      .filter(([, , show]) => show)
                      .map(([value, label]) => (
                        <Button
                          key={value}
                          type="button"
                          size="sm"
                          variant={holderFilter === value ? "default" : "secondary"}
                          aria-pressed={holderFilter === value}
                          onClick={() => setHolderFilter(value)}
                        >
                          {label}
                        </Button>
                      ))}
                  </div>
                  <Input
                    className="max-w-sm"
                    aria-label="Search ticket holders"
                    placeholder="Search by name"
                    value={holderSearch}
                    onChange={(e) => setHolderSearch(e.target.value)}
                  />
                  <PassActionNote action={passAction} />
                </div>
              ) : null}
              {note("holders")}
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-2 py-2">Name</th>
                      <th className="px-2 py-2">Type</th>
                      <th className="px-2 py-2">Admit code</th>
                      <th className="px-2 py-2">Status</th>
                      <th className="px-2 py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(campaign.eventTickets ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-2 py-4 text-slate-500">
                          No tickets have been issued yet.
                        </td>
                      </tr>
                    ) : visibleHolders.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-2 py-4 text-slate-500">
                          No ticket holders match this filter.
                        </td>
                      </tr>
                    ) : (
                      visibleHolders.map((ticket) => {
                        const pass = passById.get(ticket.id);
                        const isGuest = pass?.kind === "double_guest";
                        return (
                        <tr
                          key={ticket.id}
                          className={
                            pass?.orderId
                              ? `align-top bg-slate-50 ${isGuest && holderFilter !== "pending" ? "" : "border-t-2 border-slate-300"}`
                              : "border-t align-top"
                          }
                        >
                          <td className={`px-2 py-2 ${pass?.orderId ? "border-l-4 border-l-hh-primary" : ""} ${isGuest ? "pl-6" : ""}`}>
                            <p className="font-medium text-hh-dark">
                              {ticket.holderName}
                            </p>
                            {pass ? <PassHolderInfo pass={pass} /> : null}
                            {ticket.email && !isGuest ? (
                              <p className="text-xs text-slate-500">
                                {ticket.email}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-2 py-2 capitalize text-slate-700">
                            {pass
                              ? passTypeLabel(pass)
                              : ticket.ticketType === "comp"
                              ? "Comp"
                              : ticket.ticketType === "free"
                                ? "Free"
                                : "Purchased"}
                          </td>
                          <td className="px-2 py-2 font-mono text-xs">
                            {pass?.approvalStatus === "pending" || pass?.approvalStatus === "declined"
                              ? "Locked"
                              : formatAdmitCodeDisplay(ticket.admitCode)}
                          </td>
                          <td className="px-2 py-2 text-slate-600">
                            {ticket.refunded
                              ? "Refunded"
                              : ticket.status === "checked_in"
                                ? "Checked in"
                                : "Issued"}
                          </td>
                          <td className="px-2 py-2">
                            <div className="flex flex-wrap gap-2">
                              {pass ? (
                                <PassRowActions
                                  pass={pass}
                                  action={passAction}
                                  refund={
                                    isAdmin && ticket.canRefund && ticket.paymentId
                                      ? { paymentAccountId, campaignId: campaign.id, paymentId: ticket.paymentId }
                                      : null
                                  }
                                />
                              ) : null}
                              {!isGuest &&
                              ticket.ticketType === "purchased" &&
                              ticket.participantId &&
                              ticket.email &&
                              !ticket.refunded ? (
                                <button
                                  type="button"
                                  className="text-hh-primary underline"
                                  disabled={pending}
                                  onClick={() =>
                                    runIn("holders", async () =>
                                      resendPaidEventTicket({
                                        campaignId: campaign.id,
                                        participantId: ticket.participantId!,
                                      })
                                    )
                                  }
                                >
                                  Resend ticket
                                </button>
                              ) : null}
                              {isAdmin &&
                              !isGuest &&
                              ticket.ticketType === "purchased" &&
                              ticket.paymentId &&
                              !ticket.refunded ? (
                                ticket.canRefund ? (
                                  <button
                                    type="button"
                                    className="text-hh-primary underline"
                                    disabled={pending}
                                    onClick={() => {
                                      if (
                                        !window.confirm(
                                          pass?.orderId
                                            ? DOUBLE_REFUND_CONFIRM
                                            : "Refund this ticket payment? The full amount charged will be returned to the payer."
                                        )
                                      ) {
                                        return;
                                      }
                                      setMsg(null);
setNoteAt("holders");
                                      setErr(null);
                                      start(async () => {
                                        try {
                                          await refundProgramPayment({
                                            paymentAccountId,
                                            campaignId: campaign.id,
                                            paymentId: ticket.paymentId!,
                                          });
                                          setMsg(
                                            "Refund issued. The full amount charged was returned to the payer."
                                          );
                                          router.refresh();
                                        } catch (e: unknown) {
                                          setErr(
                                            e instanceof Error
                                              ? e.message
                                              : "Refund failed."
                                          );
                                        }
                                      });
                                    }}
                                  >
                                    Refund
                                  </button>
                                ) : (
                                  <span
                                    className="text-xs text-slate-500"
                                    title="Issue the refund yourself outside Heart & Hustle after funds were paid out"
                                  >
                                    Refund after payout
                                  </span>
                                )
                              ) : null}
                            </div>
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
          </CollapsibleSection>
        ) : null}

        {campaign.kind === "event" ? (
          <CollapsibleSection title="Checked In" summary={`${checkedInCount} of ${Math.max(validTicketCount, checkedInCount)}`}>
              <p className="text-sm text-slate-600">
                Guests who have already been admitted, with the check-in time and
                admit code.
              </p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-2 py-2">Name</th>
                      <th className="px-2 py-2">Admit code</th>
                      <th className="px-2 py-2">Checked in</th>
                      <th className="px-2 py-2">Entrance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(campaign.checkedInTickets ?? []).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-2 py-4 text-slate-500">
                          No tickets have been checked in yet.
                        </td>
                      </tr>
                    ) : (
                      (campaign.checkedInTickets ?? []).map((ticket) => (
                        <tr key={ticket.id} className="border-t">
                          <td className="px-2 py-2 font-medium text-hh-dark">
                            {ticket.holderName}
                          </td>
                          <td className="px-2 py-2 font-mono text-xs">
                            {formatAdmitCodeDisplay(ticket.admitCode)}
                          </td>
                          <td className="px-2 py-2 text-slate-600">
                            {ticket.checkedInAt
                              ? new Date(ticket.checkedInAt).toLocaleString()
                              : "—"}
                          </td>
                          <td className="px-2 py-2 text-slate-600">
                            {ticket.station || "—"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
          </CollapsibleSection>
        ) : null}

        {campaign.kind !== "event" ? (
        <section className="rounded-xl border bg-white p-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-semibold text-hh-dark">
                Participant Payment Links
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Participants who joined via the {isEvent ? "event" : "campaign"} link, with their
                personal pay link and payment status.
              </p>
            </div>
            <p className="text-sm tabular-nums text-slate-600">
              {campaign.participants.length}{" "}
              {campaign.participants.length === 1
                ? "participant"
                : "participants"}
              {" · "}
              Paid ({participantsPaidCount})
            </p>
          </div>
          <Input
            className="mt-3 max-w-sm"
            aria-label="Search participants"
            placeholder="Search first or last name"
            value={participantSearch}
            onChange={(e) => setParticipantSearch(e.target.value)}
          />
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">First name</th>
                  <th className="px-2 py-2">Last name</th>
                  <th className="px-2 py-2">Contact</th>
                  <th className="px-2 py-2">Paid ({participantsPaidCount})</th>
                  <th className="px-2 py-2">Personal pay link</th>
                </tr>
              </thead>
              <tbody>
                {campaign.participants.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-2 py-5 text-slate-500">
                      No participants have joined yet. Share the participant
                      join link above.
                    </td>
                  </tr>
                ) : visibleParticipants.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-2 py-5 text-slate-500">
                      No participants match this search.
                    </td>
                  </tr>
                ) : (
                  visibleParticipants.map((p) => {
                    const name = personNameFromParts({
                      firstName: p.firstName,
                      lastName: p.lastName,
                      fullName: p.fullName,
                    });
                    return (
                    <tr key={p.id} className="border-t align-top">
                      <td className="px-2 py-3">
                        <p className="font-medium text-hh-dark">{name.firstName || p.fullName}</p>
                        {p.createdAt ? (
                          <p className="mt-0.5 text-xs text-slate-500">
                            Joined {new Date(p.createdAt).toLocaleDateString()}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-2 py-3 font-medium text-hh-dark">
                        {name.lastName || "—"}
                      </td>
                      <td className="px-2 py-3 text-xs text-slate-600">
                        {p.email || p.phone ? (
                          <>
                            {p.email ? <p>{p.email}</p> : null}
                            {p.phone ? <p>{p.phone}</p> : null}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-2 py-3 tabular-nums">
                        {p.complimentary
                          ? p.claimed
                            ? "Comp"
                            : "Revoked"
                          : freeEvent
                            ? p.claimed
                              ? "Claimed"
                              : "Not claimed"
                            : `$${p.paid.toFixed(2)}`}
                      </td>
                      <td className="px-2 py-3">
                        {p.billToken ? (
                          <div className="space-y-1.5">
                            <p className="max-w-xs break-all font-mono text-xs text-slate-700">
                              {payUrl(p.billToken)}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                className="text-hh-primary underline"
                                disabled={pending}
                                onClick={() =>
                                  void navigator.clipboard
                                    .writeText(payUrl(p.billToken!))
                                    .then(() => {
                                      setCopiedParticipantId(p.id);
                                      setTimeout(
                                        () => setCopiedParticipantId(null),
                                        2000
                                      );
                                    })
                                }
                              >
                                {copiedParticipantId === p.id
                                  ? "Copied"
                                  : "Copy"}
                              </button>
                              <a
                                className="text-hh-primary underline"
                                href={`/pay/${encodeURIComponent(p.billToken)}/share`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Share / QR
                              </a>
                              <a
                                className="text-hh-primary underline"
                                href={`/pay/${encodeURIComponent(p.billToken)}/print`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Flyer
                              </a>
                              {campaign.kind === "event" &&
                              !p.complimentary &&
                              p.email &&
                              p.paid > 0 ? (
                                <button
                                  type="button"
                                  className="text-hh-primary underline"
                                  disabled={pending}
                                  onClick={() =>
                                    run(async () =>
                                      resendPaidEventTicket({
                                        campaignId: campaign.id,
                                        participantId: p.id,
                                      })
                                    )
                                  }
                                >
                                  Resend ticket
                                </button>
                              ) : null}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">No link</span>
                        )}
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
        ) : null}

        {campaign.kind !== "event" ? (
        <section className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold text-hh-dark">Payments</h2>
          <p className="mt-1 text-sm text-slate-600">
            Each payment shows the participant and who paid. Account Admins can
            refund a payment while it is still in unsettled balance (not part of
            a pending or completed payout). After payout, refund outside Heart
            &amp; Hustle.
          </p>
          {note("payments")}
          <Input
            className="mt-3 max-w-sm"
            aria-label="Search payments"
            placeholder="Search participant or payer name"
            value={paymentSearch}
            onChange={(e) => setPaymentSearch(e.target.value)}
          />
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">Participant first</th>
                  <th className="px-2 py-2">Participant last</th>
                  <th className="px-2 py-2">Payer first</th>
                  <th className="px-2 py-2">Payer last</th>
                  <th className="px-2 py-2">Amount</th>
                  <th className="px-2 py-2">When</th>
                  <th className="px-2 py-2">Method</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Link</th>
                  {isAdmin ? <th className="px-2 py-2">Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {payments.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isAdmin ? 10 : 9}
                      className="px-2 py-6 text-slate-500"
                    >
                      No payments yet. Share the participant join link above.
                    </td>
                  </tr>
                ) : visiblePayments.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isAdmin ? 10 : 9}
                      className="px-2 py-6 text-slate-500"
                    >
                      No payments match this search.
                    </td>
                  </tr>
                ) : (
                  visiblePayments.map((p) => {
                    const student = personNameFromParts({
                      firstName: p.studentFirstName,
                      lastName: p.studentLastName,
                      fullName: p.studentName,
                    });
                    const payer = personNameFromParts({
                      firstName: p.payerFirstName,
                      lastName: p.payerLastName,
                      fullName: p.payerName,
                    });
                    return (
                    <tr key={p.id} className="border-t">
                      <td className="px-2 py-2 font-medium">{student.firstName || p.studentName}</td>
                      <td className="px-2 py-2 font-medium">{student.lastName || "—"}</td>
                      <td className="px-2 py-2">
                        <p>{payer.firstName || p.payerName}</p>
                      </td>
                      <td className="px-2 py-2">
                        <p>{payer.lastName || "—"}</p>
                        {p.payerEmail ? (
                          <p className="text-xs text-slate-500">{p.payerEmail}</p>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 tabular-nums">
                        ${p.amount.toFixed(2)}
                      </td>
                      <td className="px-2 py-2 text-xs text-slate-600">
                        {p.createdAt
                          ? new Date(p.createdAt).toLocaleString()
                          : "—"}
                      </td>
                      <td className="px-2 py-2 text-xs capitalize text-slate-600">
                        {p.method === "us_bank_account"
                          ? "Bank (ACH)"
                          : p.method === "card"
                            ? "Card"
                            : p.method ?? "—"}
                      </td>
                      <td className="px-2 py-2 text-xs">
                        {p.refundedAt ? (
                          <span className="font-semibold text-slate-600">
                            Refunded
                          </span>
                        ) : p.canRefund ? (
                          <span className="text-emerald-700">Refundable</span>
                        ) : (
                          <span
                            className="text-slate-500"
                            title="Included in a pending or completed payout"
                          >
                            Paid out
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        {p.billToken ? (
                          <a
                            className="text-hh-primary underline"
                            href={payUrl(p.billToken)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                      {isAdmin ? (
                        <td className="px-2 py-2">
                          {p.refundedAt ? (
                            <span className="text-xs text-slate-400">—</span>
                          ) : p.canRefund ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={pending}
                              onClick={() => {
                                if (
                                  !window.confirm(
                                    `Refund the full amount charged to the payer ($${p.amount.toFixed(2)} plus any electronic payment fees)?`
                                  )
                                ) {
                                  return;
                                }
                                setMsg(null);
setNoteAt("payments");
                                setErr(null);
                                start(async () => {
                                  try {
                                    await refundProgramPayment({
                                      paymentAccountId,
                                      campaignId: campaign.id,
                                      paymentId: p.id,
                                    });
                                    setMsg(
                                      "Refund issued. The full amount charged was returned to the payer."
                                    );
                                    router.refresh();
                                  } catch (e: unknown) {
                                    setErr(
                                      e instanceof Error
                                        ? e.message
                                        : "Refund failed."
                                    );
                                  }
                                });
                              }}
                            >
                              Refund
                            </Button>
                          ) : (
                            <span
                              className="text-xs text-slate-500"
                              title="Issue the refund yourself outside Heart & Hustle after funds were paid out"
                            >
                              Not available
                            </span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
        ) : null}

        </div>

        {isEvent ? (
          <LightShowController
            campaignId={campaign.id}
            appBase={appBase}
            panel={{
              open: showOpen,
              initialEnabled: campaign.lightShowEnabled === true,
              initialEnded: displayStatus === "closed",
              onOpen: openShow,
            }}
          />
        ) : null}

        <div hidden={showOpen} className="space-y-4">
        {passDashboard && (passDashboard.studentCode || hasStudent) ? (
          <StudentPassPanel
            dashboard={passDashboard}
            campaignId={campaign.id}
            appBase={appBase}
            eventTitle={campaign.title}
            isAdmin={isAdmin}
          />
        ) : null}

        {campaign.kind === "event" ? (
          <CollapsibleSection title="Comp Tickets" summary={compCount ? `${compCount} issued` : "None issued"}>
            <p className="text-sm text-slate-600">
              Give free admission on this event. Each guest gets a one-time admit
              code by email. The ticket works without an account, and the email
              includes a Save to my account button if they want to keep it in
              My Events.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="comp-name">Guest name</Label>
                <Input
                  id="comp-name"
                  className="mt-1"
                  value={compName}
                  onChange={(e) => setCompName(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="comp-email">Guest email</Label>
                <Input
                  id="comp-email"
                  className="mt-1"
                  type="email"
                  value={compEmail}
                  onChange={(e) => setCompEmail(e.target.value)}
                />
              </div>
            </div>
            <div className="mt-3">
              <Label htmlFor="comp-bulk"><LabelWithInfo info="One guest per line: name, then email. Example: Alex Rivera, alex@example.com">Or paste several guests</LabelWithInfo></Label>
              <textarea
                id="comp-bulk"
                className="mt-1 min-h-[88px] w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                placeholder={"Alex Rivera, alex@example.com\nJordan Lee <jordan@example.com>"}
                value={compBulk}
                onChange={(e) => setCompBulk(e.target.value)}
              />
            </div>
            <Button
              className="mt-3"
              type="button"
              disabled={pending}
              onClick={() =>
                runIn("comp", async () => {
                  const result = await addEventCompTickets({
                    campaignId: campaign.id,
                    guestsText: compBulk,
                    fullName: compName,
                    email: compEmail,
                  });
                  setCompName("");
                  setCompEmail("");
                  setCompBulk("");
                  router.refresh();
                  return result.message;
                })
              }
            >
              Issue Comp Ticket
            </Button>
            {note("comp")}
            <ul className="mt-4 space-y-3">
              {campaign.participants.filter((p) => p.complimentary).length ===
              0 ? (
                <li className="text-sm text-slate-500">
                  No comp tickets yet.
                </li>
              ) : (
                campaign.participants
                  .filter((p) => p.complimentary)
                  .map((p) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-start justify-between gap-2 border-t pt-3 text-sm"
                    >
                      <div>
                        <p className="font-medium text-hh-dark">{p.fullName}</p>
                        <p className="text-xs text-slate-500">
                          {p.email || "No email"}
                          {p.claimed ? " · Ticket ready" : " · Revoked"}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {p.claimed && p.email ? (
                          <button
                            type="button"
                            className="text-hh-primary underline"
                            disabled={pending}
                            onClick={() =>
                              runIn("comp", async () =>
                                resendEventCompTicket({
                                  campaignId: campaign.id,
                                  participantId: p.id,
                                })
                              )
                            }
                          >
                            Resend email
                          </button>
                        ) : null}
                        {p.claimed ? (
                          <button
                            type="button"
                            className="text-red-700 underline"
                            disabled={pending}
                            onClick={() =>
                              runIn("comp", async () =>
                                revokeEventCompTicket({
                                  campaignId: campaign.id,
                                  participantId: p.id,
                                })
                              )
                            }
                          >
                            Revoke
                          </button>
                        ) : null}
                      </div>
                    </li>
                  ))
              )}
            </ul>
          </CollapsibleSection>
        ) : null}

        <CollapsibleSection
          title="Organizers"
          summary={`${organizerCount}${inviteCount ? ` · ${inviteCount} invited` : ""}`}
        >
            <ul className="flex flex-wrap gap-x-10 gap-y-4">
              {campaign.accountAdmin ? (
                <li className="min-w-[12rem]">
                  <p className="text-xs font-medium text-hh-primary">
                    {campaign.accountAdmin.role}
                  </p>
                  <p className="mt-0.5 text-base font-semibold text-hh-dark">
                    {campaign.accountAdmin.name ||
                      campaign.accountAdmin.email ||
                      "Account Admin"}
                  </p>
                  {campaign.accountAdmin.title ? (
                    <p className="mt-0.5 text-sm text-slate-600">
                      {campaign.accountAdmin.title}
                    </p>
                  ) : null}
                  {campaign.accountAdmin.email ? (
                    <a
                      href={`mailto:${campaign.accountAdmin.email}`}
                      className="mt-0.5 block text-sm text-slate-600 hover:text-hh-primary hover:underline"
                    >
                      {campaign.accountAdmin.email}
                    </a>
                  ) : null}
                </li>
              ) : null}
              {campaign.coOrganizers.map((m, i) => (
                <li key={`co-${m.email ?? i}`} className="min-w-[12rem]">
                  <p className="text-xs font-medium text-slate-500">{m.role}</p>
                  <p className="mt-0.5 text-base font-semibold text-hh-dark">
                    {m.name || m.email || "Co-Organizer"}
                  </p>
                  {m.email ? (
                    <a
                      href={`mailto:${m.email}`}
                      className="mt-0.5 block text-sm text-slate-600 hover:text-hh-primary hover:underline"
                    >
                      {m.email}
                    </a>
                  ) : null}
                </li>
              ))}
              {campaign.pendingInvites.map((inv, i) => (
                <li key={`pending-${inv.email}-${i}`} className="min-w-[12rem]">
                  <p className="text-xs font-medium text-amber-700">
                    Invite Pending
                  </p>
                  <p className="mt-0.5 text-base font-semibold text-hh-dark">
                    {inv.email}
                  </p>
                  <p className="mt-0.5 text-sm text-slate-500">
                    Waiting to accept
                  </p>
                </li>
              ))}
              {!campaign.accountAdmin &&
              campaign.coOrganizers.length === 0 &&
              campaign.pendingInvites.length === 0 ? (
                <li className="text-sm text-slate-500">
                  No co-organizers on this {isEvent ? "event" : "campaign"} yet.
                </li>
              ) : null}
            </ul>
          {isAdmin ? (
            <div className="mt-5 border-t pt-5">
              <h3 className="text-sm font-semibold text-hh-dark">Invite Co-Organizers</h3>
              <p className="mt-1 text-xs text-slate-600">
                Account Admin is always a co-organizer. Invite a coach, teacher,
                or staff for this {isEvent ? "event" : "campaign"} only.
                {campaign.kind === "event"
                  ? " For door check-in, invite each scanner. They sign in on their own phone or laptop and can scan at the same time."
                  : ""}
              </p>

              <div className="mt-3 space-y-2">
                <div>
                  <Label htmlFor="invite-emails"><LabelWithInfo info="These people can view this page and help with check-in. Only you can change settings or request a payout.">Emails</LabelWithInfo></Label>
                  <textarea
                    id="invite-emails"
                    className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                    rows={3}
                    value={shareEmails}
                    onChange={(e) => setShareEmails(e.target.value)}
                    placeholder={"coach@school.edu\nteacher@school.edu"}
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Invite multiple people at once — commas or new lines.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  disabled={pending}
                  onClick={() =>
                    runIn("invite", async () => {
                      const emails = shareEmails
                        .split(/[\n,;]+/)
                        .map((e) => e.trim())
                        .filter(Boolean);
                      if (emails.length < 1) {
                        throw new Error("Enter at least one email.");
                      }
                      const res = await invitePaymentCampaignCoOrganizers({
                        paymentAccountId,
                        campaignId: campaign.id,
                        emails,
                      });
                      if (res.inviteUrls[0]) {
                        await navigator.clipboard
                          .writeText(res.inviteUrls[0])
                          .catch(() => undefined);
                      }
                      setShareEmails("");
                      router.refresh();
                      const failed =
                        res.failedEmails.length > 0
                          ? ` Failed: ${res.failedEmails.join(", ")}.`
                          : "";
                      if (res.emailSent) {
                        return `Invited ${res.invitedCount} co-organizer(s).${failed}`;
                      }
                      if (res.emailSkipped) {
                        return `Created ${res.invitedCount} invite(s) (email not configured on server).${failed}`;
                      }
                      return `Created ${res.invitedCount} invite(s).${failed}`;
                    })
                  }
                >
                  Send invite emails
                </Button>
              </div>
              {note("invite")}
            </div>
          ) : null}
        </CollapsibleSection>

        {!isAdmin ? (
          <CollapsibleSection title={logoLabel} summary={campaign.logoUrl ? "Uploaded" : "None"}>
            {logoFields}
          </CollapsibleSection>
        ) : null}
        </div>
      </main>

      <PayoutChooser
        open={payoutOpen}
        onOpenChange={setPayoutOpen}
        grossAmount={campaign.netBalance}
        title={`Get Payout · ${campaign.title}`}
        connectReady={connect.payoutsEnabled}
        pending={pending}
        error={payoutOpen ? err : null}
        onSetupConnect={() =>
          run(async () =>
            redirectToStripeConnect(() =>
              startPaymentAccountConnectOnboarding(paymentAccountId)
            )
          )
        }
        onChoose={(method: PayoutMethod) => {
          setPayoutOpen(false);
          run(async () => {
            const res = await requestCampaignPayout({
              paymentAccountId,
              campaignId: campaign.id,
              method,
            });
            if (res.method === "check") {
              return `Check requested for $${res.netAmount.toFixed(2)} (“${campaign.title}”). We’ll mail it in 2–3 business days.`;
            }
            return `Sent $${res.netAmount.toFixed(2)} to your bank for “${campaign.title}” (fee $${res.feeAmount.toFixed(2)}).`;
          });
        }}
      />
    </div>
  );
}
