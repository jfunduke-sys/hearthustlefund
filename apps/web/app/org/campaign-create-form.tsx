"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { SALES_TAX_ORG_ACKNOWLEDGMENT, verifiedEmailSettingCopy } from "@heart-and-hustle/shared";
import { createPaymentCampaign } from "@/app/actions/payment-campaigns";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { UnsavedChangesGuard } from "@/components/unsaved-changes-guard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LabelWithInfo } from "@/components/ui/info-tip";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import {
  EventPassSettingsFields,
  eventPassDraft,
  eventPassSettingsFromDraft,
} from "@/components/event-pass-settings-fields";

export default function CampaignCreateForm({
  paymentAccountId,
  kind,
}: {
  paymentAccountId: string;
  kind: "payment" | "event";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [activityName, setActivityName] = useState("");
  const [desc, setDesc] = useState("");
  const [amountDue, setAmountDue] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventStartTime, setEventStartTime] = useState("");
  const [eventFinishTime, setEventFinishTime] = useState("");
  const [coEmails, setCoEmails] = useState("");
  const [freeEvent, setFreeEvent] = useState(false);
  const [maxTickets, setMaxTickets] = useState("");
  const [requireVerified, setRequireVerified] = useState<boolean | null>(null);
  const verifiedOn = requireVerified ?? Number(maxTickets) > 0;
  const [lightShowEnabled, setLightShowEnabled] = useState(false);
  const [passDraft, setPassDraft] = useState(() => eventPassDraft());
  const [created, setCreated] = useState(false);
  const isEvent = kind === "event";
  const dirty =
    !created &&
    (
    Boolean(
      title.trim() ||
        activityName.trim() ||
        desc.trim() ||
        amountDue.trim() ||
        startDate ||
        endDate ||
        eventDate ||
        eventStartTime ||
        eventFinishTime ||
        coEmails.trim() ||
        maxTickets.trim() ||
        freeEvent ||
        lightShowEnabled ||
        requireVerified !== null
    ) ||
      (isEvent &&
        JSON.stringify(passDraft) !== JSON.stringify(eventPassDraft())));

  return (
    <div className="min-h-screen bg-slate-50">
      <UnsavedChangesGuard dirty={dirty} />
      <header className="bg-hh-dark text-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
              {isEvent ? "Events" : "Payment Campaigns"}
            </p>
            <h1 className="text-2xl font-extrabold">
              {isEvent ? "Create New Event" : "Create New Payment Campaign"}
            </h1>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
        <section className="rounded-xl border bg-white p-5">
          <p className="text-sm text-slate-600">
            {isEvent
              ? "Sell tickets or run a free event, then scan admit codes at the door. Ticket sales start when you share the join code, and stop when the event is closed."
              : "Collect dues, fees, trip payments, and other program payments. This is not fundraising."}
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Need a walkthrough? Open Tutorials from the Account menu on your
            Organizer Dashboard.
          </p>

          {isEvent ? (
            <ToggleSwitch
              className="mt-4"
              id="free-event-create"
              checked={freeEvent}
              onCheckedChange={setFreeEvent}
              label="Free Event"
              info="Guests get an admit code when they join. No payment."
              description={
                freeEvent
                  ? "On — guests get an admit code when they join. No ticket payment."
                  : "Off — guests pay the ticket price before they receive an admit code."
              }
            />
          ) : null}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <Label>{isEvent ? "Event name" : "Campaign name"}</Label>
              <Input
                className="mt-1"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isEvent ? "Winter concert" : "Spring field trip"}
              />
            </div>
            <div>
              <Label>
                {isEvent
                  ? passDraft.doubleEnabled && !freeEvent
                    ? "Single ticket price ($)"
                    : "Ticket price per person ($)"
                  : "Amount due per participant ($)"}
              </Label>
              {isEvent && freeEvent ? (
                <p className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-hh-dark">
                  Free — $0.00
                </p>
              ) : (
                <div className="relative mt-1">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">$</span>
                  <Input
                    className="pl-7"
                    inputMode="decimal"
                    value={amountDue}
                    onChange={(e) =>
                      setAmountDue(e.target.value.replace(/[^0-9.]/g, ""))
                    }
                    placeholder="75.00"
                  />
                </div>
              )}
              {!isEvent ? (
                <p className="mt-1 text-xs text-slate-500">
                  Minimum ${MIN_DONATION_DOLLARS.toFixed(2)}
                </p>
              ) : null}
            </div>
            {isEvent ? (
              <div>
                <Label><LabelWithInfo info="Stops new tickets when this many are issued. Leave blank for no limit.">Ticket limit (optional)</LabelWithInfo></Label>
                <Input
                  className="mt-1"
                  inputMode="numeric"
                  value={maxTickets}
                  onChange={(e) =>
                    setMaxTickets(e.target.value.replace(/[^0-9]/g, ""))
                  }
                  placeholder="No limit"
                />
              </div>
            ) : null}
            {isEvent ? (
              <div>
                <Label>Event date</Label>
                <Input
                  className="mt-1"
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  required
                />
                <p className="mt-1 text-xs text-slate-500">
                  Required. Status is Open before this date and Active on this
                  date.
                </p>
              </div>
            ) : null}
          </div>

          {isEvent && freeEvent ? (
            <div className="mt-4 rounded-lg border border-slate-200 p-4">
              <ToggleSwitch id="verify-email-create" checked={verifiedOn} onCheckedChange={setRequireVerified}
                label="Require verified email" info="Only people with a verified email can receive a ticket. One ticket per email." description={verifiedEmailSettingCopy(verifiedOn)} />
            </div>
          ) : null}

          <details open className="mt-4 rounded-lg border border-slate-200 p-4">
            <summary className="cursor-pointer text-sm font-semibold text-hh-dark">
              More options
            </summary>
            <p className="mt-2 text-xs text-slate-500">
              Optional. You can change these later.
            </p>

            <div className="mt-3">
              <Label>Team / club / activity (optional)</Label>
              <Input
                className="mt-1"
                value={activityName}
                onChange={(e) => setActivityName(e.target.value)}
                placeholder="Varsity Soccer"
              />
            </div>
            <div className="mt-3">
              <Label>Description (optional)</Label>
              <Input
                className="mt-1"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
              />
            </div>

            {isEvent && !freeEvent ? (
              <EventPassSettingsFields idPrefix="create" value={passDraft} onChange={setPassDraft} />
            ) : null}

            {isEvent ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Start time (optional)</Label>
                  <Input
                    className="mt-1"
                    type="time"
                    value={eventStartTime}
                    onChange={(e) => setEventStartTime(e.target.value)}
                  />
                </div>
                <div>
                  <Label><LabelWithInfo info="The event closes and unused tickets expire after this time. Leave blank to close at 11:59pm Central.">Finish time (optional)</LabelWithInfo></Label>
                  <Input
                    className="mt-1"
                    type="time"
                    value={eventFinishTime}
                    onChange={(e) => setEventFinishTime(e.target.value)}
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    If blank, the event stays Active through 11:59pm Central, then
                    closes.
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <Label><LabelWithInfo info="Payments open at 12:01am Central on this date. Leave blank to open right away.">Start date (optional)</LabelWithInfo></Label>
                  <Input
                    className="mt-1"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </div>
                <div>
                  <Label><LabelWithInfo info="The campaign stays open through 11:59pm Central, then closes. Leave blank to close it yourself.">End date (optional)</LabelWithInfo></Label>
                  <Input
                    className="mt-1"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </div>
              </div>
            )}

            {isEvent ? (
              <div className="mt-4 rounded-lg border border-slate-200 p-4">
                <ToggleSwitch
                  id="light-show-create"
                  checked={lightShowEnabled}
                  onCheckedChange={setLightShowEnabled}
                  label="Flashlight show"
                  info="Tickets get a link so guests can join a phone flashlight show you control from the event page."
                  description={
                    lightShowEnabled
                      ? "On — tickets include the Join the flashlight show link from the start. You run the show from the event page."
                      : "Off — you can turn this on later from the event page."
                  }
                />
              </div>
            ) : null}

            <div className="mt-3">
              <Label><LabelWithInfo info="These people can view this event or campaign and help with check-in. Only you can change settings or request a payout.">Co-Organizer Emails (optional)</LabelWithInfo></Label>
              <textarea
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                rows={3}
                value={coEmails}
                onChange={(e) => setCoEmails(e.target.value)}
                placeholder={"coach@school.edu\nteacher@school.edu"}
              />
              <p className="mt-1 text-xs text-slate-500">
                One or more emails, separated by commas or new lines. Each gets
                access to this {isEvent ? "event" : "campaign"} only.
                {isEvent
                  ? " Invite door staff so they can scan tickets at each entrance."
                  : ""}
              </p>
            </div>
          </details>

          {!(isEvent && freeEvent) ? (
            <p className="mt-3 text-xs text-slate-500">
              {SALES_TAX_ORG_ACKNOWLEDGMENT}
            </p>
          ) : null}

          {err ? <p className="mt-3 text-sm text-red-600">{err}</p> : null}

          <Button
            className="mt-4 bg-hh-primary text-white"
            disabled={pending}
            onClick={() =>
              start(async () => {
                setErr(null);
                try {
                  const due = isEvent && freeEvent ? 0 : Number(amountDue);
                  if (
                    !(isEvent && freeEvent) &&
                    (!Number.isFinite(due) || due <= 0)
                  ) {
                    throw new Error(
                      isEvent
                        ? "Enter a ticket price, or turn on Free Event."
                        : "Enter the amount due per participant."
                    );
                  }
                  if (isEvent && !eventDate) {
                    throw new Error("Enter the event date.");
                  }
                  const res = await createPaymentCampaign({
                    paymentAccountId,
                    title,
                    activityName: activityName || null,
                    description: desc,
                    amountDue: due,
                    freeEvent: isEvent && freeEvent,
                    requireVerifiedEmail: isEvent && freeEvent ? requireVerified : null,
                    maxTickets:
                      isEvent && maxTickets.trim()
                        ? Number(maxTickets)
                        : null,
                    startDate: isEvent ? null : startDate || null,
                    endDate: isEvent ? null : endDate || null,
                    eventDate: isEvent ? eventDate : null,
                    eventStartTime: isEvent ? eventStartTime || null : null,
                    eventFinishTime: isEvent ? eventFinishTime || null : null,
                    payerCoversEpf: true,
                    coOrganizerEmails: coEmails
                      ? coEmails.split(/[\n,;]+/)
                      : [],
                    kind,
                    lightShowEnabled: isEvent && lightShowEnabled,
                    passSettings: isEvent ? eventPassSettingsFromDraft(passDraft, due) : null,
                  });
                  setCreated(true);
                  router.replace(`/org/payments/c/${encodeURIComponent(res.id)}?created=1`);
                  router.refresh();
                } catch (e) {
                  setErr(e instanceof Error ? e.message : "Could not create.");
                }
              })
            }
          >
            {isEvent ? "Create Event" : "Create Payment Campaign"}
          </Button>
        </section>
      </main>
    </div>
  );
}
