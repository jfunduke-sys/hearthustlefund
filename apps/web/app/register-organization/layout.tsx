import type { Metadata } from "next";
import type { ReactNode } from "react";
import { marketingSocial } from "@/lib/marketing-seo";
import { BRAND } from "@/lib/brand";

const title = `Register My Organization | ${BRAND.name}`;
const description =
  "Register your school or organization for a Heart & Hustle Main Organizer account. Payment Collection agreement at signup; fundraisers use a separate agreement when requested.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/register-organization" },
  ...marketingSocial(title, description, "/register-organization"),
};

export default function RegisterOrganizationLayout({
  children,
}: {
  children: ReactNode;
}) {
  return children;
}
