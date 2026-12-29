"use client";

import { parseEventPassSettings, type EventPassSettings } from "@heart-and-hustle/shared";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleSwitch } from "@/components/ui/toggle-switch";

export type EventPassDraft = {
  doubleEnabled: boolean;
  doublePrice: string;
  studentEnabled: boolean;
  studentCap: string;
};

export function eventPassDraft(s?: EventPassSettings | null): EventPassDraft {
  return {
    doubleEnabled: s?.doubleEnabled === true,
    doublePrice: s?.doublePrice != null ? String(s.doublePrice) : "",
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
    <div className="mt-4 space-y-4 rounded-lg border border-slate-200 p-4">
      <ToggleSwitch
        id={`${idPrefix}-double`}
        checked={value.doubleEnabled}
        onCheckedChange={(doubleEnabled) => set({ doubleEnabled })}
        label="Allow double ticket purchases"
        description={
          value.doubleEnabled
            ? "On — buyers can choose Single or Double. A double ticket gives two people their own passes."
            : "Off — buyers purchase one ticket per person."
        }
      />
      {value.doubleEnabled ? (
        <div>
          <Label htmlFor={`${idPrefix}-double-price`}>Double ticket price ($)</Label>
          <Input
            id={`${idPrefix}-double-price`}
            className="mt-1"
            inputMode="decimal"
            required
            value={value.doublePrice}
            onChange={(e) => set({ doublePrice: e.target.value })}
            placeholder="Full price for two people"
          />
          <p className="mt-1 text-xs text-slate-500">
            Required. Enter the total price for the pair. Guests from another school need your
            approval before their pass works.
          </p>
        </div>
      ) : null}
      <ToggleSwitch
        id={`${idPrefix}-student`}
        checked={value.studentEnabled}
        onCheckedChange={(studentEnabled) => set({ studentEnabled })}
        label="Free Student Pass"
        description={
          value.studentEnabled
            ? "On — students with your private code can claim one free pass. Everyone else still pays."
            : "Off — every ticket on this event is paid."
        }
      />
      {value.studentEnabled ? (
        <div>
          <Label htmlFor={`${idPrefix}-student-cap`}>Free Student Pass limit (optional)</Label>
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
          Changes here apply to new purchases and claims. Passes already issued stay valid.
        </p>
      ) : null}
    </div>
  );
}
