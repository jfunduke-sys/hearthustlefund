import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import * as Linking from "expo-linking";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";
import { assertPostSignInAccess } from "../lib/participant-campaign-access";
import { maybeOfferBiometricUnlock } from "../lib/biometric-unlock";

function tokensFromUrl(url: string | null): {
  accessToken: string | null;
  refreshToken: string | null;
} {
  if (!url) return { accessToken: null, refreshToken: null };
  const hash = url.includes("#") ? url.slice(url.indexOf("#") + 1) : "";
  const query = url.includes("?")
    ? url.slice(url.indexOf("?") + 1).split("#")[0]
    : "";
  const params = new URLSearchParams(hash || query);
  return {
    accessToken: params.get("access_token"),
    refreshToken: params.get("refresh_token"),
  };
}

export default function AuthCallbackScreen() {
  const router = useRouter();
  const [message, setMessage] = useState("Signing you in…");

  useEffect(() => {
    void (async () => {
      const url = await Linking.getInitialURL();
      const { accessToken, refreshToken } = tokensFromUrl(url);
      if (!accessToken || !refreshToken) {
        setMessage(
          "This sign-in link is missing. Open the app, tap Sign In, and use Email code."
        );
        return;
      }
      const { data, error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (error || !data.session) {
        setMessage(error?.message || "Could not finish sign-in.");
        return;
      }
      const access = await assertPostSignInAccess(data.session.user.id);
      if (!access.ok) {
        setMessage(access.error || "Sign in not allowed.");
        return;
      }
      await maybeOfferBiometricUnlock();
      router.replace(access.href);
    })();
  }, [router]);

  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color="#C0392B" />
      <Text style={styles.copy}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    backgroundColor: "#f8fafc",
  },
  copy: { marginTop: 16, color: "#64748b", textAlign: "center" },
});
