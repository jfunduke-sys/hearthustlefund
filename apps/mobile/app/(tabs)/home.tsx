import { PendingEmailMatches } from "../../components/email-verification";
import { useCallback, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { myEventsSummary } from "@heart-and-hustle/shared";
import { fetchParticipantFundraisers } from "../../lib/participant-account";
import {
  fetchPaymentMemberships,
  isEventMembership,
} from "../../lib/payment-campaign";
import { loadSignedInParticipantName } from "../../lib/participant-name";
import { supabase } from "../../lib/supabase";

export default function ParticipantHomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState<string | null>(null);
  const [eventSummary, setEventSummary] = useState<string | null>(null);
  const [paymentCount, setPaymentCount] = useState(0);
  const [fundraiserCount, setFundraiserCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const signedInName = await loadSignedInParticipantName();
    setName(signedInName);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) return;
    try {
      const [memberships, fundraisers] = await Promise.all([
        fetchPaymentMemberships(session.access_token),
        fetchParticipantFundraisers(session.access_token),
      ]);
      setEventSummary(myEventsSummary(memberships.filter(isEventMembership)));
      setPaymentCount(memberships.filter((m) => !isEventMembership(m)).length);
      setFundraiserCount(fundraisers.length);
    } catch {
      /* Home still opens if counts cannot load. */
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const first = name?.split(/\s+/)[0] || "there";

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.container,
        { paddingBottom: 32 + insets.bottom },
      ]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
      }
    >
      <Text style={styles.hello}>Hi {first}</Text>
      <Text style={styles.lede}>
        Scan a new code, or open your events, payments, and fundraisers.
      </Text>

      <PendingEmailMatches onVerified={load} />

      <Pressable
        style={styles.primaryCard}
        onPress={() => router.push("/(tabs)/scan")}
      >
        <Text style={styles.primaryTitle}>Scan / Enter Code</Text>
        <Text style={styles.primaryCopy}>
          Join a new event, payment campaign, or fundraiser.
        </Text>
      </Pressable>

      <Pressable
        style={styles.card}
        onPress={() => router.push("/(tabs)/events")}
      >
        <Text style={styles.cardTitle}>My Events</Text>
        <Text style={styles.cardCopy}>
          {eventSummary ?? "No tickets yet. Scan or enter a code to join."}
        </Text>
      </Pressable>

      <Pressable
        style={styles.card}
        onPress={() => router.push("/(tabs)/payments")}
      >
        <Text style={styles.cardTitle}>My Payments</Text>
        <Text style={styles.cardCopy}>
          {paymentCount === 0
            ? "No payment campaigns yet. Scan or enter a code to join."
            : `${paymentCount} campaign${paymentCount === 1 ? "" : "s"}`}
        </Text>
      </Pressable>

      <Pressable
        style={styles.card}
        onPress={() => router.push("/(tabs)/fundraisers")}
      >
        <Text style={styles.cardTitle}>My Fundraisers</Text>
        <Text style={styles.cardCopy}>
          {fundraiserCount === 0
            ? "No fundraisers yet. Scan or enter a code to join."
            : `${fundraiserCount} fundraiser${fundraiserCount === 1 ? "" : "s"}`}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, backgroundColor: "#f8fafc" },
  hello: { fontSize: 28, fontWeight: "800", color: "#1A1A2E" },
  lede: {
    marginTop: 8,
    marginBottom: 20,
    fontSize: 15,
    color: "#64748b",
    lineHeight: 22,
  },
  primaryCard: {
    backgroundColor: "#1A1A2E",
    borderRadius: 16,
    padding: 18,
    marginBottom: 12,
  },
  primaryTitle: { color: "#fff", fontSize: 18, fontWeight: "800" },
  primaryCopy: { color: "#cbd5e1", marginTop: 6, fontSize: 14, lineHeight: 20 },
  card: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 18,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  cardTitle: { fontSize: 18, fontWeight: "800", color: "#1A1A2E" },
  cardCopy: { marginTop: 6, fontSize: 14, color: "#64748b", lineHeight: 20 },
});
