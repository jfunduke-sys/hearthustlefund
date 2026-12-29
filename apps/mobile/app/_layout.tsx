import "react-native-gesture-handler";
import "react-native-url-polyfill/auto";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { BiometricGate } from "../components/biometric-gate";

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="light" />
      <BiometricGate>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: "#1A1A2E" },
          headerTintColor: "#fff",
          headerTitleStyle: { fontWeight: "600" },
          contentStyle: { backgroundColor: "#f8fafc" },
        }}
      >
        <Stack.Screen name="index" options={{ title: "Heart & Hustle" }} />
        <Stack.Screen name="join" options={{ title: "Join Fundraiser" }} />
        <Stack.Screen name="pay-join" options={{ title: "Join" }} />
        <Stack.Screen name="setup" options={{ title: "Your Profile" }} />
        <Stack.Screen name="pay-setup" options={{ title: "Create Account" }} />
        <Stack.Screen name="student-pass" options={{ title: "Free Student Pass" }} />
        <Stack.Screen name="login" options={{ title: "Sign In" }} />
        <Stack.Screen name="auth-callback" options={{ title: "Sign In" }} />
        <Stack.Screen name="account" options={{ title: "Account Info" }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="(coach)" options={{ headerShown: false }} />
      </Stack>
      </BiometricGate>
    </GestureHandlerRootView>
  );
}
