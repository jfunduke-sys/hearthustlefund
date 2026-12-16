import Link from "next/link";
import { getPaymentInvitePreview } from "@/app/actions/payment-accounts";
import JoinPaymentInviteClient from "./join-client";

export default async function JoinPaymentAccountPage({
  params,
}: {
  params: { token: string };
}) {
  const preview = await getPaymentInvitePreview(params.token);

  if (!preview.ok) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6 text-center">
          <h1 className="text-xl font-bold text-hh-dark">Invite Unavailable</h1>
          <p className="text-sm text-slate-600">{preview.error}</p>
          <p className="text-sm">
            <Link href="/coach/login" className="text-hh-primary underline">
              Organizer Login
            </Link>
          </p>
        </div>
      </div>
    );
  }

  if (!preview.email) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md space-y-4 rounded-2xl border bg-white p-6 text-center">
          <h1 className="text-xl font-bold text-hh-dark">Invite Unavailable</h1>
          <p className="text-sm text-slate-600">
            This invite has no email address. Ask the account admin to send a
            new invite.
          </p>
        </div>
      </div>
    );
  }

  return <JoinPaymentInviteClient token={params.token} preview={preview} />;
}
