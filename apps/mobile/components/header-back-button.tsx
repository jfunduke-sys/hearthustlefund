import { useRef } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

/**
 * Replaces the native iOS back button. In react-native-screens 4.16 on iOS 26
 * the native button can stop responding after the first use when the previous
 * screen hides its header (react-native-screens issue #3294).
 */
export function HeaderBackButton({ onPress }: { onPress: () => void }) {
  const pressed = useRef(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      hitSlop={12}
      style={({ pressed: down }) => [styles.button, down && styles.down]}
      onPress={() => {
        if (pressed.current) return;
        pressed.current = true;
        onPress();
        setTimeout(() => {
          pressed.current = false;
        }, 600);
      }}
    >
      <View style={styles.chevron} />
      <Text style={styles.label} maxFontSizeMultiplier={1.2}>
        Back
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    height: 36,
    paddingLeft: 14,
    paddingRight: 12,
    gap: 4,
    borderRadius: 18,
    backgroundColor: "#1A1A2E",
  },
  down: { opacity: 0.6 },
  chevron: {
    width: 11,
    height: 11,
    borderLeftWidth: 2.5,
    borderBottomWidth: 2.5,
    borderColor: "#fff",
    transform: [{ rotate: "45deg" }],
  },
  label: { color: "#fff", fontSize: 16, fontWeight: "600" },
});
