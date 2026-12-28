import { BRAND } from "@/lib/brand";
import { MARKETING_SITE_DESCRIPTION } from "@/lib/marketing-seo";
import { getSiteUrl } from "@/lib/site-config";

/** Organization + WebSite + SoftwareApplication JSON-LD for the marketing site. */
export function SiteJsonLd() {
  const url = getSiteUrl();
  const description = MARKETING_SITE_DESCRIPTION;

  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${url}/#organization`,
        name: "Heart and Hustle Fundraising LLC",
        legalName: "Heart and Hustle Fundraising LLC",
        alternateName: [BRAND.name, "Heart & Hustle"],
        url,
        logo: `${url}/icon.svg`,
        image: `${url}/marketing/hero-night.jpg`,
        description,
        email: "support@hearthustlefund.com",
        areaServed: [
          { "@type": "Country", name: "United States" },
          { "@type": "State", name: "Illinois" },
        ],
        knowsAbout: [
          "organization payment collection",
          "school dues and fees",
          "event ticketing",
          "youth sports events",
          "100% return school fundraising",
          "100% return sports fundraising",
          "high school fundraising",
          "booster club fundraising",
          "high school athletics fundraising",
        ],
      },
      {
        "@type": "WebSite",
        "@id": `${url}/#website`,
        name: "Heart & Hustle",
        alternateName: BRAND.name,
        url,
        description,
        inLanguage: "en-US",
        publisher: { "@id": `${url}/#organization` },
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${url}/#app`,
        name: "Heart & Hustle",
        alternateName: BRAND.name,
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "Payments, Events, and Fundraising",
        operatingSystem: "Web, iOS, Android",
        url,
        description:
          "Heart & Hustle is the operations platform for schools, youth sports, and community organizations, bringing payments, events, ticketing, and fundraising together. Designed for FERPA and COPPA requirements.",
        offers: [
          {
            "@type": "Offer",
            url: `${url}/request-payments`,
            availability: "https://schema.org/OnlineOnly",
            description:
              "Payment collection for dues, fees, and invoices — available nationwide.",
            areaServed: {
              "@type": "Country",
              name: "United States",
            },
          },
          {
            "@type": "Offer",
            url: `${url}/register-organization`,
            availability: "https://schema.org/OnlineOnly",
            description:
              "Events and ticketing for schools, youth sports, and community organizations — available nationwide.",
            areaServed: {
              "@type": "Country",
              name: "United States",
            },
          },
          {
            "@type": "Offer",
            url: `${url}/request-fundraiser`,
            availability: "https://schema.org/OnlineOnly",
            description:
              "100% return school and sports fundraising for Illinois organizations.",
            areaServed: {
              "@type": "State",
              name: "Illinois",
            },
          },
        ],
        publisher: { "@id": `${url}/#organization` },
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(graph) }}
    />
  );
}
