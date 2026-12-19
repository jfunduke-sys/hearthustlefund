import { useEffect, useState } from "react";
import { Redirect, Tabs } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { HeaderLogOut } from "../../components/header-log-out";
import { getSessionUser } from "../../lib/auth-user";
import { subscribeSessionPresence } from "../../lib/auth-session-listener";
import { supabase } from "../../lib/supabase";
import { isCoachAccount } from "../../lib/coach-account";
import { getParticipantCampaignAccess } from "../../lib/participant-campaign-access";

type Branch =
  | "pending"
  | "coach"
  | "fundraising"
  | "payments"
  | "both"
  | "blocked";

export default function TabsLayout() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState(false);
  const [branch, setBranch] = useState<Branch>("pending");
  const [hasPayments, setHasPayments] = useState(false);
  const [hasEvents, setHasEvents] = useState(false);
  const [hasFundraising, setHasFundraising] = useState(false);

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
      setBranch("pending");
      return;
    }
    let cancelled = false;
    void (async () => {
      const user = await getSessionUser();
      if (!user) {
        if (!cancelled) setBranch("fundraising");
        return;
      }
      const coach = await isCoachAccount(user.id);
      if (coach) {
        if (!cancelled) setBranch("coach");
        return;
      }
      const access = await getParticipantCampaignAccess(user.id);
      if (!access.allowed) {
        await supabase.auth.signOut({ scope: "local" });
        if (!cancelled) setBranch("blocked");
        return;
      }
      if (!cancelled) {
        setHasFundraising(access.hasFundraising);
        setHasPayments(access.hasPayments);
        setHasEvents(access.hasEvents);
        if (access.mode === "payments") setBranch("payments");
        else if (access.mode === "both") setBranch("both");
        else setBranch("fundraising");
      }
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

  if (!session || branch === "blocked") {
    return <Redirect href="/" />;
  }

  if (branch === "pending") {
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator size="large" color="#C0392B" />
      </View>
    );
  }

  if (branch === "coach") {
    return <Redirect href="/(coach)/dashboard" />;
  }

  const showFundraising = hasFundraising;
  const showPayments = hasPayments;
  const showEvents = hasEvents;

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: "#C0392B",
        tabBarInactiveTintColor: "#64748b",
        headerStyle: { backgroundColor: "#1A1A2E" },
        headerTintColor: "#fff",
        headerTitleStyle: { fontWeight: "600" },
        headerRight: () => <HeaderLogOut />,
        tabBarStyle: { borderTopColor: "#e2e8f0" },
      }}
    >
      <Tabs.Screen
        name="dashboard"
        options={{
          title: "Fundraising",
          href: showFundraising ? undefined : null,
        }}
      />
      <Tabs.Screen
        name="events"
        options={{
          title: "My Events",
          href: showEvents ? undefined : null,
        }}
      />
      <Tabs.Screen
        name="payments"
        options={{
          title: "Payments",
          href: showPayments ? undefined : null,
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: "Send Messages",
          href: showFundraising ? undefined : null,
        }}
      />
      <Tabs.Screen
        name="teams"
        options={{
          title: "Teams",
          href: showFundraising ? undefined : null,
        }}
      />
    </Tabs>
  );
}
