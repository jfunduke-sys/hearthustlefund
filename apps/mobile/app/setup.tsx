import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Keyboard,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  NEW_PASSWORD_REQUIREMENT_COPY,
  PARTICIPANT_AGE_ATTESTATION_CHECKBOX_COPY,
  PARTICIPANT_AGE_ATTESTATION_REQUIRED_ERROR,
} from "@heart-and-hustle/shared";
import { getApiBase, supabase } from "../lib/supabase";
import { getPostAuthHrefForCurrentUser } from "../lib/post-auth-route";
import { maybeOfferBiometricUnlock } from "../lib/biometric-unlock";
import { getSessionUser } from "../lib/auth-user";
import { joinFundraiserAuthenticated } from "../lib/fundraiser-join";
import {
  joinFullName,
  loadSignedInParticipantName,
  splitFullName,
} from "../lib/participant-name";

function first(v: string | string[] | undefined) {
  if (Array.isArray(v)) return v[0];
  return v;
}

export default function SetupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  /** Stack header (~44) + status bar — keeps focused fields above keyboard on iOS. */
  const keyboardVerticalOffset =
    Platform.OS === "ios" ? insets.top + 52 : 0;
  const params = useLocalSearchParams<{
    fundraiserId?: string | string[];
    schoolName?: string | string[];
    teamName?: string | string[];
  }>();
  const fundraiserId = first(params.fundraiserId);
  const schoolName = first(params.schoolName);
  const teamName = first(params.teamName);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [jersey, setJersey] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [alreadySignedIn, setAlreadySignedIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const firstNameRef = useRef<TextInput>(null);
  const lastNameRef = useRef<TextInput>(null);
  const jerseyRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);

  useEffect(() => {
    void (async () => {
      const user = await getSessionUser();
      setAlreadySignedIn(Boolean(user));
      if (!user) return;
      const existingName = await loadSignedInParticipantName();
      if (!existingName) return;
      const split = splitFullName(existingName);
      setFirstName((current) => current || split.firstName);
      setLastName((current) => current || split.lastName);
    })();
  }, []);

  async function onSubmit() {
    setError(null);
    if (!fundraiserId || !teamName) {
      setError("Missing fundraiser. Go back and join again.");
      return;
    }
    if (!firstName.trim() || !lastName.trim()) {
      setError("Please enter your first and last name.");
      return;
    }
    const fullName = joinFullName(firstName, lastName);
    if (!alreadySignedIn) {
      if (!email.trim()) {
        setError("Please enter your first name, last name, and email.");
        return;
      }
      if (password.length < 8) {
        setError(NEW_PASSWORD_REQUIREMENT_COPY);
        return;
      }
      if (!ageConfirmed) {
        setError(PARTICIPANT_AGE_ATTESTATION_REQUIRED_ERROR);
        return;
      }
    }
    Keyboard.dismiss();
    setLoading(true);
    try {
      if (alreadySignedIn) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token) {
          throw new Error("Session expired. Sign in again, then join.");
        }
        await joinFundraiserAuthenticated({
          accessToken: session.access_token,
          fundraiserId,
          fullName,
          teamName,
          jerseyNumber: jersey.trim() || null,
        });
        await maybeOfferBiometricUnlock();
        router.replace(await getPostAuthHrefForCurrentUser());
        return;
      }

      const base = getApiBase();
      const loginEmail = email.trim().toLowerCase();

      let res: Response;
      try {
        res = await fetch(`${base}/api/public/athlete-signup`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fundraiserId,
            email: loginEmail,
            password,
            fullName,
            teamName: teamName ?? "",
            jerseyNumber: jersey.trim() || null,
            confirmAge13OrOlder: true,
          }),
        });
      } catch (fetchErr) {
        const msg =
          fetchErr instanceof Error ? fetchErr.message.toLowerCase() : "";
        const looksNetwork =
          msg.includes("network") ||
          msg.includes("internet") ||
          msg.includes("failed to fetch") ||
          msg.includes("not available") ||
          msg.includes("unreachable");
        throw new Error(
          looksNetwork
            ? "Couldn't reach the server. Check Wi‑Fi or cellular data. If you already tapped Create once, your account may still exist—go back, open the Sign in tab, and try this email and password before creating again."
            : "Could not reach the server. Try again in a moment."
        );
      }

      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(payload.error || "Could not create your account.");
      }

      // Clear any partial/stale GoTrue session in AsyncStorage so auto-refresh does not
      // run against a missing or invalid refresh token (common after reinstall / Expo Go).
      await supabase.auth.signOut({ scope: "local" });

      const { data: signInData, error: signErr } =
        await supabase.auth.signInWithPassword({
          email: loginEmail,
          password,
        });
      if (signErr) {
        const sm = signErr.message.toLowerCase();
        const looksNetwork =
          sm.includes("network") ||
          sm.includes("fetch") ||
          sm.includes("internet") ||
          sm.includes("not available") ||
          sm.includes("unreachable");
        throw new Error(
          looksNetwork
            ? "Your account may be ready, but we couldn't finish signing in (connection issue). Go back, open the Sign in tab, and use this same email and password—do not create the account again."
            : `Couldn't sign you in (${signErr.message}). Try the Sign in tab with this email and password.`
        );
      }
      if (!signInData.session) {
        throw new Error(
          "Session did not start. Open the Sign in tab and use this email and password."
        );
      }

      await maybeOfferBiometricUnlock();
      router.replace(await getPostAuthHrefForCurrentUser());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Setup failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
      >
        <Text style={styles.hint}>
          {teamName ?? ""} · {schoolName ?? ""}
        </Text>
        <Text style={styles.label}>First name</Text>
        <TextInput
          ref={firstNameRef}
          style={styles.input}
          value={firstName}
          onChangeText={setFirstName}
          autoCapitalize="words"
          textContentType="givenName"
          autoComplete="given-name"
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() => lastNameRef.current?.focus()}
        />
        <Text style={styles.label}>Last name</Text>
        <TextInput
          ref={lastNameRef}
          style={styles.input}
          value={lastName}
          onChangeText={setLastName}
          autoCapitalize="words"
          textContentType="familyName"
          autoComplete="family-name"
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() => jerseyRef.current?.focus()}
        />
        <Text style={styles.label}>Team name (confirm)</Text>
        <TextInput style={styles.input} value={teamName ?? ""} editable={false} />
        <Text style={styles.label}>Jersey number</Text>
        <TextInput
          ref={jerseyRef}
          style={styles.input}
          value={jersey}
          onChangeText={setJersey}
          textContentType="none"
          returnKeyType="next"
          blurOnSubmit={false}
          onSubmitEditing={() =>
            alreadySignedIn ? void onSubmit() : emailRef.current?.focus()
          }
        />
        {alreadySignedIn ? (
          <Text style={styles.fieldHint}>
            You are signed in — we will add this fundraiser to your account.
          </Text>
        ) : (
          <>
            <Text style={styles.label}>Email (account)</Text>
            <TextInput
              ref={emailRef}
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
            <Text style={styles.label}>Password</Text>
            <Text style={styles.fieldHint}>{NEW_PASSWORD_REQUIREMENT_COPY}</Text>
            <TextInput
              ref={passwordRef}
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="new-password"
              textContentType="newPassword"
              returnKeyType="done"
              blurOnSubmit={false}
              onSubmitEditing={() => void onSubmit()}
            />

            <Text style={[styles.fieldHint, styles.afterPasswordHint]}>
              After you&apos;re in, optional fundraiser reminder texts are under
              Dashboard → Your Contact Info (separate from creating your account).
            </Text>

            <Pressable
              style={styles.ageCheckRow}
              onPress={() => setAgeConfirmed((v) => !v)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: ageConfirmed }}
            >
              <View
                style={[styles.ageCheckBox, ageConfirmed && styles.ageCheckBoxOn]}
              >
                {ageConfirmed ? <Text style={styles.ageCheckMark}>✓</Text> : null}
              </View>
              <Text style={styles.ageCheckLabel}>
                {PARTICIPANT_AGE_ATTESTATION_CHECKBOX_COPY}
              </Text>
            </Pressable>
          </>
        )}

        {error ? <Text style={styles.err}>{error}</Text> : null}
        <Pressable style={styles.btn} onPress={() => void onSubmit()} disabled={loading}>
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.btnText}>
              {alreadySignedIn ? "Join fundraiser" : "Create account & join"}
            </Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: "#f8fafc" },
  scrollContent: {
    padding: 20,
    paddingBottom: 48,
    flexGrow: 1,
  },
  hint: { fontSize: 15, color: "#64748b", marginBottom: 16 },
  label: { fontWeight: "600", color: "#1A1A2E", marginTop: 10, marginBottom: 4 },
  fieldHint: {
    fontSize: 13,
    color: "#64748b",
    marginBottom: 6,
    lineHeight: 18,
  },
  afterPasswordHint: {
    marginTop: 14,
    marginBottom: 0,
  },
  ageCheckRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    marginTop: 16,
  },
  ageCheckBox: {
    width: 22,
    height: 22,
    borderWidth: 1.5,
    borderColor: "#94a3b8",
    borderRadius: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
    marginTop: 1,
  },
  ageCheckBoxOn: {
    borderColor: "#C0392B",
    backgroundColor: "#C0392B",
  },
  ageCheckMark: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 16,
  },
  ageCheckLabel: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    color: "#334155",
  },
  input: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    padding: 12,
    fontSize: 16,
    backgroundColor: "#fff",
  },
  err: { color: "#b91c1c", marginTop: 12 },
  btn: {
    marginTop: 20,
    backgroundColor: "#C0392B",
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: "center",
  },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 16 },
});
