import { useEffect, useRef, useState } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  ActivityIndicator,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";

export default function JoinQrScanner({
  visible,
  onClose,
  onScanned,
}: {
  visible: boolean;
  onClose: () => void;
  onScanned: (payload: string) => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const [ready, setReady] = useState(false);
  const lockedRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      lockedRef.current = false;
      setReady(false);
      return;
    }
    if (!permission?.granted) {
      void requestPermission();
    }
  }, [permission?.granted, requestPermission, visible]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.wrap}>
        <Text style={styles.title}>Scan join QR code</Text>
        <Text style={styles.hint}>
          Point the camera at the organizer&apos;s fundraiser, payment, or event
          QR code.
        </Text>
        {!permission ? (
          <ActivityIndicator color="#fff" />
        ) : !permission.granted ? (
          <View style={styles.permissionBox}>
            <Text style={styles.permissionText}>
              Camera permission is needed to scan a join QR code.
            </Text>
            <Pressable style={styles.btn} onPress={() => void requestPermission()}>
              <Text style={styles.btnText}>Allow camera</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.cameraWrap}>
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onCameraReady={() => setReady(true)}
              onBarcodeScanned={({ data }) => {
                if (!visible || lockedRef.current || !data.trim()) return;
                lockedRef.current = true;
                onScanned(data.trim());
              }}
            />
            {!ready ? (
              <View style={styles.cameraLoading}>
                <ActivityIndicator color="#fff" />
              </View>
            ) : null}
          </View>
        )}
        <Pressable style={styles.cancel} onPress={onClose}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: "#1A1A2E",
    paddingTop: 56,
    paddingHorizontal: 20,
    paddingBottom: 32,
  },
  title: {
    color: "#fff",
    fontSize: 22,
    fontWeight: "800",
    textAlign: "center",
  },
  hint: {
    marginTop: 8,
    marginBottom: 16,
    color: "#cbd5e1",
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  permissionBox: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 16,
  },
  permissionText: {
    color: "#e2e8f0",
    textAlign: "center",
    fontSize: 15,
    lineHeight: 22,
  },
  cameraWrap: {
    flex: 1,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#000",
  },
  camera: { flex: 1 },
  cameraLoading: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  btn: {
    backgroundColor: "#C0392B",
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
  },
  btnText: { color: "#fff", fontWeight: "700" },
  cancel: {
    marginTop: 16,
    alignItems: "center",
    paddingVertical: 12,
  },
  cancelText: { color: "#fff", fontWeight: "700", fontSize: 16 },
});
