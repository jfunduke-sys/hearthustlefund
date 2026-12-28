"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type LightMode = "off" | "beat" | "heartbeat";

const CROWD_LIGHTS = Array.from({ length: 24 }, (_v, idx) => idx);

/** Modest animated dot-grid illustrating the built-in Events light show. */
export function LightShowPreview({ className }: { className?: string }) {
  const [lightMode, setLightMode] = useState<LightMode>("beat");
  const [pulseStep, setPulseStep] = useState(0);

  useEffect(() => {
    if (lightMode === "off") return;
    const intervalMs = lightMode === "beat" ? 460 : 280;
    const id = window.setInterval(() => {
      setPulseStep((prev) => (prev + 1) % 8);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [lightMode]);

  const isLightLit = (idx: number): boolean => {
    if (lightMode === "off") return false;
    if (lightMode === "beat") {
      return pulseStep % 2 === 0 ? idx % 2 === 0 : idx % 2 === 1;
    }
    return pulseStep === 0 || pulseStep === 2;
  };

  return (
    <div
      className={cn(
        "rounded-xl border border-white/10 bg-[#060B14] p-5",
        className
      )}
    >
      <div className="mb-3.5 flex items-center justify-between gap-3 text-xs text-slate-400">
        <span className="tracking-[0.08em]">BUILT-IN LIGHT SHOW FEATURE</span>
        <span className="font-semibold text-white">
          {lightMode === "beat"
            ? "Beat Flash · Synced to Kick"
            : lightMode === "heartbeat"
              ? "Heartbeat · Double Pulse"
              : "Standby"}
        </span>
      </div>

      <div className="grid grid-cols-6 gap-3 px-2 py-4">
        {CROWD_LIGHTS.map((idx) => {
          const lit = isLightLit(idx);
          const heartbeat = lightMode === "heartbeat";
          return (
            <div key={idx} className="flex items-center justify-center">
              <div
                className={cn(
                  "h-4 w-4 rounded-full transition-all duration-150 ease-out",
                  lit
                    ? heartbeat
                      ? "bg-[#FF5A4E] shadow-[0_0_18px_5px_rgba(255,90,78,0.8)]"
                      : "bg-[#FFF8D6] shadow-[0_0_18px_5px_rgba(255,244,184,0.85)]"
                    : "bg-white/15"
                )}
              />
            </div>
          );
        })}
      </div>

      <div className="mt-2.5 flex flex-wrap gap-2">
        {(
          [
            { id: "beat", label: "Preview Beat Flash" },
            { id: "heartbeat", label: "Preview Heartbeat" },
            { id: "off", label: "Pause" },
          ] as { id: LightMode; label: string }[]
        ).map((btn) => (
          <button
            key={btn.id}
            type="button"
            onClick={() => setLightMode(btn.id)}
            className={cn(
              "rounded-md border border-white/20 px-3 py-1.5 text-xs font-semibold text-white",
              lightMode === btn.id
                ? "bg-hh-primary"
                : "bg-white/10 hover:bg-white/15"
            )}
          >
            {btn.label}
          </button>
        ))}
      </div>

      <p className="mt-3 text-center text-xs text-slate-400">
        Opens straight from each fan&apos;s digital ticket—no extra hardware
        needed.
      </p>
    </div>
  );
}
