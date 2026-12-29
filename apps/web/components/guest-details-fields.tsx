"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type GuestDraft = {
  firstName: string;
  lastName: string;
  outsideSchool: boolean;
  school: string;
};

export const EMPTY_GUEST: GuestDraft = { firstName: "", lastName: "", outsideSchool: false, school: "" };

export function GuestDetailsFields({
  idPrefix,
  value,
  onChange,
  outsideHint,
  outsideLabel = "My guest is from another school",
}: {
  idPrefix: string;
  value: GuestDraft;
  onChange: (next: GuestDraft) => void;
  outsideHint: string;
  outsideLabel?: string;
}) {
  const set = (patch: Partial<GuestDraft>) => onChange({ ...value, ...patch });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${idPrefix}-first`}>Guest first name</Label>
          <Input id={`${idPrefix}-first`} className="mt-1" required maxLength={60} autoComplete="off"
            value={value.firstName} onChange={(e) => set({ firstName: e.target.value })} />
        </div>
        <div>
          <Label htmlFor={`${idPrefix}-last`}>Guest last name</Label>
          <Input id={`${idPrefix}-last`} className="mt-1" required maxLength={60} autoComplete="off"
            value={value.lastName} onChange={(e) => set({ lastName: e.target.value })} />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-800">
        <input type="checkbox" className="h-4 w-4" checked={value.outsideSchool}
          onChange={(e) => set({ outsideSchool: e.target.checked })} />
        {outsideLabel}
      </label>
      {value.outsideSchool ? (
        <div>
          <Label htmlFor={`${idPrefix}-school`}>Guest&apos;s school name</Label>
          <Input id={`${idPrefix}-school`} className="mt-1" required maxLength={120} autoComplete="off"
            value={value.school} onChange={(e) => set({ school: e.target.value })} />
          <p className="mt-1 text-xs text-slate-600">{outsideHint}</p>
        </div>
      ) : null}
    </div>
  );
}
