import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import AthleteEntry from "../components/athlete-entry";
import { getSessionUser } from "../lib/auth-user";

/**
 * Deep-link target: heartandhustle://pay-join?code=XXXXXXX
 * Prefers payment-campaign lookup over fundraising.
 */
export default function PayJoinDeepLinkScreen() {
  const p = useLocalSearchParams<{ code?: string }>();
  const prefilledCode = typeof p.code === "string" ? p.code : undefined;
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    void getSessionUser().then((user) => setSignedIn(Boolean(user)));
  }, []);

  if (signedIn === null) {
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator size="large" color="#C0392B" />
      </View>
    );
  }
  if (signedIn) {
    return (
      <Redirect
        href={{
          pathname: "/(tabs)/scan",
          params: {
            ...(prefilledCode ? { code: prefilledCode } : {}),
            preferPayment: "1",
          },
        }}
      />
    );
  }
  return (
    <AthleteEntry
      initialTab="join"
      prefilledCode={prefilledCode}
      preferPayment
    />
  );
}
