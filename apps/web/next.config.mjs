// Only this project's logos may pass through the image optimizer.
const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  : "khsgsdodlwgttfkzigpy.supabase.co";

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@heart-and-hustle/shared"],
  experimental: {
    // Enables apps/web/instrumentation.ts (in-process daily jobs on Railway).
    instrumentationHook: true,
  },
  async redirects() {
    return [{ source: "/sms-reminders", destination: "/privacy", permanent: true }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: supabaseHost,
        pathname: "/storage/v1/object/public/logos/**",
      },
    ],
  },
};

export default nextConfig;
