import { useState } from "react";
import { Clipboard, Image, Linking, Platform, Pressable, Share, StyleSheet, Text, View } from "react-native";
import {
  DOUBLE_MEMO_HEADING,
  EVENT_EXPIRED_NOTE,
  FREE_STUDENT_PASS_LABEL,
  GUEST_APPROVAL_LABEL,
  OUTSIDE_GUEST_BADGE,
  STUDENT_ID_NOTE,
  formatAdmitCodeDisplay,
  groupApprovalMemo,
  memoParts,
  linkedPersonLabel,
  type PublicEventPass,
} from "@heart-and-hustle/shared";

const APPROVAL_BG = { pending: "#fef3c7", approved: "#dcfce7", declined: "#fee2e2" } as const;

/** Double ticket and Free Student passes inside My Events. */
export default function EventPassCards({ passes, eventTitle, ended = false }: { passes: PublicEventPass[]; eventTitle: string; ended?: boolean }) {
  const [copied, setCopied] = useState<string | null>(null);

  function copy(pass: PublicEventPass) {
    Clipboard.setString(pass.passPath);
    setCopied(pass.token);
    setTimeout(() => setCopied(null), 2000);
  }

  async function share(pass: PublicEventPass) {
    try {
      await Share.share({
        title: eventTitle,
        message: Platform.OS === "ios" ? `Your pass for ${eventTitle}` : `Your pass for ${eventTitle}: ${pass.passPath}`,
        url: Platform.OS === "ios" ? pass.passPath : undefined,
      });
    } catch {
      /* dismissed */
    }
  }

  const memo = groupApprovalMemo(passes, ended);

  return (
    <>
      {memo ? (
        <View style={styles.memo}>
          <View style={styles.memoIcon}>
            <View style={styles.memoLine} />
            <View style={styles.memoLine} />
            <View style={[styles.memoLine, { width: 5 }]} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.memoHeading}>{DOUBLE_MEMO_HEADING} · From the organizer</Text>
            <Text style={styles.memoText}>
              {memoParts(memo).map((part, i) =>
                part.href ? (
                  <Text key={i} style={styles.memoLink} accessibilityRole="link" onPress={() => void Linking.openURL(part.href!).catch(() => {})}>
                    {part.text}
                  </Text>
                ) : (
                  part.text
                )
              )}
            </Text>
          </View>
        </View>
      ) : null}
      {passes.map((pass) => {
        const student = pass.kind === "student";
        const voided = pass.status === "void";
        const used = pass.status === "checked_in";
        const linked = linkedPersonLabel(pass.kind, pass.linkedName);
        return (
          <View key={pass.token} style={[styles.card, student && !ended && styles.studentCard, ended && styles.endedCard]}>
            <Text style={[styles.header, student && !ended && styles.studentHeader]}>
              {student ? FREE_STUDENT_PASS_LABEL : `DOUBLE TICKET · ${pass.kind === "double_guest" ? "GUEST" : "TICKET HOLDER"}`}
            </Text>
            <View style={styles.body}>
              <Text style={[styles.name, student && styles.studentName]}>{pass.holderName}</Text>
              {linked ? <Text style={styles.linked}>{linked}</Text> : null}
              {pass.outsideGuest && !ended ? (
                <>
                  <View style={styles.badges}>
                    <Text style={[styles.badge, { backgroundColor: "#e0e7ff" }]}>{OUTSIDE_GUEST_BADGE}</Text>
                    {pass.approvalStatus ? (
                      <Text style={[styles.badge, { backgroundColor: APPROVAL_BG[pass.approvalStatus] }]}>
                        {GUEST_APPROVAL_LABEL[pass.approvalStatus]}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={styles.muted}>School: {pass.school}</Text>
                </>
              ) : null}

              {voided ? (
                <Text style={[styles.status, styles.bad]}>{student ? "This pass was revoked." : "This pass is no longer valid."}</Text>
              ) : ended ? (
                <Text style={[styles.status, styles.ended]}>{used ? "This ticket has already been scanned." : EVENT_EXPIRED_NOTE}</Text>
              ) : pass.approvalStatus === "pending" ? (
                <Text style={[styles.status, styles.wait]}>
                  Pass locked: Pending Approval. The QR code appears here after the organizer approves this guest.
                </Text>
              ) : pass.approvalStatus === "declined" ? (
                <Text style={[styles.status, styles.bad]}>
                  Pass locked: Declined. Contact the organizer to replace the guest or ask about a refund.
                </Text>
              ) : used ? (
                <Text style={[styles.status, styles.good]}>Checked in.</Text>
              ) : pass.qrSrc && pass.admitCode ? (
                <>
                  <Image source={{ uri: pass.qrSrc }} style={styles.qr} accessibilityLabel={`Admit QR code for ${pass.holderName}`} />
                  <Text style={styles.code}>{formatAdmitCodeDisplay(pass.admitCode)}</Text>
                  <Text style={[styles.status, styles.good]}>Ready to scan at the door.</Text>
                </>
              ) : null}

              {student && !voided && !used && !ended ? <Text style={[styles.status, styles.studentNote]}>{STUDENT_ID_NOTE}</Text> : null}

              {pass.lightShowPath ? (
                <Pressable style={styles.primary} onPress={() => void Linking.openURL(pass.lightShowPath!)}>
                  <Text style={styles.primaryText}>Join the flashlight show</Text>
                </Pressable>
              ) : null}

              {pass.kind === "double_guest" && !voided && !used && !ended ? (
                <View style={styles.row}>
                  <Pressable style={styles.outline} onPress={() => copy(pass)}>
                    <Text style={styles.outlineText}>{copied === pass.token ? "Copied" : "Copy guest link"}</Text>
                  </Pressable>
                  <Pressable style={styles.outline} onPress={() => void share(pass)}>
                    <Text style={styles.outlineText}>Share guest pass</Text>
                  </Pressable>
                </View>
              ) : null}

              {!ended && !used && !voided ? (
                <Pressable style={styles.link} onPress={() => void Linking.openURL(pass.passPath)}>
                  <Text style={styles.linkText}>Show Ticket</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  memo: {
    marginTop: 14,
    flexDirection: "row",
    gap: 10,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderLeftWidth: 4,
    borderLeftColor: "#C0392B",
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  memoIcon: { marginTop: 2, width: 16, height: 19, borderWidth: 1.5, borderColor: "#C0392B", borderRadius: 3, padding: 2.5, justifyContent: "space-between" },
  memoLine: { height: 1.5, width: 8, backgroundColor: "#C0392B" },
  memoHeading: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", color: "#64748b" },
  memoText: { marginTop: 4, fontSize: 14, lineHeight: 20, color: "#1e293b" },
  memoLink: { color: "#C0392B", fontWeight: "600", textDecorationLine: "underline" },
  card: { marginTop: 14, borderWidth: 2, borderColor: "#e2e8f0", borderRadius: 12, overflow: "hidden", backgroundColor: "#fff" },
  studentCard: { borderColor: "#7c3aed" },
  endedCard: { backgroundColor: "#f1f5f9", borderColor: "#e2e8f0" },
  ended: { backgroundColor: "#e2e8f0", color: "#475569" },
  header: { backgroundColor: "#f1f5f9", color: "#475569", textAlign: "center", paddingVertical: 8, fontSize: 12, fontWeight: "700", letterSpacing: 1 },
  studentHeader: { backgroundColor: "#6d28d9", color: "#fff", fontSize: 18, fontWeight: "900", letterSpacing: 2, paddingVertical: 12 },
  body: { padding: 14, alignItems: "center", gap: 8 },
  name: { fontSize: 18, fontWeight: "800", color: "#1A1A2E", textAlign: "center" },
  studentName: { fontSize: 24 },
  linked: { fontSize: 14, fontWeight: "600", color: "#334155", textAlign: "center" },
  muted: { fontSize: 13, color: "#64748b", textAlign: "center" },
  badges: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6 },
  badge: { fontSize: 12, fontWeight: "700", color: "#1e1b4b", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, overflow: "hidden" },
  qr: { width: 180, height: 180, backgroundColor: "#fff" },
  code: { fontSize: 22, fontWeight: "800", letterSpacing: 1.5, color: "#1A1A2E", fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace" },
  status: { alignSelf: "stretch", textAlign: "center", padding: 10, borderRadius: 8, overflow: "hidden", fontSize: 13, fontWeight: "600", lineHeight: 18 },
  good: { backgroundColor: "#ecfdf5", color: "#166534" },
  wait: { backgroundColor: "#fffbeb", color: "#78350f" },
  bad: { backgroundColor: "#fef2f2", color: "#991b1b" },
  studentNote: { backgroundColor: "#f5f3ff", color: "#4c1d95" },
  primary: { alignSelf: "stretch", backgroundColor: "#C0392B", borderRadius: 10, paddingVertical: 12, alignItems: "center" },
  primaryText: { color: "#fff", fontWeight: "700" },
  row: { flexDirection: "row", gap: 8, alignSelf: "stretch" },
  outline: { flex: 1, borderWidth: 1, borderColor: "#1A1A2E", borderRadius: 10, paddingVertical: 10, alignItems: "center" },
  outlineText: { color: "#1A1A2E", fontWeight: "700", fontSize: 13 },
  link: { paddingVertical: 6 },
  linkText: { color: "#C0392B", fontWeight: "600" },
});
