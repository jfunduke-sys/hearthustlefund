import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  fetchParticipantFundraisers,
  type ParticipantFundraiser,
} from "../../lib/participant-account";
import { supabase } from "../../lib/supabase";

export default function FundraisersTab() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<ParticipantFundraiser[]>([]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        router.replace("/");
        return;
      }
      setRows(await fetchParticipantFundraisers(session.access_token));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load fundraisers.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load();
    }, [load])
  );

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#C0392B" />
      </View>
    );
  }

  if (!rows.length) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>No fundraisers yet.</Text>
        {error ? <Text style={styles.err}>{error}</Text> : null}
        <Pressable
          style={styles.btn}
          onPress={() => router.push("/(tabs)/scan")}
        >
          <Text style={styles.btnText}>Scan / Enter Code</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        { paddingBottom: 56 + insets.bottom },
      ]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
      }
    >
      <Text style={styles.heading}>My Fundraisers</Text>
      <Text style={styles.lede}>
        Open a fundraiser to see progress, send messages, and manage teams.
      </Text>
      {error ? <Text style={styles.err}>{error}</Text> : null}
      {rows.map((row) => {
        const logo = row.teamLogoUrl || row.schoolLogoUrl;
        return (
          <Pressable
            key={row.athleteId}
            style={styles.card}
            onPress={() =>
              router.push({
                pathname: "/(tabs)/dashboard",
                params: { athleteId: row.athleteId },
              })
            }
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{row.teamName}</Text>
              <Text style={styles.cardSub}>{row.schoolName}</Text>
              <Text style={styles.cardName}>{row.fullName}</Text>
            </View>
            {logo ? (
              <Image source={{ uri: logo }} style={styles.logo} />
            ) : null}
          </Pressable>
        );
      })}
      <Pressable
        style={styles.linkBtn}
        onPress={() => router.push("/(tabs)/scan")}
      >
        <Text style={styles.linkBtnText}>Scan / Enter Code</Text>
      </Pressable>
    </ScrollView>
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
  container: { padding: 20, backgroundColor: "#f8fafc" },
  heading: { fontSize: 24, fontWeight: "800", color: "#1A1A2E" },
  lede: { marginTop: 8, fontSize: 14, color: "#64748b", lineHeight: 20 },
  muted: { color: "#64748b", marginBottom: 12, textAlign: "center" },
  err: { color: "#b91c1c", marginTop: 8, marginBottom: 8 },
  card: {
    marginTop: 16,
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
  },
  cardTitle: { fontSize: 17, fontWeight: "700", color: "#1A1A2E" },
  cardSub: { marginTop: 4, fontSize: 13, color: "#64748b" },
  cardName: { marginTop: 6, fontSize: 14, fontWeight: "600", color: "#C0392B" },
  logo: { width: 48, height: 48, borderRadius: 10, backgroundColor: "#f1f5f9" },
  btn: {
    marginTop: 16,
    backgroundColor: "#C0392B",
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 10,
  },
  btnText: { color: "#fff", fontWeight: "700" },
  linkBtn: { marginTop: 18, alignItems: "center", paddingVertical: 8 },
  linkBtnText: { color: "#C0392B", fontWeight: "700" },
});
