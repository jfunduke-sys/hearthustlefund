import { useLocalSearchParams } from "expo-router";
import AthleteEntry from "../components/athlete-entry";

/**
 * Deep-link target: heartandhustle://pay-join?code=XXXXXXX
 * Prefers payment-campaign lookup over fundraising.
 */
export default function PayJoinDeepLinkScreen() {
  const p = useLocalSearchParams<{ code?: string }>();
  const prefilledCode = typeof p.code === "string" ? p.code : undefined;
  return (
    <AthleteEntry
      initialTab="join"
      prefilledCode={prefilledCode}
      preferPayment
    />
  );
}
