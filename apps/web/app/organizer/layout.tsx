import type { ReactNode } from "react";
import { OrganizerNav } from "@/components/organizer-nav";

export default function OrganizerLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <OrganizerNav />
      {children}
    </>
  );
}
