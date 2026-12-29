import { useLocalSearchParams } from "expo-router";
import AthleteEntry from "../../components/athlete-entry";

export default function SignedInScanScreen() {
  const p = useLocalSearchParams<{ code?: string; preferPayment?: string }>();
  const prefilledCode = typeof p.code === "string" ? p.code : undefined;
  return (
    <AthleteEntry
      initialTab="join"
      prefilledCode={prefilledCode}
      preferPayment={p.preferPayment === "1"}
      signedInScan
    />
  );
}
