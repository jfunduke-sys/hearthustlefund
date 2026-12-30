import { PendingEmailMatches } from "../../components/email-verification";
import { useCallback, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  RefreshControl,
  ScrollView,
  ActivityIndicator,
  Clipboard,
  Share,
  Platform,
  Image,
  Linking,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  fetchPaymentMemberships,
  isEventMembership,
  type PaymentMembership,
} from "../../lib/payment-campaign";
import { supabase } from "../../lib/supabase";

export default function PaymentsTab() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [memberships, setMemberships] = useState<PaymentMembership[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
      const rows = await fetchPaymentMemberships(session.access_token);
      setMemberships(rows.filter((row) => !isEventMembership(row)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load payments.");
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

  async function copyLink(m: PaymentMembership) {
    const value = m.paid && m.admitUrl ? m.admitUrl : m.payUrl;
    if (!value) return;
    Clipboard.setString(value);
    setCopiedId(m.participantId);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function shareLink(m: PaymentMembership) {
    if (m.paid && m.admitUrl) {
      const message = `Admit code for ${m.fullName} — ${m.campaignTitle}: ${m.admitCode ?? ""} ${m.admitUrl}`;
      try {
        await Share.share({
          title: m.campaignTitle,
          message,
          url: Platform.OS === "ios" ? m.admitUrl : undefined,
        });
      } catch {
        /* dismissed */
      }
      return;
    }
    if (!m.payUrl) return;
    const message = `Pay $${m.amountDue.toFixed(2)} for ${m.fullName} — ${m.campaignTitle} (${m.organizationName}): ${m.payUrl}`;
    try {
      await Share.share({
        title: m.campaignTitle,
        message,
        url: Platform.OS === "ios" ? m.payUrl : undefined,
      });
    } catch {
      /* dismissed */
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#C0392B" />
      </View>
    );
  }

  if (!memberships.length) {
    return (
      <View style={styles.center}>
        <PendingEmailMatches onVerified={() => load()} />
        <Text style={styles.muted}>No payment campaigns yet.</Text>
        {error ? <Text style={styles.err}>{error}</Text> : null}
        <Pressable style={styles.btn} onPress={() => router.push("/(tabs)/scan")}>
          <Text style={styles.btnText}>Scan / Enter Code</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.container,
        { paddingBottom: 56 + insets.bottom },
      ]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
      }
    >
      <PendingEmailMatches onVerified={() => load()} />
      <Text style={styles.heading}>My Payments</Text>
      <Text style={styles.lede}>
        Share your personal pay link or QR. Event tickets are in My Events.
      </Text>
      {error ? <Text style={styles.err}>{error}</Text> : null}

      {memberships.map((m) => (
        <View key={m.participantId} style={styles.card}>
          <View style={styles.cardTop}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{m.campaignTitle}</Text>
              <Text style={styles.cardSub}>
                {m.organizationName}
                {m.programName ? ` · ${m.programName}` : ""}
              </Text>
              <Text style={styles.cardName}>{m.fullName}</Text>
            </View>
            <View
              style={[
                styles.badge,
                m.paid ? styles.badgePaid : styles.badgeOpen,
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  m.paid ? styles.badgeTextPaid : styles.badgeTextOpen,
                ]}
              >
                {m.paid
                  ? m.amountDue === 0
                    ? "Claimed"
                    : "Paid"
                  : "Unpaid"}
              </Text>
            </View>
          </View>

          <Text style={styles.amount}>
            {m.amountDue === 0 ? "Free" : `$${m.amountDue.toFixed(2)}`}
            {m.amountPaid > 0 && !m.paid
              ? ` · $${m.amountPaid.toFixed(2)} received`
              : null}
          </Text>

          {m.paid && m.admitQrUrl ? (
            <>
              <Text style={styles.admitLabel}>Admit code · scan once</Text>
              <Image
                source={{ uri: m.admitQrUrl }}
                style={styles.qr}
                accessibilityLabel="Event admit QR code"
              />
              {m.admitCode ? (
                <Text style={styles.admitCode}>{m.admitCode}</Text>
              ) : null}
              {m.ticketStatus === "checked_in" ? (
                <Text style={styles.usedNote}>This ticket has already been used.</Text>
              ) : m.ticketStatus === "void" ? (
                <Text style={styles.usedNote}>This ticket is no longer valid.</Text>
              ) : (
                <Text style={styles.readyNote}>Ready to scan at the door.</Text>
              )}
            </>
          ) : m.qrUrl ? (
            <Image
              source={{ uri: m.qrUrl }}
              style={styles.qr}
              accessibilityLabel="Payment QR code"
            />
          ) : null}

          {m.paid && m.admitUrl ? (
            <Text style={styles.link} numberOfLines={2}>
              {m.admitUrl}
            </Text>
          ) : m.payUrl ? (
            <Text style={styles.link} numberOfLines={2}>
              {m.payUrl}
            </Text>
          ) : null}

          <View style={styles.actions}>
            <Pressable style={styles.btnDark} onPress={() => void copyLink(m)}>
              <Text style={styles.btnText}>
                {copiedId === m.participantId
                  ? "Copied"
                  : m.paid && m.admitUrl
                    ? "Copy Ticket"
                    : "Copy Link"}
              </Text>
            </Pressable>
            <Pressable style={styles.btnOutline} onPress={() => void shareLink(m)}>
              <Text style={styles.btnOutlineText}>Share</Text>
            </Pressable>
          </View>

          {m.paid && m.admitUrl ? (
            <Pressable
              style={styles.btnPrimary}
              onPress={() => void Linking.openURL(m.admitUrl!)}
            >
              <Text style={styles.btnText}>Show Ticket</Text>
            </Pressable>
          ) : m.payUrl ? (
            <Pressable
              style={styles.btnPrimary}
              onPress={() => void Linking.openURL(m.payUrl!)}
            >
              <Text style={styles.btnText}>
                {m.paid ? "View Receipt / Pay Page" : "Open Pay Page"}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ))}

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
  },
  cardTop: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  cardTitle: { fontSize: 17, fontWeight: "700", color: "#1A1A2E" },
  cardSub: { marginTop: 4, fontSize: 13, color: "#64748b" },
  cardName: { marginTop: 6, fontSize: 14, fontWeight: "600", color: "#334155" },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgePaid: { backgroundColor: "#dcfce7" },
  badgeOpen: { backgroundColor: "#fee2e2" },
  badgeText: { fontSize: 12, fontWeight: "700" },
  badgeTextPaid: { color: "#166534" },
  badgeTextOpen: { color: "#991b1b" },
  amount: {
    marginTop: 12,
    fontSize: 20,
    fontWeight: "800",
    color: "#1A1A2E",
  },
  admitLabel: {
    marginTop: 14,
    textAlign: "center",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: "#166534",
  },
  admitCode: {
    marginTop: 8,
    textAlign: "center",
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: 1.5,
    color: "#1A1A2E",
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
  },
  readyNote: {
    marginTop: 6,
    textAlign: "center",
    fontSize: 13,
    color: "#166534",
    fontWeight: "600",
  },
  usedNote: {
    marginTop: 6,
    textAlign: "center",
    fontSize: 13,
    color: "#92400e",
    fontWeight: "600",
  },
  qr: {
    marginTop: 14,
    width: 160,
    height: 160,
    alignSelf: "center",
    backgroundColor: "#fff",
  },
  link: {
    marginTop: 12,
    fontSize: 12,
    color: "#64748b",
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
  },
  actions: { marginTop: 14, flexDirection: "row", gap: 10 },
  btn: {
    marginTop: 12,
    backgroundColor: "#1A1A2E",
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 18,
  },
  btnDark: {
    flex: 1,
    backgroundColor: "#1A1A2E",
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: "center",
  },
  btnOutline: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#1A1A2E",
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: "center",
  },
  btnPrimary: {
    marginTop: 10,
    backgroundColor: "#C0392B",
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: "center",
  },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 14 },
  btnOutlineText: { color: "#1A1A2E", fontWeight: "700", fontSize: 14 },
  linkBtn: { marginTop: 20, alignItems: "center", padding: 12 },
  linkBtnText: { color: "#C0392B", fontWeight: "600", fontSize: 14 },
});
