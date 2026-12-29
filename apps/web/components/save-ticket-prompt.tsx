import { loadSavableTicket } from "@/lib/ticket-account";
import { SaveTicketCard } from "@/components/save-ticket-card";

/** Loads the prompt for a paid ticket. Callers must already hold the buyer's private link. */
export async function saveTicketPrompt(token: string | null | undefined) {
  if (!token) return null;
  const ticket = await loadSavableTicket(token).catch((e) => {
    console.error("[save ticket prompt]", e);
    return null;
  });
  if (!ticket) return null;
  return (
    <SaveTicketCard
      token={ticket.token}
      saved={Boolean(ticket.userId)}
      isDouble={ticket.isDouble}
      admitCode={ticket.admitCode}
    />
  );
}
