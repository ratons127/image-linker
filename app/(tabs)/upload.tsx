import { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  ActivityIndicator,
  Platform,
  Alert,
} from "react-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import { getApiUrl } from "@/lib/query-client";
import { fetch } from "expo/fetch";
import { File } from "expo-file-system";
import Colors from "@/constants/colors";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";

export default function UploadScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const webTopInset = Platform.OS === "web" ? 67 : 0;
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [shareLink, setShareLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function pickImage() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      quality: 0.8,
    });

    if (!result.canceled && result.assets[0]) {
      setSelectedImage(result.assets[0].uri);
      setShareLink(null);
      setCopied(false);
    }
  }

  async function handleUpload() {
    if (!selectedImage) return;

    setUploading(true);
    try {
      const baseUrl = getApiUrl();
      const formData = new FormData();

      if (Platform.OS === "web") {
        const response = await globalThis.fetch(selectedImage);
        const blob = await response.blob();
        formData.append("image", blob, "upload.jpg");
      } else {
        const file = new File(selectedImage);
        formData.append("image", file as any);
      }

      const res = await fetch(`${baseUrl}api/images/upload`, {
        method: "POST",
        body: formData,
        credentials: "include",
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.message || "Upload failed");
      }

      const data = await res.json();
      const link = `${baseUrl}share/${data.shareCode}`;
      setShareLink(link);
      queryClient.invalidateQueries({ queryKey: ["/api/images"] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error: any) {
      Alert.alert("Upload Failed", error.message || "Something went wrong");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setUploading(false);
    }
  }

  async function copyLink() {
    if (!shareLink) return;
    await Clipboard.setStringAsync(shareLink);
    setCopied(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setTimeout(() => setCopied(false), 3000);
  }

  function reset() {
    setSelectedImage(null);
    setShareLink(null);
    setCopied(false);
  }

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + webTopInset + 12 },
        ]}
      >
        <Text style={styles.headerTitle}>Upload</Text>
        <Text style={styles.headerSubtitle}>Share images with a private link</Text>
      </View>

      <View style={[styles.content, { paddingBottom: insets.bottom + 100 }]}>
        {!selectedImage ? (
          <Pressable
            style={({ pressed }) => [
              styles.dropZone,
              pressed && { borderColor: Colors.primary, backgroundColor: Colors.primaryLight + "08" },
            ]}
            onPress={pickImage}
          >
            <View style={styles.dropZoneIcon}>
              <Feather name="upload-cloud" size={40} color={Colors.primary} />
            </View>
            <Text style={styles.dropZoneTitle}>Choose an Image</Text>
            <Text style={styles.dropZoneText}>
              Tap here to select from your photo library
            </Text>
          </Pressable>
        ) : (
          <View style={styles.previewSection}>
            <View style={styles.imagePreviewWrapper}>
              <Image
                source={{ uri: selectedImage }}
                style={styles.imagePreview}
                contentFit="cover"
                transition={300}
              />
              {!shareLink && (
                <Pressable style={styles.changeBtn} onPress={pickImage}>
                  <Feather name="refresh-cw" size={16} color="#fff" />
                </Pressable>
              )}
            </View>

            {!shareLink ? (
              <Pressable
                style={({ pressed }) => [
                  styles.uploadButton,
                  pressed && { opacity: 0.9, transform: [{ scale: 0.98 }] },
                  uploading && { opacity: 0.7 },
                ]}
                onPress={handleUpload}
                disabled={uploading}
              >
                {uploading ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <>
                    <Feather name="upload" size={18} color="#fff" />
                    <Text style={styles.uploadButtonText}>Upload & Generate Link</Text>
                  </>
                )}
              </Pressable>
            ) : (
              <View style={styles.successSection}>
                <View style={styles.successBadge}>
                  <Feather name="check-circle" size={18} color={Colors.success} />
                  <Text style={styles.successText}>Link Generated</Text>
                </View>

                <View style={styles.linkBox}>
                  <Text style={styles.linkText} numberOfLines={2}>
                    {shareLink}
                  </Text>
                </View>

                <Pressable
                  style={({ pressed }) => [
                    styles.copyButton,
                    copied && styles.copiedButton,
                    pressed && { opacity: 0.9 },
                  ]}
                  onPress={copyLink}
                >
                  <Feather
                    name={copied ? "check" : "copy"}
                    size={18}
                    color={copied ? Colors.success : "#fff"}
                  />
                  <Text
                    style={[
                      styles.copyButtonText,
                      copied && { color: Colors.success },
                    ]}
                  >
                    {copied ? "Copied!" : "Copy Link"}
                  </Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.newUploadButton,
                    pressed && { opacity: 0.8 },
                  ]}
                  onPress={reset}
                >
                  <Feather name="plus" size={16} color={Colors.primary} />
                  <Text style={styles.newUploadText}>Upload Another</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    color: Colors.text,
  },
  headerSubtitle: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
    marginTop: 4,
  },
  content: {
    flex: 1,
    padding: 20,
  },
  dropZone: {
    flex: 1,
    maxHeight: 320,
    borderWidth: 2,
    borderColor: Colors.border,
    borderStyle: "dashed",
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: Colors.surface,
    padding: 32,
  },
  dropZoneIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: Colors.primaryLight + "15",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  dropZoneTitle: {
    fontSize: 18,
    fontFamily: "Inter_600SemiBold",
    color: Colors.text,
    marginBottom: 8,
  },
  dropZoneText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.textSecondary,
    textAlign: "center",
  },
  previewSection: {
    flex: 1,
    gap: 16,
  },
  imagePreviewWrapper: {
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: Colors.surfaceAlt,
    position: "relative",
  },
  imagePreview: {
    width: "100%",
    height: 280,
  },
  changeBtn: {
    position: "absolute",
    top: 12,
    right: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  uploadButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    padding: 17,
  },
  uploadButtonText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  successSection: {
    gap: 14,
  },
  successBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "center",
  },
  successText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.success,
  },
  linkBox: {
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  linkText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  copyButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    padding: 17,
  },
  copiedButton: {
    backgroundColor: Colors.success + "15",
    borderWidth: 1.5,
    borderColor: Colors.success,
  },
  copyButtonText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  newUploadButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 14,
  },
  newUploadText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
});
