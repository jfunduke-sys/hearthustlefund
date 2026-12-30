import type { Metadata } from "next";
import type { ReactNode } from "react";
import type { Viewport } from "next";
import { OrganizerNav } from "@/components/organizer-nav";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function CoachSegmentLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <>
      <OrganizerNav />
      {children}
    </>
  );
}
