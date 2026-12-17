import type { Metadata } from "next";

/** Shared social preview for public marketing pages. */
export const MARKETING_OG_IMAGE = {
  url: "/marketing/hero-night.jpg",
  width: 1920,
  height: 1277,
  alt: "Athletic field under stadium lights — Heart & Hustle Fundraising",
} as const;

/** Default site description — used in root layout, JSON-LD, and fallbacks. */
export const MARKETING_SITE_DESCRIPTION =
  "One platform for organization payment collection nationwide and 100% return fundraising in Illinois. Collect dues, fees, and invoices — or run school and sports fundraisers — for athletics, activities, booster clubs, and community programs.";

export function marketingSocial(title: string, description: string, path: string) {
  return {
    openGraph: {
      title,
      description,
      url: path,
      type: "website" as const,
      images: [MARKETING_OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image" as const,
      title,
      description,
      images: [MARKETING_OG_IMAGE.url],
    },
  } satisfies Pick<Metadata, "openGraph" | "twitter">;
}
