import { StyleSheet, Text, View } from "react-native";
import { TICKET_CHOICE_AT_CHECKOUT } from "@heart-and-hustle/shared";

/** Equal-weight preview of both ticket prices before checkout. */
export default function TicketPriceOptions({ single, double }: { single: number; double: number }) {
  const options = [
    { label: "Single", people: "1 person", price: single },
    { label: "Double", people: "2 people", price: double },
  ];
  return (
    <View style={styles.wrap}>
      <Text style={styles.heading}>Ticket prices</Text>
      <View style={styles.row}>
        {options.map((o) => (
          <View key={o.label} style={styles.option} accessible accessibilityLabel={`${o.label}, ${o.people}, $${o.price.toFixed(2)}`}>
            <Text style={styles.label}>{o.label}</Text>
            <Text style={styles.price}>${o.price.toFixed(2)}</Text>
            <Text style={styles.people}>{o.people}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.note}>{TICKET_CHOICE_AT_CHECKOUT}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 12, marginBottom: 8, gap: 8 },
  heading: { fontSize: 14, fontWeight: "700", color: "#1A1A2E" },
  row: { flexDirection: "row", gap: 10 },
  option: { flex: 1, borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 12, backgroundColor: "#f8fafc", padding: 12 },
  label: { fontSize: 14, fontWeight: "600", color: "#334155" },
  price: { marginTop: 2, fontSize: 20, fontWeight: "800", color: "#1A1A2E" },
  people: { marginTop: 2, fontSize: 12, color: "#64748b" },
  note: { fontSize: 14, color: "#475569", lineHeight: 20 },
});
