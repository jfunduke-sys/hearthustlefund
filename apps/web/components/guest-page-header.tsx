import { AppStoreButtons } from "@/components/app-store-links";

/** Slim top bar for public checkout and ticket pages. */
export function GuestPageHeader() {
  return (
    <header className="border-b bg-white">
      <div className="mx-auto flex max-w-lg items-center justify-center px-4 py-3">
        <AppStoreButtons />
      </div>
    </header>
  );
}
