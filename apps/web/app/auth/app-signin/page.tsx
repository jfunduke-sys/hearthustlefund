"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { AppStoreLinks } from "@/components/app-store-links";

export default function AppSignInPage() {
  const [message, setMessage] = useState("Signing you in…");
  const [appHref, setAppHref] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    const url = new URL(window.location.href);
    const hashParams = new URLSearchParams(
      window.location.hash.startsWith("#")
        ? window.location.hash.slice(1)
        : window.location.hash
    );
    const accessToken = hashParams.get("access_token");
    const refreshToken = hashParams.get("refresh_token");
    const code = url.searchParams.get("code");
    const tokenHash = url.searchParams.get("token_hash");
    const type = url.searchParams.get("type");

    async function finish(session: {
      access_token: string;
      refresh_token: string;
    }) {
      window.history.replaceState(null, "", window.location.pathname);
      const href = `heartandhustle://auth-callback#access_token=${encodeURIComponent(
        session.access_token
      )}&refresh_token=${encodeURIComponent(session.refresh_token)}`;
      setAppHref(href);
      setMessage("Signed in. Open the Heart & Hustle app to see My Events.");
      window.location.href = href;
    }

    void (async () => {
      if (accessToken && refreshToken) {
        const { error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (error) {
          setMessage(error.message);
          return;
        }
        await finish({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        return;
      }

      if (code) {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (error || !data.session) {
          setMessage(error?.message || "This sign-in link is invalid or expired.");
          return;
        }
        await finish(data.session);
        return;
      }

      if (tokenHash && (type === "magiclink" || type === "email")) {
        const { data, error } = await supabase.auth.verifyOtp({
          type: type === "email" ? "email" : "magiclink",
          token_hash: tokenHash,
        });
        if (error || !data.session) {
          setMessage(error?.message || "This sign-in link is invalid or expired.");
          return;
        }
        await finish(data.session);
        return;
      }

      setMessage(
        "This sign-in link is invalid or expired. Open the app, tap Sign In, and request a new email code."
      );
    })();
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-center">
      <div className="max-w-sm space-y-3">
        <p className="text-slate-700">{message}</p>
        {appHref ? (
          <a className="text-hh-primary underline" href={appHref}>
            Open the Heart &amp; Hustle app
          </a>
        ) : null}
        {appHref ? (
          <a className="block text-sm text-hh-primary underline" href="/my/events">
            Continue on the website
          </a>
        ) : null}
        <AppStoreLinks description="If the app is not installed, download it to keep tickets, events, payments, and fundraising in one place." />
      </div>
    </div>
  );
}
