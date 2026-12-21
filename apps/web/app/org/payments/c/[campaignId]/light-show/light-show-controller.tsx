"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import {
  LIGHT_SHOW_PRESETS,
  type LightShowPreset,
  type LightShowState,
} from "@/lib/light-show";

export default function LightShowController({
  campaignId,
  appBase,
}: {
  campaignId: string;
  appBase: string;
}) {
  const [state, setState] = useState<LightShowState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preset, setPreset] = useState<LightShowPreset>("solid");
  const [colors, setColors] = useState(["#C0392B", "#1A1A2E", "#F39C12"]);
  const [taps, setTaps] = useState<number[]>([]);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(
      `/api/org/light-show/control?campaignId=${encodeURIComponent(campaignId)}`,
      { cache: "no-store" }
    );
    const data = (await res.json().catch(() => ({}))) as LightShowState & {
      error?: string;
    };
    if (!res.ok) throw new Error(data.error || "Could not load the light show.");
    setState(data);
    setPreset(data.presetType);
    setColors(data.colors);
  }, [campaignId]);

  useEffect(() => {
    void load().catch((e: unknown) =>
      setErr(e instanceof Error ? e.message : "Could not load the light show.")
    );
  }, [load]);

  const send = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      setErr(null);
      try {
        const res = await fetch("/api/org/light-show/control", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ campaignId, ...body }),
        });
        const data = (await res.json().catch(() => ({}))) as LightShowState & {
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || "Could not update the show.");
        setState(data);
        setPreset(data.presetType);
        setColors(data.colors);
      } catch (e: unknown) {
        setErr(e instanceof Error ? e.message : "Could not update the show.");
      } finally {
        setBusy(false);
      }
    },
    [campaignId]
  );

  const joinCode = state?.joinCode ?? "";
  const showUrl = useMemo(() => {
    if (!joinCode) return "";
    const origin =
      appBase || (typeof window !== "undefined" ? window.location.origin : "");
    return `${origin}/show/${encodeURIComponent(joinCode)}`;
  }, [appBase, joinCode]);
  const qrSrc = showUrl ? `/api/qr?url=${encodeURIComponent(showUrl)}` : "";

  const tapBpm = useMemo(() => {
    if (taps.length < 2) return null;
    const gaps = taps.slice(1).map((t, i) => t - taps[i]!);
    const avg = gaps.reduce((s, n) => s + n, 0) / gaps.length;
    if (avg <= 0) return null;
    return Math.round(60000 / avg);
  }, [taps]);

  return (
    <main className="mx-auto max-w-4xl space-y-4 px-4 py-5">
      <section className="rounded-2xl bg-white p-4 text-slate-900">
        <ToggleSwitch
          id="light-show-enabled"
          checked={state?.enabled === true}
          onCheckedChange={(on) => void send({ action: on ? "enable" : "disable" })}
          label="Open the crowd light show"
          description="Anyone with the show code can join the lights. Tickets still control the door."
        />
        <p className="mt-3 text-sm text-slate-600">
          Show code:{" "}
          <span className="font-mono text-base font-bold tracking-wider">
            {joinCode || "—"}
          </span>
        </p>
        {showUrl ? (
          <div className="mt-3 flex flex-wrap items-start gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrSrc}
              alt="Light show QR code"
              className="h-40 w-40 rounded-xl border bg-white p-2"
            />
            <div className="space-y-2">
              <p className="break-all font-mono text-xs text-slate-600">{showUrl}</p>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard.writeText(showUrl).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  })
                }
              >
                {copied ? "Copied" : "Copy show link"}
              </Button>
            </div>
          </div>
        ) : null}
        <p className="mt-3 text-xs text-amber-800">
          Before a live gym show with more than 150 phones, upgrade Supabase to
          Pro. The free plan caps Realtime at 200 connections.
        </p>
      </section>

      <section className="rounded-2xl bg-white p-4 text-slate-900">
        <h2 className="font-semibold">School-color presets</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {LIGHT_SHOW_PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`rounded-xl border px-3 py-3 text-left ${
                preset === item.id
                  ? "border-hh-primary bg-red-50"
                  : "border-slate-200"
              }`}
              onClick={() => {
                setPreset(item.id);
                void send({ action: "preset", presetType: item.id });
              }}
            >
              <p className="font-semibold">{item.label}</p>
              <p className="text-xs text-slate-500">{item.hint}</p>
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {colors.map((color, idx) => (
            <div key={idx}>
              <Label htmlFor={`show-color-${idx}`}>Color {idx + 1}</Label>
              <Input
                id={`show-color-${idx}`}
                className="mt-1"
                type="color"
                value={color}
                onChange={(e) => {
                  const next = [...colors];
                  next[idx] = e.target.value.toUpperCase();
                  setColors(next);
                }}
                onBlur={() => void send({ action: "colors", colors })}
              />
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl bg-white p-4 text-slate-900">
        <h2 className="font-semibold">Tap tempo</h2>
        <p className="mt-1 text-sm text-slate-600">
          Tap along with the music. This first version does not use a microphone.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              const now = Date.now();
              setTaps((prev) => [...prev.filter((t) => now - t < 4000), now].slice(-8));
            }}
          >
            Tap
          </Button>
          <Button
            type="button"
            className="bg-hh-primary text-white"
            disabled={!tapBpm || busy}
            onClick={() => void send({ action: "tap", bpm: tapBpm })}
          >
            Use {tapBpm ? `${tapBpm} BPM` : "tempo"}
          </Button>
          <p className="text-sm text-slate-500">
            {state?.mode === "beat" && state.bpm
              ? `Running at ${Math.round(state.bpm)} BPM`
              : "No tempo locked yet"}
          </p>
        </div>
      </section>

      <section className="grid gap-2 sm:grid-cols-3">
        <Button
          type="button"
          className="h-14 bg-emerald-600 text-lg text-white"
          disabled={busy}
          onClick={() =>
            void send({
              action: "start",
              presetType: preset,
              colors,
              bpm: state?.mode === "beat" ? state.bpm : null,
            })
          }
        >
          Start
        </Button>
        <Button
          type="button"
          variant="secondary"
          className="h-14 text-lg"
          disabled={busy}
          onClick={() => void send({ action: "stop" })}
        >
          Stop
        </Button>
        <Button
          type="button"
          className="h-14 bg-red-700 text-lg text-white"
          disabled={busy}
          onClick={() => void send({ action: "blackout" })}
        >
          Blackout
        </Button>
      </section>
      {state ? (
        <p className="text-sm text-slate-300">
          Status: {state.status}
          {state.status === "running" ? " · phones start together in about 2 seconds" : ""}
        </p>
      ) : null}
      {err ? <p className="text-sm text-red-300">{err}</p> : null}
    </main>
  );
}
