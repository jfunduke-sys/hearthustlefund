import { useLocalSearchParams } from "expo-router";
import FundraisingContactsScreen from "../../components/fundraising-contacts";

/** Athlete tab: pick phone contacts, save for texting, send initial fundraising SMS. */
export default function SendMessagesScreen() {
  const params = useLocalSearchParams<{ athleteId?: string }>();
  const athleteId =
    typeof params.athleteId === "string" ? params.athleteId : undefined;
  return <FundraisingContactsScreen variant="athlete" athleteId={athleteId} />;
}
