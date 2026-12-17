import { BRAND } from "@/lib/brand";
import { getSiteUrl } from "@/lib/site-config";

type Step = {
  title: string;
  summary: string;
};

/** HowTo + FAQ structured data for the public How it works page. */
export function HowToJsonLd({
  paymentSteps,
  fundraisingSteps,
}: {
  paymentSteps: Step[];
  fundraisingSteps: Step[];
}) {
  const url = getSiteUrl();
  const pageUrl = `${url}/how-it-works`;

  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "HowTo",
        name: `How ${BRAND.name} payment collection works`,
        description:
          "From organization registration through payment campaigns, participant links, and payout to the organization.",
        url: pageUrl,
        step: paymentSteps.map((step, i) => ({
          "@type": "HowToStep",
          position: i + 1,
          name: step.title,
          text: step.summary,
          url: pageUrl,
        })),
      },
      {
        "@type": "HowTo",
        name: `How ${BRAND.name} 100% return school fundraising works`,
        description:
          "From the first Illinois fundraiser request through campaign launch, donations, and payout to the program.",
        url: pageUrl,
        step: fundraisingSteps.map((step, i) => ({
          "@type": "HowToStep",
          position: i + 1,
          name: step.title,
          text: step.summary,
          url: pageUrl,
        })),
      },
      {
        "@type": "FAQPage",
        mainEntity: [
          {
            "@type": "Question",
            name: "Does Heart & Hustle handle payments and fundraising?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Yes. Heart & Hustle is a one-stop shop: payment collection for dues, fees, and invoices is available nationwide; 100% return fundraising campaigns are available in Illinois. Each product has its own agreement.",
            },
          },
          {
            "@type": "Question",
            name: "What does 100% return mean for school fundraising?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Your program receives 100% of each stated donation. Donors pay payment processing separately at checkout so the gift is not reduced by a platform fee. Heart & Hustle does not take a percentage of the stated donation.",
            },
          },
          {
            "@type": "Question",
            name: "How do I start payment collection?",
            acceptedAnswer: {
              "@type": "Answer",
              text: paymentSteps[0]?.summary ?? "",
            },
          },
          {
            "@type": "Question",
            name: "How do I start a school fundraiser?",
            acceptedAnswer: {
              "@type": "Answer",
              text: fundraisingSteps[0]?.summary ?? "",
            },
          },
          {
            "@type": "Question",
            name: "When does the organization get paid?",
            acceptedAnswer: {
              "@type": "Answer",
              text:
                paymentSteps[paymentSteps.length - 1]?.summary ??
                fundraisingSteps[fundraisingSteps.length - 1]?.summary ??
                "",
            },
          },
        ],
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
