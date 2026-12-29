import { redirect } from "next/navigation";
import { AppStoreLinks } from "@/components/app-store-links";
import { EventPassShell } from "@/components/event-pass-shell";
import { createClient } from "@/lib/supabase/server";
import MyAuthForm from "../auth-form";

export const dynamic = "force-dynamic";

export default async function MySignInPage() {
  const {
    data: { user },
  } = await createClient().auth.getUser();
  if (user) redirect("/my");
  return (
    <EventPassShell>
      <div className="space-y-2">
        <h1 className="text-2xl font-extrabold text-hh-dark">Sign in to see your tickets</h1>
        <p className="text-slate-600">Use the same account you use in the Heart &amp; Hustle app.</p>
      </div>
      <MyAuthForm next="/my/events" />
      <p className="text-sm text-slate-600">
        New here? Buy a ticket, then use the link in your receipt email to create an account.
      </p>
      <AppStoreLinks />
    </EventPassShell>
  );
}
