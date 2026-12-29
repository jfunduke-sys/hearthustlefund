import { useCallback, useState } from "react";
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { fetchParticipantProfile } from "../lib/participant-account";
import { getSessionUser } from "../lib/auth-user";
import { supabase } from "../lib/supabase";
import { splitFullName } from "../lib/participant-name";

export function HeaderAccountMenu({
  homeHref = "/(tabs)/home",
}: {
  homeHref?: "/(tabs)/home" | "/(coach)/dashboard";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [initials, setInitials] = useState("A");

  const load = useCallback(async () => {
    const user = await getSessionUser();
    if (!user) return;
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) return;
    try {
      const profile = await fetchParticipantProfile(session.access_token);
      setAvatarUrl(profile.avatarUrl);
      const letters = `${profile.firstName.charAt(0)}${profile.lastName.charAt(0)}`
        .trim()
        .toUpperCase();
      setInitials(letters || "A");
    } catch {
      const meta = user.user_metadata as { full_name?: string; name?: string };
      const split = splitFullName(meta.full_name || meta.name || "");
      const letters = `${split.firstName.charAt(0)}${split.lastName.charAt(0)}`
        .trim()
        .toUpperCase();
      setInitials(letters || "A");
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Account"
        hitSlop={10}
        style={({ pressed }) => [styles.iconWrap, pressed && styles.pressed]}
        onPress={() => setOpen(true)}
      >
        {avatarUrl ? (
          <Image source={{ uri: avatarUrl }} style={styles.avatar} />
        ) : (
          <View style={styles.fallback}>
            <Text style={styles.fallbackText}>{initials}</Text>
          </View>
        )}
      </Pressable>
      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable accessible={false} style={styles.backdrop} onPress={() => setOpen(false)}>
          <View style={styles.menu}>
            <Pressable
              accessibilityRole="button"
              style={styles.item}
              onPress={() => {
                setOpen(false);
                router.navigate(homeHref);
              }}
            >
              <Text style={styles.itemText}>Home</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.item}
              onPress={() => {
                setOpen(false);
                router.push("/account");
              }}
            >
              <Text style={styles.itemText}>Account Info</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              style={styles.item}
              onPress={() => {
                setOpen(false);
                void (async () => {
                  await supabase.auth.signOut();
                  router.replace("/");
                })();
              }}
            >
              <Text style={[styles.itemText, styles.logout]}>Log Out</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  iconWrap: { marginRight: 8 },
  pressed: { opacity: 0.75 },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#334155",
  },
  fallback: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#C0392B",
    alignItems: "center",
    justifyContent: "center",
  },
  fallbackText: { color: "#fff", fontWeight: "800", fontSize: 12 },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.35)",
    alignItems: "flex-end",
    paddingTop: 56,
    paddingRight: 12,
  },
  menu: {
    width: 200,
    backgroundColor: "#fff",
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  item: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  itemText: { fontSize: 16, fontWeight: "600", color: "#1A1A2E" },
  logout: { color: "#C0392B" },
});
