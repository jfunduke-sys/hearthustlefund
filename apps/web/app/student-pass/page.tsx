import type { Metadata } from "next";
import { EventPassShell } from "@/components/event-pass-shell";
import StudentCodeForm from "./code-form";

export const metadata: Metadata = {
  title: "Free Student Pass",
  robots: { index: false, follow: false },
};

export default function StudentPassEntryPage() {
  return (
    <EventPassShell>
      <h1 className="text-2xl font-extrabold text-hh-dark">Claim a Free Student Pass</h1>
      <p className="text-sm text-slate-600">Enter the code your organizer shared with students.</p>
      <StudentCodeForm />
    </EventPassShell>
  );
}
