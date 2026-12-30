import TicketPriceOptions from "./ticket-price-options";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  Image,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getApiBase, supabase } from "../lib/supabase";
import { assertPostSignInAccess } from "../lib/participant-campaign-access";
import { maybeOfferBiometricUnlock } from "../lib/biometric-unlock";
import { getSessionUser } from "../lib/auth-user";
import { getPostAuthHrefForCurrentUser } from "../lib/post-auth-route";
import {
  lookupPaymentCampaign,
  type PaymentCampaignLookup,
} from "../lib/payment-campaign";
import {
  isJoinLinkInput,
  parseJoinPayload,
} from "../lib/join-link";
import JoinQrScanner from "./join-qr-scanner";
import {
  TEAM_JOIN_CHARSET,
  TEAM_JOIN_CODE_LENGTH,
  isLegacyNumericJoinCode,
  isValidTeamJoinCodeFormat,
  normalizeTeamJoinCode,
  FREE_STUDENT_PASS_LABEL,
  STUDENT_ID_NOTE,
  STUDENT_PASS_CODE_LENGTH,
  isStudentPassCodeFormat,
} from "@heart-and-hustle/shared";

const APP_LOGO = require("../assets/heart-logo.png");

type Fr = {
  id: string;
  school_name: string;
  team_name: string;
  school_logo_url: string | null;
  team_logo_url: string | null;
};

function canLookup(code: string): boolean {
  return (
    isValidTeamJoinCodeFormat(code) ||
    isLegacyNumericJoinCode(code) ||
    isStudentPassCodeFormat(code)
  );
}

/** Unique logo URLs (school + team often share the same image after single upload). */
function uniqueLogoUrls(fr: Fr): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const u of [fr.school_logo_url, fr.team_logo_url]) {
    const t = u?.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}


type Props = {
  initialTab?: "join" | "signin";
  prefilledCode?: string;
  /** When true, look up payment campaigns before fundraisers. */
  preferPayment?: boolean;
  /** Signed-in Scan / Enter Code stays inside the account. */
  signedInScan?: boolean;
};

