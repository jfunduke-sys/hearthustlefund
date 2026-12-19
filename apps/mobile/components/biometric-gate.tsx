import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { supabase } from "../lib/supabase";
import {
  biometricLabel,
  isBiometricUnlockEnabled,
  promptBiometricUnlock,
} from "../lib/biometric-unlock";

export function BiometricGate({ children }: { children: ReactNode }) {
  const [checking, setChecking] = useState(true);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unlock = useCallback(async () => {
    setError(null);
    const ok = await promptBiometricUnlock();
    if (ok) {
      setLocked(false);
      return;
    }
    setError(`Could not unlock with ${biometricLabel()}. Try again.`);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const enabled = await isBiometricUnlockEnabled();
      if (cancelled) return;
      if (session && enabled) {
        setLocked(true);
        setChecking(false);
        void unlock();
        return;
      }
      setLocked(false);
      setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [unlock]);

  if (checking) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#C0392B" />
      </View>
    );
  }

  if (locked) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Heart & Hustle</Text>
        <Text style={styles.copy}>
          Unlock with {biometricLabel()} to see your tickets and campaigns.
        </Text>
        {error ? <Text style={styles.err}>{error}</Text> : null}
        <Pressable style={styles.btn} onPress={() => void unlock()}>
          <Text style={styles.btnText}>Unlock</Text>
        </Pressable>
        <Pressable
          style={styles.link}
          onPress={() => {
            void supabase.auth.signOut({ scope: "local" }).then(() => {
              setLocked(false);
            });
          }}
        >
          <Text style={styles.linkText}>Sign in another way</Text>
        </Pressable>
      </View>
    );
  }

  return <>{children}</>;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
    backgroundColor: "#f8fafc",
  },
  title: { fontSize: 24, fontWeight: "800", color: "#1A1A2E" },
  copy: {
    marginTop: 10,
    fontSize: 15,
    color: "#64748b",
    textAlign: "center",
    lineHeight: 22,
  },
  err: { marginTop: 12, color: "#b91c1c", textAlign: "center" },
  btn: {
    marginTop: 20,
    backgroundColor: "#1A1A2E",
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 24,
  },
  btnText: { color: "#fff", fontWeight: "700" },
  link: { marginTop: 16, padding: 8 },
  linkText: { color: "#C0392B", fontWeight: "600" },
});
