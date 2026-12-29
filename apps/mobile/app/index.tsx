import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Redirect, useLocalSearchParams } from "expo-router";
import AthleteEntry from "../components/athlete-entry";
import { getSessionUser } from "../lib/auth-user";
import { getPostAuthHrefForCurrentUser } from "../lib/post-auth-route";

export default function HomeScreen() {
  const p = useLocalSearchParams<{
    signIn?: string;
    code?: string;
  }>();
  const initialTab =
    p.signIn === "1" || p.signIn === "true" ? "signin" : "join";
  const prefilledCode = typeof p.code === "string" ? p.code : undefined;
  const [href, setHref] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void (async () => {
      const user = await getSessionUser();
      if (user && !prefilledCode && initialTab !== "signin") {
        setHref(await getPostAuthHrefForCurrentUser());
      }
      setReady(true);
    })();
  }, [initialTab, prefilledCode]);

  if (!ready) {
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator size="large" color="#C0392B" />
      </View>
    );
  }
  if (href) return <Redirect href={href} />;

  return (
    <AthleteEntry initialTab={initialTab} prefilledCode={prefilledCode} />
  );
}
