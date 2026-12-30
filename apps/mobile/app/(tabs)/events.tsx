import { PendingEmailMatches } from "../../components/email-verification";
import { useCallback, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  AppState,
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
  MY_EVENTS_LEDE,
  groupMyEvents,
  inactiveTicketCopy,
  collapsedTicketLabels,
  myEventDateParts,
} from "@heart-and-hustle/shared";
import {
  fetchPaymentMemberships,
  isEventMembership,
  type PaymentMembership,
} from "../../lib/payment-campaign";
import { supabase } from "../../lib/supabase";
import EventPassCards from "../../components/event-pass-cards";

export default function EventsTab() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<PaymentMembership[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openIds, setOpenIds] = useState<string[]>([]);
  const loadGen = useRef(0);
  const fastPoll = useRef(false);
  fastPoll.current =
    openIds.length > 0 && events.some((m) => m.ticketStatus === "issued" && !m.eventEnded);

  const load = useCallback(
    async (opts?: { silent?: boolean }) => {
      const gen = ++loadGen.current;
      if (!opts?.silent) setError(null);
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token) {
          router.replace("/");
          return;
        }
        const rows = await fetchPaymentMemberships(session.access_token);
        if (gen !== loadGen.current) return;
        setEvents(rows.filter(isEventMembership));
        setError(null);
      } catch (e: unknown) {
        if (gen !== loadGen.current) return;
        setError(e instanceof Error ? e.message : "Could not load events.");
      } finally {
        if (gen === loadGen.current) setLoading(false);
      }
    },
    [router]
  );

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load();
      let last = Date.now();
      const poll = setInterval(() => {
        if (AppState.currentState !== "active") return;
        if (Date.now() - last < (fastPoll.current ? 4000 : 20000)) return;
        last = Date.now();
        void load({ silent: true });
      }, 4000);
      return () => {
        clearInterval(poll);
        setOpenIds([]);
      };
    }, [load])
  );

  async function onRefresh() {
    setRefreshing(true);
    await load({ silent: true });
    setRefreshing(false);
  }

  function toggleTicket(id: string) {
    setOpenIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  async function copyTicket(m: PaymentMembership) {
    const value = m.admitCode || m.admitUrl;
    if (!value) return;
    Clipboard.setString(value);
    setCopiedId(m.participantId);
    setTimeout(() => setCopiedId(null), 2000);
  }

  function ticketReady(m: PaymentMembership) {
    return m.paid || (m.amountDue === 0 && Boolean(m.admitCode || m.admitUrl));
  }

  async function shareTicket(m: PaymentMembership) {
    if (!m.admitUrl) return;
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
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#C0392B" />
      </View>
    );
  }

  if (!events.length) {
    return (
      <View style={styles.center}>
        <PendingEmailMatches onVerified={() => load()} />
        <Text style={styles.muted}>No event tickets yet.</Text>
        {error ? <Text style={styles.err}>{error}</Text> : null}
        <Pressable style={styles.btn} onPress={() => router.push("/(tabs)/scan")}>
          <Text style={styles.btnText}>Scan / Enter Code</Text>
        </Pressable>
      </View>
    );
  }

  const sections = groupMyEvents(events);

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
      <Text style={styles.heading}>My Events</Text>
      <Text style={styles.lede}>{MY_EVENTS_LEDE}</Text>
      {error ? <Text style={styles.err}>{error}</Text> : null}

      {sections[0]?.key !== "active" ? (
        <Text style={styles.noneActive}>No upcoming tickets.</Text>
      ) : null}

      {sections.map((section) => (
        <View key={section.key}>
          {section.title ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle} accessibilityRole="header">{section.title}</Text>
              <Text style={styles.sectionNote}>{section.note}</Text>
            </View>
          ) : null}
          {section.items.map((m) => {
            const past = section.key === "past";
            const open = openIds.includes(m.participantId);
            const date = myEventDateParts(m.eventDateLabel);
            // The open standard ticket already shows its own badge.
            const labels = open && !m.passes?.length ? [] : collapsedTicketLabels(m);
            const org = `${m.organizationName}${m.programName ? ` · ${m.programName}` : ""}`;
            const header = (
              <Pressable
                style={({ pressed }) => [styles.cardHeader, pressed && styles.cardHeaderDown]}
                onPress={() => toggleTicket(m.participantId)}
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                accessibilityLabel={[m.campaignTitle, ...labels.map((l) => l.text), m.eventDateLabel].filter(Boolean).join(", ")}
                accessibilityHint={open ? "Closes this ticket" : "Opens this ticket"}
              >
                <View style={{ flex: 1 }}>
                  <View style={styles.titleRow}>
                    <Text style={[styles.cardTitle, past && styles.pastText, styles.titleText]}>{m.campaignTitle}</Text>
                    {labels.map((label) => (
                      <View key={label.text} style={[styles.badge, BADGE_STYLES[label.tone].box]}>
                        <Text style={[styles.badgeText, BADGE_STYLES[label.tone].text]}>{label.text}</Text>
                      </View>
                    ))}
                  </View>
                  {date ? (
                    <>
                      <Text style={[styles.cardDate, past && styles.pastText]}>{date.day}</Text>
                      {date.hours ? (
                        <Text style={[styles.cardTime, past && styles.pastText]}>{date.hours}</Text>
                      ) : null}
                    </>
                  ) : null}
                </View>
                <View style={styles.chevronBox}>
                  <View style={[styles.chevron, open && styles.chevronOpen]} />
                </View>
              </Pressable>
            );
            if (!open) {
              return (
                <View key={m.participantId} style={[styles.card, past && styles.cardPast]}>
                  {header}
                </View>
              );
            }
            if (m.passes?.length) {
              return (
                <View key={m.participantId} style={[styles.card, past && styles.cardPast]}>
                  {header}
                  <View style={styles.cardBody}>
                    <Text style={styles.cardSub}>{org}</Text>
                    {m.amountDue > 0 ? (
                      <Text style={[styles.amount, past && styles.amountPast]}>
                        ${m.amountDue.toFixed(2)}
                        {m.passes.length > 1 ? " · Double ticket" : ""}
                      </Text>
                    ) : null}
                    <EventPassCards passes={m.passes} eventTitle={m.campaignTitle} ended={m.eventEnded === true} />
                  </View>
                </View>
              );
            }
            const inactive = inactiveTicketCopy(m.ticketStatus, m.eventEnded);
            const scannable = !inactive && ticketReady(m);
            return (
              <View key={m.participantId} style={[styles.card, past && styles.cardPast]}>
                {header}
                <View style={styles.cardBody}>
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardSub}>{org}</Text>
                      <Text style={styles.cardName}>{m.fullName}</Text>
                    </View>
                    <View
                      style={[
                        styles.badge,
                        inactive ? styles.badgeInactive : scannable ? styles.badgePaid : styles.badgeOpen,
                      ]}
                    >
                      <Text
                        style={[
                          styles.badgeText,
                          inactive ? styles.badgeTextInactive : scannable ? styles.badgeTextPaid : styles.badgeTextOpen,
                        ]}
                      >
                        {inactive
                          ? inactive.badge
                          : scannable
                            ? m.complimentary || m.amountDue === 0
                              ? "Ready"
                              : "Paid"
                            : "Unpaid"}
                      </Text>
                    </View>
                  </View>

                  <Text style={[styles.amount, past && styles.amountPast]}>
                    {m.complimentary
                      ? "Comp ticket"
                      : m.amountDue === 0
                        ? "Free"
                        : `$${m.amountDue.toFixed(2)}`}
                  </Text>

                  {inactive ? (
                    <Text style={styles.inactiveNote}>{inactive.note}</Text>
                  ) : scannable && m.admitQrUrl ? (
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
                      <Text style={styles.readyNote}>Ready to scan at the door.</Text>
                    </>
                  ) : (
                    <Text style={styles.unpaidNote}>
                      Pay for this ticket to receive the admit code.
                    </Text>
                  )}

                  {ticketReady(m) && !m.eventEnded && m.ticketStatus !== "void" && m.lightShowUrl ? (
                    <View style={styles.lightShowBox}>
                      <Text style={styles.lightShowCopy}>
                        {m.ticketStatus === "checked_in"
                          ? "Join the flashlight show now and keep that page open for every sequence."
                          : "You can join the flashlight show now, or after you are checked in. Keep that page open for every sequence."}
                      </Text>
                      <Pressable
                        style={styles.btnPrimary}
                        onPress={() => void Linking.openURL(m.lightShowUrl!)}
                      >
                        <Text style={styles.btnText}>Join the flashlight show</Text>
                      </Pressable>
                    </View>
                  ) : null}

                  {inactive ? null : scannable && m.admitUrl ? (
                    <>
                      <View style={styles.actions}>
                        <Pressable style={styles.btnDark} onPress={() => void copyTicket(m)}>
                          <Text style={styles.btnText}>
                            {copiedId === m.participantId ? "Copied" : "Copy Code"}
                          </Text>
                        </Pressable>
                        <Pressable style={styles.btnOutline} onPress={() => void shareTicket(m)}>
                          <Text style={styles.btnOutlineText}>Share</Text>
                        </Pressable>
                      </View>
                      <Pressable
                        style={styles.btnPrimary}
                        onPress={() => void Linking.openURL(m.admitUrl!)}
                      >
                        <Text style={styles.btnText}>Show Ticket</Text>
                      </Pressable>
                    </>
                  ) : m.payUrl ? (
                    <Pressable
                      style={styles.btnPrimary}
                      onPress={() => void Linking.openURL(m.payUrl!)}
                    >
                      <Text style={styles.btnText}>Open Pay Page</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      ))}

      <Pressable style={styles.linkBtn} onPress={() => router.push("/(tabs)/scan")}>
        <Text style={styles.linkBtnText}>Scan / Enter Code</Text>
      </Pressable>
    </ScrollView>
  );
}

const BADGE_STYLES = {
  good: { box: { backgroundColor: "#dcfce7" }, text: { color: "#166534" } },
  wait: { box: { backgroundColor: "#fef3c7" }, text: { color: "#78350f" } },
  bad: { box: { backgroundColor: "#fee2e2" }, text: { color: "#991b1b" } },
  neutral: { box: { backgroundColor: "#e2e8f0" }, text: { color: "#475569" } },
  info: { box: { backgroundColor: "#ede9fe" }, text: { color: "#5b21b6" } },
} as const;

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
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  cardHeaderDown: { opacity: 0.6 },
  cardBody: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
  },
  chevronBox: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  chevron: {
    width: 11,
    height: 11,
    marginTop: -5,
    borderRightWidth: 2.5,
    borderBottomWidth: 2.5,
    borderColor: "#C0392B",
    transform: [{ rotate: "45deg" }],
  },
  chevronOpen: { marginTop: 5, transform: [{ rotate: "225deg" }] },
  cardTop: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  cardTitle: { fontSize: 17, fontWeight: "700", color: "#1A1A2E" },
  titleRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  titleText: { flexShrink: 1 },
  cardSub: { fontSize: 13, color: "#64748b" },
  cardName: { marginTop: 6, fontSize: 14, fontWeight: "600", color: "#334155" },
  cardDate: { marginTop: 6, fontSize: 15, fontWeight: "600", color: "#334155" },
  cardTime: { marginTop: 2, fontSize: 14, fontWeight: "500", color: "#475569" },
  cardPast: { backgroundColor: "#f1f5f9" },
  pastText: { color: "#64748b" },
  amountPast: { marginTop: 8, fontSize: 15, color: "#64748b" },
  badgeInactive: { backgroundColor: "#e2e8f0" },
  badgeTextInactive: { color: "#475569" },
  inactiveNote: { marginTop: 10, fontSize: 14, color: "#475569", fontWeight: "600" },
  noneActive: { marginTop: 20, color: "#64748b", textAlign: "center" },
  section: { marginTop: 32 },
  sectionTitle: { fontSize: 19, fontWeight: "800", color: "#1A1A2E" },
  sectionNote: { marginTop: 4, fontSize: 13, color: "#64748b" },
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
  unpaidNote: {
    marginTop: 12,
    fontSize: 14,
    color: "#64748b",
  },
  lightShowBox: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    padding: 12,
    backgroundColor: "#f8fafc",
  },
  lightShowCopy: {
    fontSize: 13,
    color: "#475569",
    lineHeight: 18,
    textAlign: "center",
  },
  qr: {
    marginTop: 14,
    width: 180,
    height: 180,
    alignSelf: "center",
    backgroundColor: "#fff",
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
