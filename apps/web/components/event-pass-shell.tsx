import { GuestPageHeader } from "@/components/guest-page-header";

export function EventPassShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <GuestPageHeader />
      <main className="mx-auto max-w-lg space-y-5 px-4 py-8">{children}</main>
    </div>
  );
}
