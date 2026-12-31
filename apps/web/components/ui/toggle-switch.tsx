"use client";

import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/ui/info-tip";

/** Accessible on/off control — use instead of a required-looking checkbox for optional settings. */
export function ToggleSwitch({
  checked,
  onCheckedChange,
  id,
  label,
  description,
  className,
  disabled = false,
  info,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  id: string;
  label: string;
  description: string;
  info?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <div className={cn("flex items-start gap-3", className)}>
      <button
        type="button"
        id={id}
        role="switch"
        aria-checked={checked}
        aria-describedby={`${id}-desc`}
        disabled={disabled}
        onClick={() => {
          if (!disabled) onCheckedChange(!checked);
        }}
        className={cn(
          "relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-hh-primary/40",
          checked ? "bg-hh-primary" : "bg-slate-300",
          disabled ? "cursor-not-allowed opacity-50" : ""
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-5" : "translate-x-0"
          )}
        />
      </button>
      <div className="min-w-0 flex-1">
        <label
          htmlFor={id}
          className={cn(
            "text-sm font-medium text-hh-dark",
            disabled ? "cursor-not-allowed" : "cursor-pointer"
          )}
        >
          {label}
        </label>
        {info ? <InfoTip text={info} className="ml-1.5" /> : null}
        <p id={`${id}-desc`} className="mt-0.5 text-sm leading-snug text-slate-600">
          {description}
        </p>
      </div>
    </div>
  );
}
