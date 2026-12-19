import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LocalAuthentication from "expo-local-authentication";
import { Alert, Platform } from "react-native";

const ENABLED_KEY = "hh-biometric-unlock";

export function biometricLabel(): string {
  return Platform.OS === "ios" ? "Face ID" : "fingerprint";
}

export async function biometricUnlockAvailable(): Promise<boolean> {
  try {
    const hardware = await LocalAuthentication.hasHardwareAsync();
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    return hardware && enrolled;
  } catch {
    return false;
  }
}

export async function isBiometricUnlockEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(ENABLED_KEY)) === "1";
}

export async function setBiometricUnlockEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(ENABLED_KEY, enabled ? "1" : "0");
}

export async function promptBiometricUnlock(
  reason = `Unlock Heart & Hustle with ${biometricLabel()}`
): Promise<boolean> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: "Cancel",
      disableDeviceFallback: false,
    });
    return result.success;
  } catch {
    return false;
  }
}

export async function maybeOfferBiometricUnlock(): Promise<void> {
  if (await isBiometricUnlockEnabled()) return;
  if (!(await biometricUnlockAvailable())) return;
  const label = biometricLabel();
  await new Promise<void>((resolve) => {
    Alert.alert(
      `Use ${label}?`,
      `Unlock the app with ${label} next time so you do not have to type your password.`,
      [
        {
          text: "Not now",
          style: "cancel",
          onPress: () => resolve(),
        },
        {
          text: `Use ${label}`,
          onPress: () => {
            void setBiometricUnlockEnabled(true).finally(() => resolve());
          },
        },
      ]
    );
  });
}
