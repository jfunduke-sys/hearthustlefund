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
import * as Linking from "expo-linking";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  EXISTING_ACCOUNT_COPY,
  NEW_PASSWORD_REQUIREMENT_COPY,
  PARTICIPANT_AGE_ATTESTATION_CHECKBOX_COPY,
  PARTICIPANT_AGE_ATTESTATION_REQUIRED_ERROR,
} from "@heart-and-hustle/shared";
import {
  joinPaymentCampaignAuthenticated,
  lookupPaymentCampaign,
  payShareUrl,
  payUrl,
  signupPaymentParticipant,
} from "../lib/payment-campaign";
import { maybeOfferBiometricUnlock } from "../lib/biometric-unlock";
import { getSessionUser } from "../lib/auth-user";
import {
  joinFullName,
  loadSignedInParticipantName,
  splitFullName,
} from "../lib/participant-name";
import { supabase } from "../lib/supabase";
import EmailVerification, { PrimaryButton, TextLink } from "../components/email-verification";
import { emailApi, needsVerification } from "../lib/email-verification";
import TicketPriceOptions from "../components/ticket-price-options";

function first(v: string | string[] | undefined) {
  if (Array.isArray(v)) return v[0];
  return v;
}

export default function PaySetupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboardVerticalOffset =
    Platform.OS === "ios" ? insets.top + 52 : 0;
  const params = useLocalSearchParams<{
    joinCode?: string | string[];
    campaignTitle?: string | string[];
    organizationName?: string | string[];
    programName?: string | string[];
    amountDue?: string | string[];
    kind?: string | string[];
    doublePrice?: string | string[];
  }>();
  const joinCode = first(params.joinCode) ?? "";
  const [campaignTitle, setCampaignTitle] = useState(
    first(params.campaignTitle) ?? "Join"
  );
  const [organizationName, setOrganizationName] = useState(
    first(params.organizationName) ?? ""
  );
  const [programName, setProgramName] = useState(
    first(params.programName) ?? ""
  );
  const [amountDue, setAmountDue] = useState(
    Number(first(params.amountDue) ?? "0")
  );
  const [kind, setKind] = useState<"event" | "payment">(
    first(params.kind) === "event" ? "event" : "payment"
  );
  const [doublePrice, setDoublePrice] = useState(Number(first(params.doublePrice) ?? "0") || 0);
  const isEvent = kind === "event";
  const paidEvent = isEvent && Number.isFinite(amountDue) && amountDue > 0;
  const freeEvent = isEvent && Number.isFinite(amountDue) && amountDue === 0;

  async function openPaidEventCheckout(token: string) {
    if (!paidEvent || !token) return;
    try {
      await Linking.openURL(payUrl(token));
    } catch {
      /* Guest can still open the pay page from My Events. */
    }
  }

  async function finishJoin(token: string) {
    await openPaidEventCheckout(token);
    if (isEvent) {
      router.replace("/(tabs)/events");
      return;
    }
    router.replace("/(tabs)/payments");
  }

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alreadySignedIn, setAlreadySignedIn] = useState(false);
  const [requiresVerified, setRequiresVerified] = useState(false);
  const [proof, setProof] = useState<string | null>(null);
  const [step, setStep] = useState<"form" | "verify" | "signin" | "choice">("form");
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const gatedSignup = requiresVerified && !alreadySignedIn && !proof;

  const firstNameRef = useRef<TextInput>(null);
  const lastNameRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);

  useEffect(() => {
    void (async () => {
      const user = await getSessionUser();
      setAlreadySignedIn(Boolean(user));
      if (!user) return;
      setEmail(user.email ?? "");
      const existingName = await loadSignedInParticipantName();
      if (!existingName) return;
      const split = splitFullName(existingName);
      setFirstName((current) => current || split.firstName);
      setLastName((current) => current || split.lastName);
    })();
  }, []);

  useEffect(() => {
    if (!joinCode) return;
    void lookupPaymentCampaign(joinCode)
      .then((campaign) => {
        setCampaignTitle(campaign.campaignTitle);
        setOrganizationName(campaign.organizationName);
        setProgramName(campaign.programName);
        setAmountDue(campaign.amountDue);
        setDoublePrice(campaign.doublePrice ?? 0);
        setRequiresVerified(campaign.requiresVerifiedEmail === true);
        setKind(campaign.kind === "event" ? "event" : "payment");
      })
      .catch(() => {
        /* Keep the join params if lookup is unavailable. */
      });
  }, [joinCode]);

  async function onSubmit() {
    setError(null);
    if (!joinCode) {
      setError("Missing join code. Go back and try again.");
      return;
    }
    if (!firstName.trim() || !lastName.trim()) {
      setError("Enter the participant first and last name.");
      return;
    }
    const fullName = joinFullName(firstName, lastName);

    Keyboard.dismiss();
    if (gatedSignup) {
      if (phone.trim() && phone.replace(/\D/g, "").length < 10) {
        setError("Enter a valid 10-digit U.S. phone, or leave it blank.");
        return;
      }
      setStep("verify");
      return;
    }
    setLoading(true);
    try {
      const existing = await getSessionUser();
      if (existing) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token) {
          throw new Error("Session expired. Sign in again, then join.");
        }
        const joined = await joinPaymentCampaignAuthenticated({
          accessToken: session.access_token,
          joinCode,
          fullName,
          phone: phone.trim() || null,
        });
        await maybeOfferBiometricUnlock();
        await finishJoin(joined.token);
        return;
      }

      if (!email.trim()) {
        setError("Please enter your email.");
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

      const loginEmail = email.trim().toLowerCase();
      const signedUp = await signupPaymentParticipant({
        joinCode,
        email: loginEmail,
        password,
        fullName,
        phone: phone.trim() || null,
        proof,
      });

      await supabase.auth.signOut({ scope: "local" });
      const { data: signInData, error: signErr } =
        await supabase.auth.signInWithPassword({
          email: loginEmail,
          password,
        });
      if (signErr || !signInData.session) {
        throw new Error(
          "Account may be ready — open Sign In with this email and password."
        );
      }
      await maybeOfferBiometricUnlock();
      await finishJoin(signedUp.token);
    } catch (e: unknown) {
      if (needsVerification(e)) {
        setRequiresVerified(true);
        setProof(null);
        setStep("verify");
        return;
      }
      setError(e instanceof Error ? e.message : "Setup failed");
    } finally {
      setLoading(false);
    }
  }

  async function attempt(fn: () => Promise<void>) {
    Keyboard.dismiss();
    setError(null);
    setLoading(true);
    try {
      await fn();
    } catch (e) {
      if (needsVerification(e)) {
        setProof(null);
        setStep("verify");
      } else {
        setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  const showGuestTicket = () =>
    attempt(async () => {
      let token = guestToken;
      if (!token) {
        const r = await emailApi<{ token: string }>({
          action: "join",
          joinCode,
          email,
          proof,
          name: joinFullName(firstName, lastName),
          phone: phone.trim() || null,
        });
        token = r.token;
        setGuestToken(token);
      }
      await Linking.openURL(payShareUrl(token));
    });

  const signInHere = () =>
    attempt(async () => {
      if (!password) throw new Error("Enter your password.");
      const { error: e } = await supabase.auth.signInWithPassword({ email, password });
      if (e) throw e;
      setPassword("");
      setAlreadySignedIn(true);
      setStep("form");
    });

  const goTo = (next: typeof step) => {
    setError(null);
    setStep(next);
  };

  const beforeChoice = gatedSignup || (step !== "form" && !alreadySignedIn);
  const screenTitle = beforeChoice ? "Get Free Ticket" : isEvent
    ? alreadySignedIn
      ? paidEvent
        ? "Your Details"
        : "Join"
      : "Create Account"
    : "Join Payment";
  const eyebrow = beforeChoice ? "Free ticket" : isEvent
    ? alreadySignedIn
      ? paidEvent
        ? "Event tickets"
        : "Join"
      : "Create Account"
    : "Payment collection";
  const buttonLabel = gatedSignup ? "Continue" : isEvent
    ? alreadySignedIn
      ? paidEvent
        ? "Continue to Checkout"
        : "Join"
      : paidEvent
        ? "Create Account & Continue"
        : "Create Account"
    : alreadySignedIn
      ? "Join & Get Pay Link"
      : "Create Account & Get Pay Link";

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      <Stack.Screen options={{ title: screenTitle }} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <Text style={styles.title}>{campaignTitle}</Text>
        <Text style={styles.sub}>
          {[organizationName, programName].filter(Boolean).join(" · ")}
        </Text>
        {freeEvent ? (
          <Text style={styles.amount}>Free event</Text>
        ) : paidEvent && doublePrice > 0 ? (
          <TicketPriceOptions single={amountDue} double={doublePrice} />
        ) : Number.isFinite(amountDue) && amountDue > 0 ? (
          <Text style={styles.amount}>
            {isEvent ? "Ticket price" : "Amount due"}: ${amountDue.toFixed(2)}
          </Text>
        ) : null}

        {step === "verify" ? (
          alreadySignedIn ? (
            <EmailVerification kind="account" email={email} onCancel={() => goTo("form")}
              onVerified={() => { goTo("form"); void onSubmit(); }} />
          ) : (
            <EmailVerification kind="event" target={joinCode} email={email} onCancel={() => goTo("form")}
              intro="This event asks for a verified email. We'll send you a code. One ticket per email."
              onVerified={(address, p) => { setEmail(address); setProof(p); setGuestToken(null); goTo("choice"); }}
              onExistingAccount={(address) => { setEmail(address); setPassword(""); goTo("signin"); }} />
          )
        ) : step === "signin" ? (
          <>
            <Text style={styles.amount}>{EXISTING_ACCOUNT_COPY}</Text>
            <Text style={styles.hint}>{email}</Text>
            <Text style={styles.label}>Password</Text>
            <TextInput style={styles.input} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
            {error ? <Text style={styles.err}>{error}</Text> : null}
            <PrimaryButton label="Sign In" busy={loading} onPress={() => void signInHere()} />
            <TextLink label="Forgot password or use an email code" onPress={() => router.push("/login")} />
            <TextLink label="Use a different email" onPress={() => { setEmail(""); goTo("verify"); }} />
          </>
        ) : step === "choice" ? (
          <>
            <Text style={styles.amount}>{email} is verified.</Text>
            <Text style={[styles.hint, { fontSize: 15, lineHeight: 21 }]}>Create an account to keep your ticket in My Events, or just open your ticket.</Text>
            {error ? <Text style={styles.err}>{error}</Text> : null}
            <PrimaryButton label="Create an Account" onPress={() => goTo("form")} />
            <TextLink label={loading ? "One moment…" : "Show My Ticket"} disabled={loading} onPress={() => void showGuestTicket()} />
          </>
        ) : (
        <>
        <Text style={styles.label}>First name</Text>
        <TextInput
          ref={firstNameRef}
          style={styles.input}
          value={firstName}
          onChangeText={setFirstName}
          autoCapitalize="words"
          autoComplete="given-name"
          textContentType="givenName"
          returnKeyType="next"
          onSubmitEditing={() => lastNameRef.current?.focus()}
        />

        <Text style={styles.label}>Last name</Text>
        <TextInput
          ref={lastNameRef}
          style={styles.input}
          value={lastName}
          onChangeText={setLastName}
          autoCapitalize="words"
          autoComplete="family-name"
          textContentType="familyName"
          returnKeyType="next"
          onSubmitEditing={() => emailRef.current?.focus()}
        />

        <Text style={styles.label}>Phone (Optional)</Text>
        <TextInput
          style={styles.input}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />

        {alreadySignedIn ? (
          <Text style={styles.hint}>
            {isEvent
              ? "You are signed in — we will add this event ticket to your account."
              : "You are signed in — we will add this payment campaign to your account."}
          </Text>
        ) : gatedSignup ? (
          <Text style={styles.hint}>
            Next, you will confirm your email with a code we send you.
          </Text>
        ) : (
          <>
            <Text style={styles.label}>Email</Text>
            <TextInput
              ref={emailRef}
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              editable={!proof}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
            />

            <Text style={styles.label}>Password</Text>
            <TextInput
              ref={passwordRef}
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="new-password"
            />
            <Text style={styles.hint}>{NEW_PASSWORD_REQUIREMENT_COPY}</Text>

            <Pressable
              style={styles.checkRow}
              onPress={() => setAgeConfirmed((v) => !v)}
            >
              <View style={[styles.box, ageConfirmed && styles.boxOn]} />
              <Text style={styles.checkText}>
                {PARTICIPANT_AGE_ATTESTATION_CHECKBOX_COPY}
              </Text>
            </Pressable>
          </>
        )}

        {error ? <Text style={styles.err}>{error}</Text> : null}

        <Pressable
          style={styles.btn}
          onPress={() => void onSubmit()}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.btnText}>{buttonLabel}</Text>
          )}
        </Pressable>
        {proof && !alreadySignedIn ? <TextLink label="Back" onPress={() => goTo("choice")} /> : null}
        </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: "#f8fafc" },
  scroll: { padding: 24, paddingBottom: 48 },
  eyebrow: {
    fontSize: 12,
    fontWeight: "700",
    color: "#C0392B",
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  title: {
    marginTop: 8,
    fontSize: 24,
    fontWeight: "800",
    color: "#1A1A2E",
  },
  sub: { marginTop: 6, fontSize: 15, color: "#64748b" },
  amount: {
    marginTop: 10,
    fontSize: 16,
    fontWeight: "700",
    color: "#1A1A2E",
  },
  label: {
    marginTop: 16,
    marginBottom: 6,
    fontSize: 13,
    fontWeight: "600",
    color: "#334155",
  },
  input: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    backgroundColor: "#fff",
    color: "#0f172a",
  },
  hint: { marginTop: 6, fontSize: 12, color: "#64748b" },
  checkRow: {
    marginTop: 18,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  box: {
    marginTop: 2,
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: "#94a3b8",
    backgroundColor: "#fff",
  },
  boxOn: { backgroundColor: "#C0392B", borderColor: "#C0392B" },
  checkText: { flex: 1, fontSize: 14, color: "#334155", lineHeight: 20 },
  err: { marginTop: 12, color: "#b91c1c", fontSize: 14 },
  btn: {
    marginTop: 20,
    backgroundColor: "#C0392B",
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 15 },
});
