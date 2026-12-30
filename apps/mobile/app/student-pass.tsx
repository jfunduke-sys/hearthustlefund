import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  EXISTING_ACCOUNT_COPY,
  FREE_STUDENT_PASS_LABEL,
  NEW_PASSWORD_REQUIREMENT_COPY,
  PARTICIPANT_AGE_ATTESTATION_CHECKBOX_COPY,
  PARTICIPANT_AGE_ATTESTATION_REQUIRED_ERROR,
  STUDENT_ID_NOTE,
} from "@heart-and-hustle/shared";
import EmailVerification from "../components/email-verification";
import { needsVerification } from "../lib/email-verification";
import { getApiBase, supabase } from "../lib/supabase";
import { maybeOfferBiometricUnlock } from "../lib/biometric-unlock";
import {
  claimStudentPass,
  createStudentPassAccount,
  lookupStudentPass,
  type StudentPassLookup,
} from "../lib/student-pass";

type Mode = "create" | "password" | "otp";

function Field({ label, ...props }: { label: string } & TextInputProps) {
  return (
    <>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={styles.input} accessibilityLabel={label} {...props} />
    </>
  );
}

/** Sign-in stays on this screen so the student lands back on the claim step. */
export default function StudentPassScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string }>();
  const code = typeof params.code === "string" ? params.code : "";
  const [info, setInfo] = useState<StudentPassLookup | null>(null);
  const [mode, setMode] = useState<Mode>("create");
  const [proof, setProof] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ageOk, setAgeOk] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const found = await lookupStudentPass(code);
    if (found.existingPassPath) {
      router.replace("/(tabs)/events");
      return;
    }
    setInfo(found);
  }, [code, router]);

  const run = useCallback(async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void run(load);
  }, [run, load]);

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setOtp("");
    setOtpSent(false);
  }

  const names = () => {
    const f = firstName.trim();
    const l = lastName.trim();
    if (!f || !l) throw new Error("Enter your first and last name.");
    return { firstName: f, lastName: l };
  };

  const authenticate = () =>
    run(async () => {
      const address = email.trim().toLowerCase();
      if (!address) throw new Error("Please enter your email.");
      if (mode === "otp") {
        if (!otpSent) {
          const { error: e } = await supabase.auth.signInWithOtp({
            email: address,
            options: { shouldCreateUser: false },
          });
          if (e) throw e;
          setOtpSent(true);
          return;
        }
        const { error: e } = await supabase.auth.verifyOtp({ email: address, token: otp.trim(), type: "email" });
        if (e) throw e;
      } else {
        if (mode === "create") {
          const n = names();
          if (password.length < 8) throw new Error(NEW_PASSWORD_REQUIREMENT_COPY);
          if (!ageOk) throw new Error(PARTICIPANT_AGE_ATTESTATION_REQUIRED_ERROR);
          await createStudentPassAccount({ code, email: address, password, proof, ...n }).catch((e) => {
            if (needsVerification(e)) setProof(null);
            throw e;
          });
          setMode("password");
        }
        const { error: e } = await supabase.auth.signInWithPassword({ email: address, password });
        if (e) throw e;
      }
      setPassword("");
      await maybeOfferBiometricUnlock();
      await load();
    });

  const claim = () =>
    run(async () => {
      await claimStudentPass({ code, ...(info?.account?.name ? {} : names()) });
      router.replace("/(tabs)/events");
    });

  const nameFields = (
    <>
      <Field label="First name" value={firstName} onChangeText={setFirstName} autoCapitalize="words" autoComplete="given-name" />
      <Field label="Last name" value={lastName} onChangeText={setLastName} autoCapitalize="words" autoComplete="family-name" />
    </>
  );
  const submit = (label: string, onPress: () => void) => (
    <>
      {error ? <Text style={styles.err}>{error}</Text> : null}
      <Pressable style={styles.btn} onPress={onPress} disabled={busy} accessibilityRole="button">
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>{label}</Text>}
      </Pressable>
    </>
  );
  const link = (label: string, onPress: () => void) => (
    <Pressable style={styles.link} onPress={onPress} accessibilityRole="button">
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );

  if (!info) {
    return (
      <View style={styles.center}>
        {error ? <Text style={styles.err}>{error}</Text> : <ActivityIndicator size="large" color="#C0392B" />}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : "height"} keyboardVerticalOffset={100}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.badge}>{FREE_STUDENT_PASS_LABEL}</Text>
        <Text style={styles.title}>{info.campaignTitle}</Text>
        <Text style={styles.sub}>{[info.organizationName, info.programName].filter(Boolean).join(" · ")}</Text>
        <Text style={styles.note}>
          {info.unavailable ?? `This pass is free and covers one student. ${STUDENT_ID_NOTE}`}
        </Text>

        {info.account ? (
          <>
            <Text style={styles.hint}>Signed in as {info.account.email}</Text>
            {info.unavailable ? null : info.account.verified === false ? (
              <EmailVerification kind="account" email={info.account.email}
                onVerified={() => setInfo({ ...info, account: { ...info.account!, verified: true } })} />
            ) : (
              <>
                {info.account.name ? (
                  <>
                    <Text style={styles.label}>Name on your pass</Text>
                    <Text style={styles.name}>{info.account.name}</Text>
                  </>
                ) : (
                  nameFields
                )}
                <Text style={styles.hint}>
                  The name on this pass must match your student ID and cannot be changed after you claim it.
                </Text>
                {submit("Claim my Free Student Pass", () => void claim())}
              </>
            )}
          </>
        ) : (
          <>
            <View style={styles.tabs}>
              {(["create", "password"] as const).map((m) => {
                const on = m === "create" ? mode === "create" : mode !== "create";
                return (
                  <Pressable key={m} style={[styles.tab, on && styles.tabOn]} onPress={() => switchMode(m)} accessibilityRole="button">
                    <Text style={[styles.tabText, on && styles.tabTextOn]}>{m === "create" ? "Create Account" : "Sign In"}</Text>
                  </Pressable>
                );
              })}
            </View>
            {mode === "create" && !proof ? (
              <>
                {error ? <Text style={styles.err}>{error}</Text> : null}
                <EmailVerification kind="student" target={info.code} email={email}
                  intro="Start with your email. We'll send you a code, then you'll create your account."
                  onVerified={(address, p) => { setEmail(address); setProof(p); setError(null); }}
                  onExistingAccount={(address) => { setEmail(address); switchMode("password"); setError(EXISTING_ACCOUNT_COPY); }} />
              </>
            ) : (
            <>
            {mode === "create" ? nameFields : null}
            <Field label="Email" value={email} onChangeText={(v) => { setEmail(v); setProof(null); }} autoCapitalize="none" keyboardType="email-address" autoComplete="email" editable={!otpSent && mode !== "create"} />
            {mode === "otp" ? (
              otpSent ? (
                <Field label="Code from your email" value={otp} onChangeText={setOtp} keyboardType="number-pad" autoComplete="one-time-code" />
              ) : null
            ) : (
              <>
                <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === "create" ? "new-password" : "password"} />
                {mode === "create" ? <Text style={styles.hint}>{NEW_PASSWORD_REQUIREMENT_COPY}</Text> : null}
              </>
            )}
            {mode === "create" ? (
              <Pressable style={styles.checkRow} onPress={() => setAgeOk((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: ageOk }}>
                <View style={[styles.box, ageOk && styles.boxOn]} />
                <Text style={styles.checkText}>{PARTICIPANT_AGE_ATTESTATION_CHECKBOX_COPY}</Text>
              </Pressable>
            ) : null}
            {submit(mode === "create" ? "Create Account" : mode === "otp" && !otpSent ? "Email me a code" : "Sign In", () => void authenticate())}
            {mode !== "create" ? (
              <>
                {link(mode === "otp" ? "Use a password" : "Sign in with an email code", () => switchMode(mode === "otp" ? "password" : "otp"))}
                {link("Forgot Password?", () => void Linking.openURL(`${getApiBase().replace(/\/$/, "")}/forgot-password`))}
              </>
            ) : null}
            </>
            )}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: "#f8fafc" },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
  scroll: { padding: 24, paddingBottom: 64 },
  badge: { alignSelf: "flex-start", backgroundColor: "#6d28d9", color: "#fff", fontWeight: "900", letterSpacing: 1.5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6, overflow: "hidden" },
  title: { marginTop: 12, fontSize: 24, fontWeight: "800", color: "#1A1A2E" },
  sub: { marginTop: 6, fontSize: 15, color: "#64748b" },
  note: { marginTop: 14, backgroundColor: "#f5f3ff", color: "#4c1d95", padding: 12, borderRadius: 10, overflow: "hidden", lineHeight: 20 },
  name: { fontSize: 22, fontWeight: "800", color: "#1A1A2E" },
  tabs: { flexDirection: "row", gap: 8, marginTop: 20 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: "#cbd5e1", alignItems: "center", backgroundColor: "#fff" },
  tabOn: { backgroundColor: "#1A1A2E", borderColor: "#1A1A2E" },
  tabText: { fontWeight: "700", color: "#1A1A2E" },
  tabTextOn: { color: "#fff" },
  label: { marginTop: 16, marginBottom: 6, fontSize: 13, fontWeight: "600", color: "#334155" },
  input: { borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, backgroundColor: "#fff", color: "#0f172a" },
  hint: { marginTop: 8, fontSize: 13, color: "#64748b", lineHeight: 18 },
  checkRow: { marginTop: 18, flexDirection: "row", alignItems: "flex-start", gap: 10 },
  box: { width: 22, height: 22, borderRadius: 4, borderWidth: 2, borderColor: "#94a3b8", backgroundColor: "#fff" },
  boxOn: { backgroundColor: "#C0392B", borderColor: "#C0392B" },
  checkText: { flex: 1, fontSize: 14, color: "#334155", lineHeight: 20 },
  err: { marginTop: 12, color: "#b91c1c", fontSize: 14 },
  btn: { marginTop: 20, backgroundColor: "#C0392B", borderRadius: 10, paddingVertical: 14, alignItems: "center" },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
  link: { marginTop: 8, paddingVertical: 8, alignItems: "center" },
  linkText: { color: "#C0392B", fontWeight: "600" },
});
