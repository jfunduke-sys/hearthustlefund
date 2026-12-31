"use client";

import { MAX_DOUBLE_MEMO_LENGTH, parseEventPassSettings, type EventPassSettings } from "@heart-and-hustle/shared";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LabelWithInfo } from "@/components/ui/info-tip";
import { ToggleSwitch } from "@/components/ui/toggle-switch";

export type EventPassDraft = {
  doubleEnabled: boolean;
  doublePrice: string;
  doubleMemo: string;
  studentEnabled: boolean;
  studentCap: string;
};

export function eventPassDraft(s?: EventPassSettings | null): EventPassDraft {
  return {
    doubleEnabled: s?.doubleEnabled === true,
    doublePrice: s?.doublePrice != null ? String(s.doublePrice) : "",
    doubleMemo: s?.doubleMemo ?? "",
    studentEnabled: s?.studentEnabled === true,
    studentCap: s?.studentCap != null ? String(s.studentCap) : "",
  };
}

/** Validates the form and throws a message the organizer can act on. */
export function eventPassSettingsFromDraft(draft: EventPassDraft, amountDue: number): EventPassSettings {
  const parsed = parseEventPassSettings(amountDue > 0 ? draft : null, { kind: "event", amountDue });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

export function EventPassSettingsFields({
  idPrefix,
  value,
  onChange,
  editing = false,
}: {
  idPrefix: string;
  value: EventPassDraft;
  onChange: (next: EventPassDraft) => void;
  editing?: boolean;
}) {
  const set = (patch: Partial<EventPassDraft>) => onChange({ ...value, ...patch });
  return (
    <div className="mt-4 space-y-4">
      <div className="space-y-4 rounded-lg border border-slate-200 p-4">
        <ToggleSwitch
          id={`${idPrefix}-double`}
          checked={value.doubleEnabled}
          onCheckedChange={(doubleEnabled) => set({ doubleEnabled })}
          label="Allow double ticket purchases"
          info="One payment covers two people. Each person gets their own pass and checks in separately."
          description={
            value.doubleEnabled
              ? "On — buyers can choose Single or Double. A double ticket gives two people their own passes."
              : "Off — buyers purchase one ticket per person."
          }
        />
        {value.doubleEnabled ? (
          <>
            <div>
              <Label htmlFor={`${idPrefix}-double-price`}><LabelWithInfo info="Enter the full price for both people. We do not calculate a discount for you.">Double ticket price ($)</LabelWithInfo></Label>
              <div className="relative mt-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">$</span>
                <Input
                  id={`${idPrefix}-double-price`}
                  className="pl-7"
                  inputMode="decimal"
                  required
                  value={value.doublePrice}
                  onChange={(e) => set({ doublePrice: e.target.value.replace(/[^0-9.]/g, "") })}
                  placeholder="Full price for two people"
                />
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Required. Enter the total price for the pair. Guests from another school need your
                approval before their pass works.
              </p>
            </div>
            <div>
              <Label htmlFor={`${idPrefix}-double-memo`}><LabelWithInfo info="Shown to buyers bringing a guest from another school until you approve that guest.">Approval memo (optional)</LabelWithInfo></Label>
              <textarea
                id={`${idPrefix}-double-memo`}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                rows={3}
                maxLength={MAX_DOUBLE_MEMO_LENGTH}
                value={value.doubleMemo}
                onChange={(e) => set({ doubleMemo: e.target.value })}
                placeholder="Turn in a signed guest permission slip to the front office by Friday."
              />
              <p className="mt-1 flex justify-between gap-3 text-xs text-slate-500">
                <span>
                  Shown on the ticket for buyers bringing a guest from another school, until you approve
                  that guest. You can include a link to a form.
                  {editing ? " Edits also update tickets already waiting for approval." : ""}
                </span>
                <span className="shrink-0 tabular-nums">
                  {value.doubleMemo.length}/{MAX_DOUBLE_MEMO_LENGTH}
                </span>
              </p>
            </div>
          </>
        ) : null}
        {editing ? (
          <p className="text-xs text-slate-500">
            Turning this off or changing the price affects new purchases only. Passes already issued stay valid.
          </p>
        ) : null}
      </div>

      <div className="space-y-4 rounded-lg border border-slate-200 p-4">
        <ToggleSwitch
          id={`${idPrefix}-student`}
          checked={value.studentEnabled}
          onCheckedChange={(studentEnabled) => set({ studentEnabled })}
          label="Free Student Pass"
          info="Students with your private code claim one free pass. Everyone else still pays the ticket price."
          description={
            value.studentEnabled
              ? "On — students with your private code can claim one free pass. Everyone else still pays."
              : "Off — every ticket on this event is paid."
          }
        />
        {value.studentEnabled ? (
          <div>
            <Label htmlFor={`${idPrefix}-student-cap`}><LabelWithInfo info="Stops new student claims after this many passes. Leave blank for no limit.">Free Student Pass limit (optional)</LabelWithInfo></Label>
            <Input
              id={`${idPrefix}-student-cap`}
              className="mt-1"
              inputMode="numeric"
              value={value.studentCap}
              onChange={(e) => set({ studentCap: e.target.value.replace(/[^0-9]/g, "") })}
              placeholder="No limit"
            />
            <p className="mt-1 text-xs text-slate-500">
              {editing
                ? "The private code, link, and QR code appear on this page after you save."
                : "You get a private code, link, and QR code to share after you create the event."}
            </p>
          </div>
        ) : null}
        {editing ? (
          <p className="text-xs text-slate-500">
            Changes here apply to new claims. Passes already issued stay valid.
          </p>
        ) : null}
      </div>
    </div>
  );
}
