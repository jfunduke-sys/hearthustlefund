import { TextLink } from "../components/email-verification";
import { cleanEmailCode } from "../lib/email-verification";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { EMAIL_COPIES_DESCRIPTION, NEW_PASSWORD_REQUIREMENT_COPY } from "@heart-and-hustle/shared";
import {
  biometricLabel,
  biometricUnlockAvailable,
  isBiometricUnlockEnabled,
  promptBiometricUnlock,
  setBiometricUnlockEnabled,
} from "../lib/biometric-unlock";
import {
  deleteParticipantAccount,
  fetchParticipantProfile,
  removeParticipantAvatar,
  saveParticipantProfile,
  updateParticipantCredentials,
  uploadParticipantAvatar,
  type ParticipantProfile,
} from "../lib/participant-account";
import { supabase } from "../lib/supabase";

export default function AccountInfoScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<ParticipantProfile | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [codeId, setCodeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [emailCopies, setEmailCopies] = useState(false);
  const [faceIdOn, setFaceIdOn] = useState(false);
  const [faceIdAvailable, setFaceIdAvailable] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [noticeAt, setNoticeAt] = useState<"photo" | "profile" | "cred" | "load" | "delete" | null>(null);

  const load = useCallback(async () => {
    setError(null);
    setNoticeAt("load");
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) {
      router.replace("/");
      return;
    }
    try {
      const next = await fetchParticipantProfile(session.access_token);
      setProfile(next);
      setFirstName(next.firstName);
      setLastName(next.lastName);
      setEmail(next.email);
      setCodeId(null);
      setEmailCopies(next.emailCopiesEnabled);
      setFaceIdAvailable(await biometricUnlockAvailable());
      setFaceIdOn(await isBiometricUnlockEnabled());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load account info.");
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

  async function token(): Promise<string> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error("Sign in again to continue.");
    return session.access_token;
  }

  async function saveProfile() {
    setSaving(true);
    setError(null);
    setMessage(null);
    setNoticeAt("profile");
    try {
      if (!firstName.trim() || !lastName.trim()) {
        throw new Error("Enter your first and last name.");
      }
      const accessToken = await token();
      const next = await saveParticipantProfile(accessToken, {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        emailCopiesEnabled: emailCopies,
      });
      setProfile(next);
      setMessage("Account info saved.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not save account info.");
    } finally {
      setSaving(false);
    }
  }

  async function saveCredentials(resend = false) {
    setSaving(true);
    setError(null);
    setMessage(null);
    setNoticeAt("cred");
    try {
      if (!currentPassword) {
        throw new Error("Enter your current password.");
      }
      const nextEmail = email.trim().toLowerCase();
      const emailChanged = nextEmail !== (profile?.email ?? "").toLowerCase();
      if (!emailChanged && !newPassword) {
        throw new Error("Enter a new email or password.");
      }
      if (newPassword && newPassword.length < 8) {
        throw new Error(NEW_PASSWORD_REQUIREMENT_COPY);
      }
      const accessToken = await token();
      if (codeId && !resend && code.length !== 6) throw new Error("Enter the 6-digit code.");
      const result = await updateParticipantCredentials(accessToken, {
        ...(codeId && !resend ? { codeId, code } : {}),
        currentPassword,
        email: emailChanged ? nextEmail : undefined,
        newPassword: newPassword || undefined,
      });
      setCode("");
      if (result.needsCode && result.codeId) {
        setCodeId(result.codeId);
        setMessage(`We sent a code to ${nextEmail}. Enter it to finish.`);
        return;
      }
      setCodeId(null);
      const next = result.profile;
      setProfile(next);
      setCurrentPassword("");
      setNewPassword("");
      if (newPassword) {
        await supabase.auth.signInWithPassword({
          email: next.email,
          password: newPassword,
        });
      }
      setMessage("Sign-in details updated.");
    } catch (e: unknown) {
      setError(
        e instanceof Error ? e.message : "Could not update sign-in details."
      );
    } finally {
      setSaving(false);
    }
  }

  async function pickPhoto(fromCamera: boolean) {
    setError(null);
    setMessage(null);
    setNoticeAt("photo");
    const permission = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError(
        fromCamera
          ? "Camera access is needed to take a profile photo."
          : "Photo library access is needed to choose a profile photo."
      );
      return;
    }
    const result = fromCamera
      ? await ImagePicker.launchCameraAsync({
          mediaTypes: ["images"],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.6,
          base64: true,
        })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.6,
          base64: true,
        });
    if (result.canceled || !result.assets[0]?.base64) return;
    setSaving(true);
    try {
      const asset = result.assets[0];
      const next = await uploadParticipantAvatar(
        await token(),
        asset.base64 ?? "",
        asset.mimeType || "image/jpeg"
      );
      setProfile(next);
      setMessage("Photo updated.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not upload that photo.");
    } finally {
      setSaving(false);
    }
  }

  function confirmRemovePhoto() {
    Alert.alert("Remove photo?", "Your profile photo will be removed.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          void (async () => {
            setSaving(true);
            setError(null);
            setMessage(null);
            setNoticeAt("photo");
            try {
              const next = await removeParticipantAvatar(await token());
              setProfile(next);
              setMessage("Photo removed.");
            } catch (e: unknown) {
              setError(
                e instanceof Error ? e.message : "Could not remove that photo."
              );
            } finally {
              setSaving(false);
            }
          })();
        },
      },
    ]);
  }

  async function toggleFaceId(next: boolean) {
    setError(null);
    if (next) {
      const ok = await promptBiometricUnlock(
        `Turn on ${biometricLabel()} for Heart & Hustle`
      );
      if (!ok) return;
    }
    await setBiometricUnlockEnabled(next);
    setFaceIdOn(next);
  }

  function confirmDelete() {
    Alert.alert(
      "Delete account?",
      "This removes your Heart & Hustle login. Organizer records stay with the organization.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setSaving(true);
              setError(null);
              setNoticeAt("delete");
              try {
                if (!currentPassword) {
                  throw new Error(
                    "Enter your current password, then tap Delete Account."
                  );
                }
                await deleteParticipantAccount(await token(), currentPassword);
                await supabase.auth.signOut();
                router.replace("/");
              } catch (e: unknown) {
                setError(
                  e instanceof Error ? e.message : "Could not delete account."
                );
              } finally {
                setSaving(false);
              }
            })();
          },
        },
      ]
    );
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#C0392B" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Stack.Screen options={{ title: "Account Info" }} />
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.photoRow}>
          {profile?.avatarUrl ? (
            <Image source={{ uri: profile.avatarUrl }} style={styles.photo} />
          ) : (
            <View style={styles.photoFallback}>
              <Text style={styles.photoFallbackText}>
                {(firstName.charAt(0) || "A").toUpperCase()}
              </Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Pressable style={styles.smallBtn} onPress={() => void pickPhoto(false)}>
              <Text style={styles.smallBtnText}>Choose photo</Text>
            </Pressable>
            <Pressable style={styles.smallBtn} onPress={() => void pickPhoto(true)}>
              <Text style={styles.smallBtnText}>Take photo</Text>
            </Pressable>
            {profile?.avatarUrl ? (
              <Pressable style={styles.smallBtn} onPress={confirmRemovePhoto}>
                <Text style={styles.smallBtnText}>Remove photo</Text>
              </Pressable>
            ) : null}
            {noticeAt === "photo" && message ? (
              <Text style={styles.ok}>{message}</Text>
            ) : null}
            {noticeAt === "photo" && error ? (
              <Text style={styles.err}>{error}</Text>
            ) : null}
          </View>
        </View>

        <Text style={styles.label}>First name</Text>
        <TextInput style={styles.input} value={firstName} onChangeText={setFirstName} />
        <Text style={styles.label}>Last name</Text>
        <TextInput style={styles.input} value={lastName} onChangeText={setLastName} />

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchTitle}>Email copies</Text>
            <Text style={styles.hint}>
              {EMAIL_COPIES_DESCRIPTION}
            </Text>
          </View>
          <Switch value={emailCopies} onValueChange={setEmailCopies} />
        </View>

        {faceIdAvailable ? (
          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.switchTitle}>{biometricLabel()}</Text>
              <Text style={styles.hint}>
                Unlock the app with {biometricLabel()} after you are signed in.
              </Text>
            </View>
            <Switch
              value={faceIdOn}
              onValueChange={(value) => void toggleFaceId(value)}
            />
          </View>
        ) : null}

        <Pressable
          style={styles.btn}
          onPress={() => void saveProfile()}
          disabled={saving}
        >
          <Text style={styles.btnText}>Save Account Info</Text>
        </Pressable>
        {noticeAt === "profile" && message ? (
          <Text style={styles.ok}>{message}</Text>
        ) : null}
        {noticeAt === "profile" && error ? (
          <Text style={styles.err}>{error}</Text>
        ) : null}

        <Text style={styles.section}>Email and password</Text>
        <Text style={styles.label}>Email</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={(v) => { setEmail(v); setCodeId(null); }}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <Text style={styles.label}>Current password</Text>
        <TextInput
          style={styles.input}
          value={currentPassword}
          onChangeText={setCurrentPassword}
          secureTextEntry
        />
        <Text style={styles.label}>New password</Text>
        <TextInput
          style={styles.input}
          value={newPassword}
          onChangeText={setNewPassword}
          secureTextEntry
          placeholder="Leave blank to keep current password"
        />
        {codeId ? (
          <>
            <Text style={styles.label}>Verification code</Text>
            <TextInput style={styles.input} value={code} onChangeText={(v) => setCode(cleanEmailCode(v))}
              keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" />
            <TextLink label="Send a new code" disabled={saving} onPress={() => void saveCredentials(true)} />
            <TextLink label="Cancel" disabled={saving} onPress={() => { setCodeId(null); setMessage(null); setError(null); setEmail(profile?.email ?? ""); }} />
          </>
        ) : null}
        <Pressable
          style={styles.btnDark}
          onPress={() => void saveCredentials()}
          disabled={saving}
        >
          <Text style={styles.btnText}>{codeId ? "Confirm New Email" : "Update Email or Password"}</Text>
        </Pressable>
        {noticeAt === "cred" && message ? (
          <Text style={styles.ok}>{message}</Text>
        ) : null}
        {noticeAt === "cred" && error ? (
          <Text style={styles.err}>{error}</Text>
        ) : null}

        {noticeAt === "load" && error ? (
          <Text style={styles.err}>{error}</Text>
        ) : null}

        <Pressable style={styles.deleteBtn} onPress={confirmDelete}>
          <Text style={styles.deleteText}>Delete Account</Text>
        </Pressable>
        {noticeAt === "delete" && error ? (
          <Text style={styles.err}>{error}</Text>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: "#f8fafc" },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  container: { padding: 20, paddingBottom: 48 },
  photoRow: { flexDirection: "row", gap: 16, alignItems: "center", marginBottom: 18 },
  photo: { width: 72, height: 72, borderRadius: 36, backgroundColor: "#e2e8f0" },
  photoFallback: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#C0392B",
    alignItems: "center",
    justifyContent: "center",
  },
  photoFallbackText: { color: "#fff", fontSize: 28, fontWeight: "800" },
  smallBtn: {
    borderWidth: 1,
    borderColor: "#1A1A2E",
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 8,
    alignSelf: "flex-start",
  },
  smallBtnText: { fontWeight: "700", color: "#1A1A2E" },
  label: { fontSize: 14, fontWeight: "600", color: "#1A1A2E", marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    padding: 12,
    fontSize: 16,
    backgroundColor: "#fff",
    marginBottom: 12,
  },
  switchRow: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 14,
    marginBottom: 12,
  },
  switchTitle: { fontWeight: "700", color: "#1A1A2E", fontSize: 16 },
  hint: { marginTop: 4, color: "#64748b", fontSize: 13, lineHeight: 18 },
  btn: {
    backgroundColor: "#C0392B",
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  btnDark: {
    backgroundColor: "#1A1A2E",
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  btnText: { color: "#fff", fontWeight: "700", fontSize: 16 },
  section: {
    marginTop: 28,
    marginBottom: 12,
    fontSize: 18,
    fontWeight: "800",
    color: "#1A1A2E",
  },
  ok: { marginTop: 12, color: "#047857", fontWeight: "600" },
  err: { marginTop: 12, color: "#b91c1c" },
  deleteBtn: { marginTop: 28, alignItems: "center", padding: 12 },
  deleteText: { color: "#b91c1c", fontWeight: "700" },
});
