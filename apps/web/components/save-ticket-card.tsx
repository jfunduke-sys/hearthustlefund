"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MY_EVENTS_PATH, saveTicketPath } from "@heart-and-hustle/shared";
import { Button } from "@/components/ui/button";

const storageKey = (admitCode: string) => `hh-save-ticket:${admitCode}`;

export function SaveTicketCard({
  token,
  saved = false,
  isDouble = false,
  admitCode = null,
}: {
  token: string;
  saved?: boolean;
  isDouble?: boolean;
  admitCode?: string | null;
}) {
  // Lets the QR page in this same tab offer the prompt without exposing the link.
  useEffect(() => {
    if (!admitCode) return;
    try {
      if (saved) sessionStorage.removeItem(storageKey(admitCode));
      else sessionStorage.setItem(storageKey(admitCode), token);
    } catch {
      /* storage unavailable */
    }
  }, [admitCode, saved, token]);

  if (saved) {
    return (
      <p className="rounded-xl border border-slate-200 bg-white p-4 text-center text-sm text-slate-700">
        {isDouble ? "These passes are" : "This ticket is"} saved to an account.{" "}
        <Link href={MY_EVENTS_PATH} className="font-medium text-hh-primary underline">
          Open My Events
        </Link>
      </p>
    );
  }
  return (
    <section className="space-y-3 rounded-xl border-2 border-hh-primary/30 bg-white p-5 text-center">
      <h2 className="text-lg font-bold text-hh-dark">
        Keep your {isDouble ? "tickets" : "ticket"} in one place
      </h2>
      <p className="text-sm text-slate-600">
        Create a free account and {isDouble ? "both passes" : "this ticket"} will be waiting in My
        Events whenever you sign in.
      </p>
      <Button asChild size="lg" className="w-full">
        <Link href={saveTicketPath(token)}>Create an account</Link>
      </Button>
      <p className="text-sm text-slate-600">
        Already have one?{" "}
        <Link href={saveTicketPath(token, "signin")} className="font-medium text-hh-primary underline">
          Sign in to save it
        </Link>
      </p>
    </section>
  );
}

export function RememberedSaveTicketCard({ admitCode }: { admitCode: string }) {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    try {
      setToken(sessionStorage.getItem(storageKey(admitCode)));
    } catch {
      /* storage unavailable */
    }
  }, [admitCode]);
  return token ? <SaveTicketCard token={token} /> : null;
}