export default function AthleteEntry({
  initialTab = "join",
  prefilledCode,
  preferPayment = false,
  signedInScan = false,
}: Props) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  /** Match setup screen — status bar + typical stack/header inset so fields stay above the keyboard. */
  const keyboardVerticalOffset =
    Platform.OS === "ios" ? insets.top + 52 : 0;
  const scrollRef = useRef<ScrollView>(null);
  const [tab, setTab] = useState<"join" | "signin">(initialTab);
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signInMode, setSignInMode] = useState<"password" | "code">("password");
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signError, setSignError] = useState<string | null>(null);
  const [fundraiser, setFundraiser] = useState<Fr | null>(null);
  const [paymentCampaign, setPaymentCampaign] =
    useState<PaymentCampaignLookup | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const signInEmailRef = useRef<TextInput>(null);
  const signInPasswordRef = useRef<TextInput>(null);
  const preferPaymentRef = useRef(preferPayment);

  const fundraiserLogoUris = useMemo(
    () => (fundraiser ? uniqueLogoUrls(fundraiser) : []),
    [fundraiser]
  );

  const fetchFundraiser = useCallback(async (segment: string) => {
    const base = getApiBase();
    const res = await fetch(
      `${base}/api/public/fundraiser/${encodeURIComponent(segment)}`
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Fundraiser not found");
    return data as Fr;
  }, []);

  useEffect(() => {
    preferPaymentRef.current = preferPayment;
  }, [preferPayment]);

  useEffect(() => {
    if (prefilledCode) {
      setCode(
        isStudentPassCodeFormat(prefilledCode)
          ? normalizeTeamJoinCode(prefilledCode)
          : isLegacyNumericJoinCode(prefilledCode)
          ? prefilledCode.replace(/\D/g, "").slice(0, 6)
          : normalizeTeamJoinCode(prefilledCode).slice(0, TEAM_JOIN_CODE_LENGTH)
      );
      if (preferPayment) {
        preferPaymentRef.current = true;
      }
    }
  }, [prefilledCode, preferPayment]);

  useEffect(() => {
    if (initialTab === "signin") setTab("signin");
  }, [initialTab]);

  useEffect(() => {
    void getSessionUser().then((user) => setSignedIn(Boolean(user)));
  }, []);

  useEffect(() => {
    async function fromUrl(url: string | null) {
      const { code: c, slug, preferPayment } = parseJoinPayload(url);
      if (c) {
        setTab("join");
        setCode(c);
        preferPaymentRef.current = preferPayment === true;
        return;
      }
      if (slug) {
        setLoading(true);
        setError(null);
        try {
          const fr = await fetchFundraiser(slug);
          setFundraiser(fr);
          setPaymentCampaign(null);
          setTab("join");
        } catch (e: unknown) {
          setError(e instanceof Error ? e.message : "Could not open link");
        } finally {
          setLoading(false);
        }
      }
    }
    void Linking.getInitialURL().then((u) => void fromUrl(u));
    const sub = Linking.addEventListener("url", ({ url }) =>
      void fromUrl(url)
    );
    return () => sub.remove();
  }, [fetchFundraiser]);

  async function lookup(raw = code) {
    setError(null);
    setFundraiser(null);
    setPaymentCampaign(null);
    const parsed = parseJoinPayload(raw);
    if (parsed.slug) {
      setLoading(true);
      try {
        const fr = await fetchFundraiser(parsed.slug);
        setFundraiser(fr);
      } catch (e: unknown) {
        setError(
          e instanceof Error
            ? e.message
            : "Could not open that join link. Check with your coach or organizer."
        );
      } finally {
        setLoading(false);
      }
      return;
    }
    const segment = parsed.code ?? "";
    if (!canLookup(segment)) {
      setError(
        `Enter the ${TEAM_JOIN_CODE_LENGTH}-character code, paste a join link, or scan the organizer QR code.`
      );
      return;
    }
    setLoading(true);
    const preferPayment = parsed.preferPayment === true || preferPaymentRef.current;
    preferPaymentRef.current = false;
    const lookupErrorMessage = (primary: unknown, secondary: unknown) => {
      const first = primary instanceof Error ? primary.message : "";
      const second = secondary instanceof Error ? secondary.message : "";
      const generic = (msg: string) =>
        !msg || /^not found\.?$/i.test(msg) || /not found/i.test(msg);
      if (first && !generic(first)) return first;
      if (second && !generic(second)) return second;
      return first || second || "Code not found. Check with your coach or organizer.";
    };
    try {
      if (isStudentPassCodeFormat(segment)) {
        try {
          setPaymentCampaign(await lookupPaymentCampaign(segment));
        } catch (e: unknown) {
          setError(e instanceof Error ? e.message : "Code not found.");
        }
        return;
      }
      if (preferPayment) {
        let payErr: unknown;
        try {
          const pay = await lookupPaymentCampaign(segment);
          setPaymentCampaign(pay);
          return;
        } catch (e: unknown) {
          payErr = e;
        }
        try {
          const fr = await fetchFundraiser(segment);
          setFundraiser(fr);
        } catch (frErr: unknown) {
          setError(lookupErrorMessage(payErr, frErr));
        }
        return;
      }

      let frErr: unknown;
      try {
        const fr = await fetchFundraiser(segment);
        setFundraiser(fr);
        return;
      } catch (e: unknown) {
        frErr = e;
      }
      try {
        const pay = await lookupPaymentCampaign(segment);
        setPaymentCampaign(pay);
      } catch (payErr: unknown) {
        setError(lookupErrorMessage(payErr, frErr));
      }
    } finally {
      setLoading(false);
    }
  }

  async function onSignIn() {
    setSignError(null);
    setLoading(true);
    try {
      await supabase.auth.signOut({ scope: "local" });
      const { data, error: e } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (e) throw e;
      if (!data.session) {
        throw new Error("Session did not start. Try again.");
      }
      const access = await assertPostSignInAccess(data.session.user.id);
      if (!access.ok) {
        throw new Error(access.error || "Sign in not allowed.");
      }
      await maybeOfferBiometricUnlock();
      router.replace(access.href);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Sign in failed";
      const low = msg.toLowerCase();
      const looksNetwork =
        low.includes("network") ||
        low.includes("fetch") ||
        low.includes("internet") ||
        low.includes("not available") ||
        low.includes("unreachable");
      setSignError(
        looksNetwork
          ? "Couldn't reach the account service (not your Railway site). Try cellular or different Wi‑Fi. If it persists, check Expo → Environment variables → production: EXPO_PUBLIC_SUPABASE_URL must be your https://…supabase.co URL with no spaces, then create a new TestFlight build."
          : msg
      );
    } finally {
      setLoading(false);
    }
  }

  function openForgotPassword() {
    const base = getApiBase().replace(/\/$/, "");
    void Linking.openURL(`${base}/forgot-password`);
  }

  async function finishSignedIn(userId: string) {
    const access = await assertPostSignInAccess(userId);
    if (!access.ok) {
      throw new Error(access.error || "Sign in not allowed.");
    }
    await maybeOfferBiometricUnlock();
    router.replace(access.href);
  }

  async function onSendEmailCode() {
    setSignError(null);
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) {
      setSignError("Enter the email for your account.");
      return;
    }
    setLoading(true);
    try {
      const { error: e } = await supabase.auth.signInWithOtp({
        email: trimmed,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: `${getApiBase().replace(/\/$/, "")}/auth/app-signin`,
        },
      });
      if (e) throw e;
      setOtpSent(true);
    } catch (e: unknown) {
      setSignError(e instanceof Error ? e.message : "Could not send the email code.");
    } finally {
      setLoading(false);
    }
  }

  async function onVerifyEmailCode() {
    setSignError(null);
    const trimmed = email.trim().toLowerCase();
    const token = otpCode.trim();
    if (!trimmed || token.length < 6) {
      setSignError("Enter the 6-digit code from your email.");
      return;
    }
    setLoading(true);
    try {
      await supabase.auth.signOut({ scope: "local" });
      const { data, error: e } = await supabase.auth.verifyOtp({
        email: trimmed,
        token,
        type: "email",
      });
      if (e) throw e;
      if (!data.session) {
        throw new Error("Session did not start. Try again.");
      }
      await finishSignedIn(data.session.user.id);
    } catch (e: unknown) {
      setSignError(e instanceof Error ? e.message : "That code did not work.");
    } finally {
      setLoading(false);
    }
  }

  function onChangeCode(t: string) {
    setFundraiser(null);
    setPaymentCampaign(null);
    setError(null);
    if (isJoinLinkInput(t)) {
      setCode(t.trim());
      return;
    }
    const u = t.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const digitsOnly = u.replace(/\D/g, "");
    if (digitsOnly.length === u.length && u.length <= 6) {
      setCode(digitsOnly.slice(0, 6));
      return;
    }
    let out = "";
    for (const c of u.slice(0, STUDENT_PASS_CODE_LENGTH)) {
      if (TEAM_JOIN_CHARSET.includes(c)) out += c;
    }
    setCode(out);
  }

  function onScanned(payload: string) {
    setScannerOpen(false);
    const parsed = parseJoinPayload(payload);
    if (parsed.code) setCode(parsed.code);
    else setCode(payload);
    void lookup(payload);
  }

  function clearTeamChoice() {
    setFundraiser(null);
    setPaymentCampaign(null);
    setError(null);
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={keyboardVerticalOffset}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
      >
        {signedInScan ? null : (
          <>
            <Image source={APP_LOGO} style={styles.appLogo} resizeMode="contain" />
            <Text style={styles.title}>Heart & Hustle</Text>
            <Text style={styles.sub}>Fundraising, payments, and events</Text>
          </>
        )}
        {signedIn && !signedInScan ? (
          <Pressable
            style={styles.linkBtn}
            onPress={() => {
              void getPostAuthHrefForCurrentUser().then((href) =>
                router.replace(href)
              );
            }}
          >
            <Text style={styles.linkBtnText}>Back to Home</Text>
          </Pressable>
        ) : null}

        {signedInScan ? (
          <Text style={styles.sub}>
            Scan a QR code or enter a join code for a new event, payment, or
            fundraiser.
          </Text>
        ) : (
          <View style={styles.segment}>
            <Pressable
              style={[styles.segBtn, tab === "join" && styles.segBtnActive]}
              onPress={() => setTab("join")}
            >
              <Text
                style={[styles.segText, tab === "join" && styles.segTextActive]}
              >
                Enter Code
              </Text>
            </Pressable>
            <Pressable
              style={[styles.segBtn, tab === "signin" && styles.segBtnActive]}
              onPress={() => setTab("signin")}
            >
              <Text
                style={[styles.segText, tab === "signin" && styles.segTextActive]}
              >
                Sign In
              </Text>
            </Pressable>
          </View>
        )}

        {tab === "join" || signedInScan ? (
          <View style={styles.panel}>
            {!fundraiser && !paymentCampaign ? (
              <>
                <Text style={styles.hint}>
                  Enter the 7-character code, paste a join link, or scan the
                  organizer QR code. We detect whether it is a fundraiser,
                  payment campaign, or event.
                </Text>
                <Text style={styles.label}>Join Code or Link</Text>
                <TextInput
                  value={code}
                  onChangeText={onChangeCode}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={Array(TEAM_JOIN_CODE_LENGTH).fill("•").join("")}
                  style={[
                    styles.codeInput,
                    isJoinLinkInput(code) ? styles.linkInput : null,
                  ]}
                />
                <Pressable
                  style={styles.btnDark}
                  onPress={() => void lookup()}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.btnText}>Continue</Text>
                  )}
                </Pressable>
                <Pressable
                  style={styles.btnOutline}
                  onPress={() => setScannerOpen(true)}
                  disabled={loading}
                >
                  <Text style={styles.btnOutlineText}>Scan QR code</Text>
                </Pressable>
                {error ? <Text style={styles.err}>{error}</Text> : null}
              </>
            ) : paymentCampaign?.freeStudentPass ? (
              <View style={styles.card}>
                <Text style={[styles.foundLabel, { color: "#6d28d9" }]}>
                  {FREE_STUDENT_PASS_LABEL}
                </Text>
                <Text style={styles.school}>{paymentCampaign.organizationName}</Text>
                <Text style={styles.team}>{paymentCampaign.campaignTitle}</Text>
                <Text style={styles.createHint}>{STUDENT_ID_NOTE}</Text>
                <Pressable
                  style={styles.btnPrimary}
                  onPress={() =>
                    router.push({
                      pathname: "/student-pass",
                      params: { code: paymentCampaign.joinCode },
                    })
                  }
                >
                  <Text style={styles.btnText}>
                    {signedIn ? "Continue" : "Sign In or Create Account"}
                  </Text>
                </Pressable>
                <Pressable style={styles.linkBtn} onPress={clearTeamChoice} hitSlop={12}>
                  <Text style={styles.linkBtnText}>Use a Different Code</Text>
                </Pressable>
              </View>
            ) : paymentCampaign ? (
              <View style={styles.card}>
                <Text style={styles.foundLabel}>
                  {paymentCampaign.kind === "event"
                    ? "Event found"
                    : "Payment campaign found"}
                </Text>
                <Text style={styles.school}>
                  {paymentCampaign.organizationName}
                </Text>
                <Text style={styles.team}>{paymentCampaign.campaignTitle}</Text>
                {paymentCampaign.programName ? (
                  <Text style={styles.createHint}>
                    {paymentCampaign.programName}
                  </Text>
                ) : null}
                {paymentCampaign.doublePrice ? (
                  <TicketPriceOptions
                    single={paymentCampaign.amountDue}
                    double={paymentCampaign.doublePrice}
                  />
                ) : (
                  <Text style={styles.amountDue}>
                    {paymentCampaign.kind === "event" && paymentCampaign.amountDue === 0
                      ? "Free event"
                      : `${paymentCampaign.kind === "event" ? "Ticket price" : "Amount due"}: $${paymentCampaign.amountDue.toFixed(2)}`}
                  </Text>
                )}
                <Text style={styles.createHint}>
                  {signedIn
                    ? paymentCampaign.kind === "event" && paymentCampaign.amountDue === 0
                      ? "Join with your current account to get your free ticket and admit code."
                      : paymentCampaign.kind === "event"
                        ? "Continue with your current account, then pay for the ticket. The admit code is issued after payment."
                        : "Join with your current account to get your personal pay link and QR."
                    : paymentCampaign.kind === "event" && paymentCampaign.amountDue === 0
                      ? "Create your account to get your free ticket and admit code."
                      : paymentCampaign.kind === "event"
                        ? "Create your account, then pay for the ticket. The admit code is issued after payment."
                        : "Create your account to get your personal pay link and QR."}
                </Text>
                <Pressable
                  style={styles.btnPrimary}
                  onPress={() =>
                    router.push({
                      pathname: "/pay-setup",
                      params: {
                        joinCode: paymentCampaign.joinCode,
                        campaignTitle: paymentCampaign.campaignTitle,
                        organizationName: paymentCampaign.organizationName,
                        programName: paymentCampaign.programName,
                        amountDue: String(paymentCampaign.amountDue),
                        kind: paymentCampaign.kind ?? "payment",
                        ...(paymentCampaign.doublePrice ? { doublePrice: String(paymentCampaign.doublePrice) } : {}),
                      },
                    })
                  }
                >
                  <Text style={styles.btnText}>
                    {signedIn
                      ? paymentCampaign.kind === "event"
                        ? paymentCampaign.amountDue > 0
                          ? "Continue"
                          : "Join"
                        : "Join campaign"
                      : "Create Account"}
                  </Text>
                </Pressable>
                {paymentCampaign.studentPassOffered ? (
                  <Pressable
                    style={styles.linkBtn}
                    onPress={() => {
                      clearTeamChoice();
                      setCode("");
                      setError("Enter your 9-character Free Student Pass code.");
                    }}
                    hitSlop={12}
                  >
                    <Text style={styles.linkBtnText}>I have a Free Student Pass code</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  style={styles.linkBtn}
                  onPress={clearTeamChoice}
                  hitSlop={12}
                >
                  <Text style={styles.linkBtnText}>Use a Different Code</Text>
                </Pressable>
              </View>
            ) : fundraiser ? (
              <View style={styles.card}>
                <Text style={styles.foundLabel}>Fundraiser found</Text>
                <Text style={styles.school}>{fundraiser.school_name}</Text>
                <Text style={styles.team}>{fundraiser.team_name}</Text>
                {fundraiserLogoUris.length > 0 ? (
                  <View style={styles.logos}>
                    {fundraiserLogoUris.map((uri) => (
                      <Image
                        key={uri}
                        source={{ uri }}
                        style={
                          fundraiserLogoUris.length === 1
                            ? styles.logoLarge
                            : styles.logo
                        }
                        resizeMode="contain"
                      />
                    ))}
                  </View>
                ) : null}
                <Text style={styles.createHint}>
                  {signedIn
                    ? "Join this fundraiser with your current account."
                    : "Create your account to join this fundraiser."}
                </Text>
                <Pressable
                  style={styles.btnPrimary}
                  onPress={() =>
                    router.push({
                      pathname: "/setup",
                      params: {
                        fundraiserId: fundraiser.id,
                        schoolName: fundraiser.school_name,
                        teamName: fundraiser.team_name,
                      },
                    })
                  }
                >
                  <Text style={styles.btnText}>
                    {signedIn ? "Join fundraiser" : "Create Account"}
                  </Text>
                </Pressable>
                <Pressable
                  style={styles.linkBtn}
                  onPress={clearTeamChoice}
                  hitSlop={12}
                >
                  <Text style={styles.linkBtnText}>Use a Different Code</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.panel}>
            <Text style={styles.hint}>
              Welcome back. Sign in with a password, or get a code and magic
              link by email.
            </Text>
            <View style={styles.segment}>
              <Pressable
                style={[
                  styles.segBtn,
                  signInMode === "password" && styles.segBtnActive,
                ]}
                onPress={() => {
                  setSignInMode("password");
                  setSignError(null);
                }}
              >
                <Text
                  style={[
                    styles.segText,
                    signInMode === "password" && styles.segTextActive,
                  ]}
                >
                  Password
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.segBtn,
                  signInMode === "code" && styles.segBtnActive,
                ]}
                onPress={() => {
                  setSignInMode("code");
                  setSignError(null);
                }}
              >
                <Text
                  style={[
                    styles.segText,
                    signInMode === "code" && styles.segTextActive,
                  ]}
                >
                  Email code
                </Text>
              </Pressable>
            </View>
            <Text style={styles.label}>Email</Text>
            <TextInput
              ref={signInEmailRef}
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              textContentType="username"
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() =>
                signInMode === "password"
                  ? signInPasswordRef.current?.focus()
                  : void onSendEmailCode()
              }
            />
            {signInMode === "password" ? (
              <>
                <Text style={styles.label}>Password</Text>
                <TextInput
                  ref={signInPasswordRef}
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoComplete="password"
                  textContentType="password"
                  returnKeyType="go"
                  onSubmitEditing={() => void onSignIn()}
                  onFocus={() => {
                    requestAnimationFrame(() => {
                      setTimeout(() => {
                        scrollRef.current?.scrollToEnd({ animated: true });
                      }, 120);
                    });
                  }}
                />
                {signError ? <Text style={styles.err}>{signError}</Text> : null}
                <Pressable
                  onPress={openForgotPassword}
                  hitSlop={10}
                  style={styles.forgotWrap}
                >
                  <Text style={styles.forgotText}>Forgot Password?</Text>
                </Pressable>
                <Pressable
                  style={styles.btnDark}
                  onPress={() => void onSignIn()}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.btnText}>Sign In</Text>
                  )}
                </Pressable>
              </>
            ) : (
              <>
                {otpSent ? (
                  <>
                    <Text style={styles.label}>Email code</Text>
                    <TextInput
                      style={styles.input}
                      value={otpCode}
                      onChangeText={setOtpCode}
                      keyboardType="number-pad"
                      autoComplete="one-time-code"
                      textContentType="oneTimeCode"
                      placeholder="6-digit code"
                    />
                    <Text style={styles.hint}>
                      Check your email for the code or the magic link. The link
                      opens this app.
                    </Text>
                  </>
                ) : (
                  <Text style={styles.hint}>
                    We will email a 6-digit code and a magic link. No password
                    needed.
                  </Text>
                )}
                {signError ? <Text style={styles.err}>{signError}</Text> : null}
                <Pressable
                  style={styles.btnDark}
                  onPress={() =>
                    void (otpSent ? onVerifyEmailCode() : onSendEmailCode())
                  }
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.btnText}>
                      {otpSent ? "Verify code" : "Email me a code"}
                    </Text>
                  )}
                </Pressable>
                {otpSent ? (
                  <Pressable
                    style={styles.linkBtn}
                    onPress={() => void onSendEmailCode()}
                    disabled={loading}
                  >
                    <Text style={styles.linkBtnText}>Send a new code</Text>
                  </Pressable>
                ) : null}
              </>
            )}
          </View>
        )}
      </ScrollView>
      <JoinQrScanner
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={onScanned}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: "#f8fafc" },
  scroll: {
    padding: 24,
    paddingTop: 48,
    paddingBottom: 48,
    flexGrow: 1,
  },
  appLogo: {
    width: 56,
    height: 56,
    alignSelf: "center",
    marginBottom: 8,
  },
  title: {
    fontSize: 28,
    fontWeight: "800",
    color: "#1A1A2E",
    textAlign: "center",
  },
  sub: {
    marginTop: 6,
    fontSize: 15,
    color: "#64748b",
    textAlign: "center",
    marginBottom: 24,
  },
  segment: {
    flexDirection: "row",
    backgroundColor: "#e2e8f0",
    borderRadius: 12,
    padding: 4,
    marginBottom: 20,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  segBtnActive: { backgroundColor: "#fff", shadowOpacity: 0.06, shadowRadius: 4 },
  segText: { fontWeight: "600", color: "#64748b", fontSize: 15 },
  segTextActive: { color: "#1A1A2E" },
  panel: { marginTop: 4 },
  hint: { fontSize: 14, color: "#475569", lineHeight: 21, marginBottom: 10 },
  label: { fontSize: 14, fontWeight: "600", color: "#1A1A2E", marginBottom: 6 },
  codeInput: {
    borderWidth: 2,
    borderColor: "#C0392B",
    borderRadius: 12,
    padding: 14,
    fontSize: 22,
    fontWeight: "700",
    letterSpacing: 4,
    textAlign: "center",
    backgroundColor: "#fff",
    color: "#1A1A2E",
  },
  linkInput: {
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0,
  },
  input: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    padding: 14,
    fontSize: 16,
    backgroundColor: "#fff",
    marginBottom: 4,
  },
  btnDark: {
    marginTop: 16,
    backgroundColor: "#1A1A2E",
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  btnPrimary: {
    marginTop: 16,
    backgroundColor: "#C0392B",
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
  },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 16 },
  btnOutline: {
    marginTop: 10,
    borderWidth: 1.5,
    borderColor: "#1A1A2E",
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
    backgroundColor: "#fff",
  },
  btnOutlineText: { color: "#1A1A2E", fontWeight: "700", fontSize: 16 },
  err: { color: "#b91c1c", marginTop: 12, fontSize: 14 },
  forgotWrap: { marginTop: 10, alignSelf: "flex-end" },
  forgotText: {
    color: "#C0392B",
    fontSize: 13,
    fontWeight: "600",
    textDecorationLine: "underline",
  },
  card: {
    marginTop: 4,
    padding: 16,
    backgroundColor: "#fff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  foundLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  createHint: {
    fontSize: 14,
    color: "#475569",
    lineHeight: 20,
    marginTop: 4,
    marginBottom: 4,
  },
  linkBtn: {
    marginTop: 14,
    paddingVertical: 8,
    alignItems: "center",
  },
  linkBtnText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#64748b",
  },
  school: { fontSize: 17, fontWeight: "700", color: "#1A1A2E" },
  team: { fontSize: 15, color: "#C0392B", marginTop: 4, fontWeight: "600" },
  amountDue: {
    marginTop: 10,
    fontSize: 16,
    fontWeight: "700",
    color: "#1A1A2E",
  },
  logos: {
    flexDirection: "row",
    gap: 12,
    marginVertical: 12,
    justifyContent: "center",
    flexWrap: "wrap",
  },
  logo: { width: 56, height: 56, borderRadius: 8, backgroundColor: "#f1f5f9" },
  logoLarge: {
    width: 104,
    height: 104,
    borderRadius: 12,
    backgroundColor: "#f1f5f9",
  },
});
