import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { EventPassShell } from "@/components/event-pass-shell";
import { createClient } from "@/lib/supabase/server";
import { EventPassError, clientIpFromHeaders, lookupStudentPass, type StudentPassLookup } from "@/lib/event-pass-ops";
import StudentCodeForm from "../code-form";
import ClaimClient from "./claim-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Free Student Pass",
  robots: { index: false, follow: false },
};

export default async function ClaimStudentPassPage({ params }: { params: { code: string } }) {
  const {
    data: { user },
  } = await createClient().auth.getUser();
  let found: StudentPassLookup | null = null;
  let error = "";
  try {
    found = await lookupStudentPass({ code: params.code, ip: clientIpFromHeaders(headers()), user });
  } catch (e) {
    if (!(e instanceof EventPassError)) console.error("[student pass]", e);
    error = e instanceof EventPassError ? e.message : "Could not load this pass. Try again.";
  }
  if (found?.existingPassPath) redirect(found.existingPassPath);

  return (
    <EventPassShell>
      {found ? (
        <ClaimClient initial={found} />
      ) : (
        <>
          <h1 className="text-2xl font-extrabold text-hh-dark">Free Student Pass</h1>
          <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{error}</p>
          <StudentCodeForm />
        </>
      )}
    </EventPassShell>
  );
}
