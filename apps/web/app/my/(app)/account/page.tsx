"use client";

import { useState } from "react";
import { EMAIL_COPIES_DESCRIPTION, NEW_PASSWORD_REQUIREMENT_COPY } from "@heart-and-hustle/shared";
import { cleanEmailCode } from "@/components/email-verification";
import { Button } from "@/components/ui/button";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { myApi } from "@/lib/my-app-client";
import type { ParticipantProfile } from "@/lib/participant-account";
import { createClient } from "@/lib/supabase/client";
import { Field } from "../../auth-form";
import { PageHeading, useMyData } from "../shell";

type ProfileResponse = { profile: ParticipantProfile; needsCode?: boolean; codeId?: string };
const API = "/api/mobile/participant-account";

/** Center-crops and shrinks a photo so it fits the upload limit. */
async function squareJpeg(file: File): Promise<string> {
  const img = await createImageBitmap(file).catch(() => {
    throw new Error("Choose a JPG or PNG photo.");
  });
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.min(side, 600);
  canvas.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.8).split(",")[1]!;
}

export default function MyAccountPage() {
  const { profile, setProfile } = useMyData();
  const [firstName, setFirstName] = useState(profile?.firstName ?? "");
  const [lastName, setLastName] = useState(profile?.lastName ?? "");
  const [copies, setCopies] = useState(profile?.emailCopiesEnabled ?? false);
  const [email, setEmail] = useState(profile?.email ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [codeId, setCodeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ at: string; ok: boolean; text: string } | null>(null);

  if (!profile) return <PageHeading title="Account Info" />;

  async function run(at: string, fn: () => Promise<string>) {
    setBusy(true);
    setStatus(null);
    try {
      setStatus({ at, ok: true, text: await fn() });
    } catch (e) {
      setStatus({ at, ok: false, text: e instanceof Error ? e.message : "Something went wrong. Try again." });
    } finally {
      setBusy(false);
    }
  }
  const note = (at: string) =>
    status?.at === at ? (
      <p role={status.ok ? "status" : "alert"} className={`text-sm ${status.ok ? "text-emerald-700" : "text-red-600"}`}>{status.text}</p>
    ) : null;

  async function signOut() {
    await createClient().auth.signOut({ scope: "local" });
    window.location.assign("/my/sign-in");
  }

  const saveProfile = () =>
    run("profile", async () => {
      const r = await myApi<ProfileResponse>(API, "PATCH", { firstName: firstName.trim(), lastName: lastName.trim(), emailCopiesEnabled: copies });
      setProfile(r.profile);
      return "Account info saved.";
    });

  const saveCredentials = (resend = false) =>
    run("credentials", async () => {
      if (!currentPassword) throw new Error("Enter your current password.");
      const nextEmail = email.trim().toLowerCase();
      const changed = nextEmail !== profile.email.toLowerCase();
      if (!changed && !newPassword) throw new Error("Enter a new email or password.");
      if (newPassword && newPassword.length < 8) throw new Error(NEW_PASSWORD_REQUIREMENT_COPY);
      if (codeId && !resend && code.length !== 6) throw new Error("Enter the 6-digit code.");
      const r = await myApi<ProfileResponse>(`${API}/credentials`, "POST", {
        currentPassword,
        email: changed ? nextEmail : undefined,
        newPassword: newPassword || undefined,
        supportsCode: true,
        ...(codeId && !resend ? { codeId, code } : {}),
      });
      setCode("");
      if (r.needsCode && r.codeId) {
        setCodeId(r.codeId);
        return `We sent a code to ${nextEmail}. Enter it below to finish.`;
      }
      setCodeId(null);
      await createClient().auth.signInWithPassword({ email: r.profile.email, password: newPassword || currentPassword });
      setProfile(r.profile);
      setCurrentPassword("");
      setNewPassword("");
      return "Sign-in details updated.";
    });

  const upload = (file: File) =>
    run("photo", async () => {
      const r = await myApi<ProfileResponse>(`${API}/avatar`, "POST", { imageBase64: await squareJpeg(file), contentType: "image/jpeg" });
      setProfile(r.profile);
      return "Photo updated.";
    });

  const removePhoto = () =>
    run("photo", async () => {
      const r = await myApi<ProfileResponse>(`${API}/avatar`, "DELETE");
      setProfile(r.profile);
      return "Photo removed.";
    });

  const remove = () =>
    run("credentials", async () => {
      if (!currentPassword) throw new Error("Enter your current password, then choose Delete Account.");
      if (!window.confirm("Delete account? This removes your Heart & Hustle login. Organizer records stay with the organization.")) {
        return "Your account was not deleted.";
      }
      await myApi(`${API}/delete`, "POST", { currentPassword });
      await signOut();
      return "Account deleted.";
    });

  const card = "space-y-4 rounded-2xl border bg-white p-5";
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <PageHeading title="Account Info" />
        <Button variant="outline" onClick={() => void signOut()}>Sign out</Button>
      </div>

      <form className={card} onSubmit={(e) => { e.preventDefault(); void saveProfile(); }}>
        <div className="flex flex-wrap items-center gap-4">
          {profile.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.avatarUrl} alt="Profile photo" className="h-16 w-16 rounded-full object-cover" />
          ) : (
            <span aria-hidden className="flex h-16 w-16 items-center justify-center rounded-full bg-hh-primary text-2xl font-bold text-white">
              {(firstName.charAt(0) || "A").toUpperCase()}
            </span>
          )}
          <label className="cursor-pointer rounded-md border px-3 py-2 text-sm font-medium focus-within:ring-2 focus-within:ring-hh-primary">
            Choose photo
            <input type="file" accept="image/*" className="sr-only" disabled={busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
          </label>
          {profile.avatarUrl ? (
            <Button type="button" variant="outline" disabled={busy} onClick={() => void removePhoto()}>
              Remove photo
            </Button>
          ) : null}
        </div>
        {note("photo")}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="acct-first" label="First name" required maxLength={80} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          <Field id="acct-last" label="Last name" required maxLength={80} value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </div>
        <ToggleSwitch id="acct-copies" label="Email copies" description={EMAIL_COPIES_DESCRIPTION} checked={copies} onCheckedChange={setCopies} />
        <Button type="submit" disabled={busy}>Save Account Info</Button>
        {note("profile")}
      </form>

      <form className={card} onSubmit={(e) => { e.preventDefault(); void saveCredentials(); }}>
        <h2 className="text-lg font-bold text-hh-dark">Email and password</h2>
        <Field id="acct-email" label="Email" type="email" required autoComplete="email" value={email} onChange={(e) => { setEmail(e.target.value); setCodeId(null); }} />
        <Field id="acct-current" label="Current password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
        <Field id="acct-new" label="New password" type="password" autoComplete="new-password" placeholder="Leave blank to keep current password"
          value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
        {codeId ? (
          <div className="space-y-2">
            <Field id="acct-code" label="Verification code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(cleanEmailCode(e.target.value))} />
            <div className="flex gap-4 text-sm">
              <button type="button" className="text-hh-primary underline" disabled={busy} onClick={() => void saveCredentials(true)}>Send a new code</button>
              <button type="button" className="text-hh-primary underline" disabled={busy} onClick={() => { setCodeId(null); setStatus(null); setEmail(profile.email); }}>Cancel</button>
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button type="submit" variant="secondary" disabled={busy}>{codeId ? "Confirm New Email" : "Update Email or Password"}</Button>
          <button type="button" disabled={busy} onClick={() => void remove()} className="text-sm font-medium text-red-700 underline">Delete Account</button>
        </div>
        {note("credentials")}
      </form>
    </>
  );
}
