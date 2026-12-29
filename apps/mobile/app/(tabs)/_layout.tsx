import { useEffect, useState } from "react";
import { Redirect, Tabs } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { HeaderAccountMenu } from "../../components/header-account-menu";
import { subscribeSessionPresence } from "../../lib/auth-session-listener";
import { supabase } from "../../lib/supabase";
import { isCoachAccount } from "../../lib/coach-account";
import { getSessionUser } from "../../lib/auth-user";

export default function TabsLayout() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState(false);
  const [coach, setCoach] = useState<boolean | null>(null);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setSession(!!data.session);
      setReady(true);
    });
    const { data: sub } = subscribeSessionPresence(setSession);
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!ready || !session) {
      setCoach(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const user = await getSessionUser();
      if (!user) {
        if (!cancelled) setCoach(false);
        return;
      }
      const isCoach = await isCoachAccount(user.id);
      if (!cancelled) setCoach(isCoach);
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, session]);

  if (!ready) {
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator size="large" color="#C0392B" />
      </View>
    );
  }

  if (!session) {
    return <Redirect href="/" />;
  }

  if (coach === null) {
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator size="large" color="#C0392B" />
      </View>
    );
  }

  if (coach) {
    return <Redirect href="/(coach)/dashboard" />;
  }

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: "#C0392B",
        tabBarInactiveTintColor: "#64748b",
        headerStyle: { backgroundColor: "#1A1A2E" },
        headerTintColor: "#fff",
        headerTitleStyle: { fontWeight: "600" },
        headerRight: () => <HeaderAccountMenu />,
        tabBarStyle: { borderTopColor: "#e2e8f0" },
      }}
    >
      <Tabs.Screen name="home" options={{ title: "Home" }} />
      <Tabs.Screen name="events" options={{ title: "My Events" }} />
      <Tabs.Screen name="payments" options={{ title: "My Payments" }} />
      <Tabs.Screen name="fundraisers" options={{ title: "My Fundraisers" }} />
      <Tabs.Screen
        name="scan"
        options={{ title: "Scan / Enter Code", href: null }}
      />
      <Tabs.Screen
        name="dashboard"
        options={{ title: "Fundraiser", href: null }}
      />
      <Tabs.Screen
        name="messages"
        options={{ title: "Send Messages", href: null }}
      />
      <Tabs.Screen name="teams" options={{ title: "Teams", href: null }} />
    </Tabs>
  );
}
