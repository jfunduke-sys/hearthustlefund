import { useEffect, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { EMAIL_CODE_LENGTH } from "@heart-and-hustle/shared";
import { getSessionUser } from "../lib/auth-user";
import {
  cleanEmailCode,
  emailApi,
  getPendingEmailMatches,
  subscribePendingEmailMatches,
} from "../lib/email-verification";

export function TextLink({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable style={styles.link} onPress={onPress} disabled={disabled} accessibilityRole="button">
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

export function PrimaryButton({ label, onPress, busy }: { label: string; onPress: () => void; busy?: boolean }) {
  return (
    <Pressable style={styles.btn} onPress={onPress} disabled={busy} accessibilityRole="button">
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>{label}</Text>}
    </Pressable>
  );
}

/** Sends a one-time code and checks it. */
export default function EmailVerification({
  kind,
  target = "",
  email: initialEmail = "",
  intro,
  onVerified,
  onExistingAccount,
  onCancel,
}: {
  kind: "student" | "event" | "account";
  target?: string;
  email?: string;
  intro?: string;
  onVerified: (email: string, proof: string) => void | Promise<void>;
  onExistingAccount?: (email: string) => void;
  onCancel?: () => void;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [id, setId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const account = kind === "account";
  const address = email.trim().toLowerCase();

  useEffect(() => {
    if (account && !initialEmail) void getSessionUser().then((u) => setEmail(u?.email ?? ""));
  }, [account, initialEmail]);

  async function run(fn: () => Promise<void>) {
    setError(null);
    setNote(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const send = (again = false) =>
    run(async () => {
      if (!account && !address) throw new Error("Please enter your email.");
      const r = await emailApi<{ next: "code" | "signin" | "done"; id?: string }>({
        action: "start",
        target: { kind, ref: target },
        email: address,
      });
      if (r.next === "signin") return onExistingAccount?.(address);
      if (r.next === "done") return onVerified(address, "");
      setId(r.id ?? null);
      setCode("");
      if (again) setNote("We sent a new code.");
    });

  const check = () =>
    run(async () => {
      if (code.length !== EMAIL_CODE_LENGTH) throw new Error(`Enter the ${EMAIL_CODE_LENGTH}-digit code.`);
      const r = await emailApi<{ proof?: string }>({ action: "check", id, code });
      await onVerified(address, r.proof ?? "");
    });

  return (
    <View>
      {id ? (
        <>
          <Text style={styles.copy}>We sent a {EMAIL_CODE_LENGTH}-digit code to {address}. Check your spam folder if you don't see it.</Text>
          <Text style={styles.label}>Verification code</Text>
          <TextInput style={[styles.input, styles.code]} accessibilityLabel="Verification code" value={code}
            onChangeText={(v) => setCode(cleanEmailCode(v))} keyboardType="number-pad" autoComplete="one-time-code"
            textContentType="oneTimeCode" autoFocus />
        </>
      ) : (
        <>
          <Text style={styles.copy}>
            {intro ?? (account ? `Confirm ${address || "your email"} once with a code we email you.` : "Enter your email. We'll send you a code to confirm it.")}
          </Text>
          {account ? null : (
            <>
              <Text style={styles.label}>Email</Text>
              <TextInput style={styles.input} accessibilityLabel="Email" value={email} onChangeText={setEmail}
                autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" />
            </>
          )}
        </>
      )}
      {error ? <Text style={styles.err}>{error}</Text> : null}
      {note ? <Text style={styles.ok}>{note}</Text> : null}
      <PrimaryButton label={id ? "Confirm Code" : "Email Me a Code"} busy={busy} onPress={() => void (id ? check() : send())} />
      {id ? <TextLink label="Send a new code" disabled={busy} onPress={() => void send(true)} /> : null}
      {id && !account ? <TextLink label="Change email" disabled={busy} onPress={() => { setId(null); setError(null); setNote(null); }} /> : null}
      {onCancel ? <TextLink label="Back" disabled={busy} onPress={onCancel} /> : null}
    </View>
  );
}

export function PendingEmailMatches({ onVerified }: { onVerified: () => void | Promise<void> }) {
  const count = useSyncExternalStore(subscribePendingEmailMatches, getPendingEmailMatches);
  if (!count) return null;
  return (
    <View style={styles.banner}>
      <Text style={styles.bannerTitle}>
        {count === 1 ? "We found 1 ticket or payment" : `We found ${count} tickets or payments`} for your email
      </Text>
      <EmailVerification kind="account" intro={`Verify your email to add ${count === 1 ? "it" : "them"} to your account.`}
        onVerified={() => onVerified()} />
    </View>
  );
}

const styles = StyleSheet.create({
  copy: { marginTop: 12, fontSize: 15, color: "#334155", lineHeight: 21 },
  label: { marginTop: 14, marginBottom: 6, fontSize: 13, fontWeight: "600", color: "#334155" },
  input: { borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, backgroundColor: "#fff", color: "#0f172a" },
  code: { fontSize: 22, letterSpacing: 6 },
  err: { marginTop: 12, color: "#b91c1c", fontSize: 14 },
  ok: { marginTop: 12, color: "#047857", fontSize: 14 },
  btn: { marginTop: 18, backgroundColor: "#C0392B", borderRadius: 10, paddingVertical: 14, alignItems: "center" },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  link: { marginTop: 6, paddingVertical: 8, alignItems: "center" },
  linkText: { color: "#C0392B", fontWeight: "600" },
  banner: { alignSelf: "stretch", backgroundColor: "#fffbeb", borderColor: "#fde68a", borderWidth: 1, borderRadius: 14, padding: 16, marginBottom: 16 },
  bannerTitle: { fontSize: 16, fontWeight: "800", color: "#1A1A2E" },
});
