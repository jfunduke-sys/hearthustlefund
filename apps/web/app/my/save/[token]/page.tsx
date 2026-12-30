import Link from "next/link";
import { redirect } from "next/navigation";
import { MY_EVENTS_PATH } from "@heart-and-hustle/shared";
import { EventPassShell } from "@/components/event-pass-shell";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { loadSavableTicket, ticketProofScope } from "@/lib/ticket-account";
import { emailFromProof, findAccountIdByEmail } from "@/lib/email-verification";
import MyAuthForm from "../../auth-form";

export const dynamic = "force-dynamic";

export default async function SaveTicketPage({
  params,
  searchParams,
}: {
  params: { token: string };
  searchParams: { mode?: string; v?: string };
}) {
  const ticket = await loadSavableTicket(params.token);
  const {
    data: { user },
  } = await createClient().auth.getUser();
  if (ticket?.userId && ticket.userId === user?.id) redirect(MY_EVENTS_PATH);

  if (!ticket || ticket.userId) {
    return (
      <EventPassShell>
        <h1 className="text-2xl font-extrabold text-hh-dark">
          {ticket ? "This ticket is already saved" : "This ticket can't be saved"}
        </h1>
        <p className="text-slate-600">
          {ticket
            ? "Sign in with the account that holds this ticket to find it in My Events."
            : "Only active event tickets can be saved to an account."}
        </p>
        <Button asChild>
          <Link href={MY_EVENTS_PATH}>Go to My Events</Link>
        </Button>
      </EventPassShell>
    );
  }

  const proved = ticket.needsVerifiedEmail ? emailFromProof(searchParams.v, ticketProofScope(ticket.token)) : null;
  const known = ticket.lockedEmail ?? proved;
  const hasAccount = !user && known ? Boolean(await findAccountIdByEmail(known)) : false;

  return (
    <EventPassShell>
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">Save your ticket</p>
        <h1 className="text-2xl font-extrabold text-hh-dark">{ticket.eventTitle}</h1>
        <p className="text-slate-600">
          {ticket.isDouble ? `Double ticket for ${ticket.holderName} and guest.` : `Ticket for ${ticket.holderName}.`}{" "}
          Use your account to find it again here or in the Heart &amp; Hustle app.
        </p>
      </div>
      <MyAuthForm
        ticket={{
          token: ticket.token,
          ...ticket.prefill,
          email: known ?? ticket.prefill.email,
          needsVerifiedEmail: ticket.needsVerifiedEmail,
          lockedEmail: ticket.lockedEmail,
          proof: proved ? searchParams.v : null,
        }}
        startWith={searchParams.mode === "signin" || hasAccount ? "password" : "create"}
        signedInEmail={user ? user.email ?? "your account" : null}
      />
      <p className="text-center text-sm">
        <Link href={`/pay/${encodeURIComponent(ticket.token)}`} className="text-hh-primary underline">
          Not now, back to my ticket
        </Link>
      </p>
    </EventPassShell>
  );
}
