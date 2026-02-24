import { useState, useEffect, useRef } from "react";
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  Platform,
  Alert,
  Share,
  Animated,
} from "react-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import { getApiUrl, getShareBaseUrl, apiRequest } from "@/lib/query-client";
import { fetch } from "expo/fetch";
import { File } from "expo-file-system";
import Colors from "@/constants/colors";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";

type PrivacyOption = "public" | "unlisted" | "private";

interface UploadedImageData {
  id: number;
  shareCode: string;
  [key: string]: any;
}

export default function UploadScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { contentMaxWidth, isWide } = useResponsiveLayout();
  const webTopInset = Platform.OS === "web" ? 67 : 0;
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [shareLink, setShareLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [privacy, setPrivacy] = useState<PrivacyOption>("public");
  const [imageData, setImageData] = useState<UploadedImageData | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadWarning, setUploadWarning] = useState<string | null>(null);

  const progressAnim = useRef(new Animated.Value(0)).current;
  const progressInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: uploadProgress,
      duration: 200,
      useNativeDriver: false,
    }).start();
  }, [uploadProgress]);

  useEffect(() => {
    return () => {
      if (progressInterval.current) {
        clearInterval(progressInterval.current);
      }
    };
  }, []);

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
      setImageData(null);
      setUploadError(null);
      setUploadWarning(null);
      setUploadProgress(0);
    }
  }

  function startProgressSimulation() {
    let progress = 0;
    progressInterval.current = setInterval(() => {
      progress += Math.random() * 15 + 5;
      if (progress >= 90) {
        progress = 90;
        if (progressInterval.current) {
          clearInterval(progressInterval.current);
          progressInterval.current = null;
        }
      }
      setUploadProgress(Math.min(progress, 90));
    }, 300);
  }

  function stopProgressSimulation() {
    if (progressInterval.current) {
      clearInterval(progressInterval.current);
      progressInterval.current = null;
    }
  }

  async function handleUpload() {
    if (!selectedImage) return;

    setUploading(true);
    setUploadError(null);
    setUploadWarning(null);
    setUploadProgress(0);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    startProgressSimulation();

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
        signal: abortController.signal,
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.message || "Upload failed");
      }

      const data = await res.json();

      stopProgressSimulation();
      setUploadProgress(100);

      if (privacy !== "public") {
        try {
          await apiRequest("PUT", `/api/images/${data.id}/settings`, {
            privacy,
          });
        } catch (e: any) {
          const message =
            e?.message ||
            "Image uploaded, but failed to apply privacy settings. Please update it from the image details screen.";
          setUploadWarning(message);
          Alert.alert("Privacy Settings Warning", message);
        }
      }

      const shareBase = getShareBaseUrl();
      const link = `${shareBase}share/${data.shareCode}`;
      setShareLink(link);
      setImageData(data);
      queryClient.invalidateQueries({ queryKey: ["/api/images"] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error: any) {
      stopProgressSimulation();
      setUploadProgress(0);
      if (error.name === "AbortError") {
        setUploadError("Upload cancelled");
      } else {
        setUploadWarning(null);
        setUploadError(error.message || "Something went wrong");
        Alert.alert("Upload Failed", error.message || "Something went wrong");
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setUploading(false);
      abortControllerRef.current = null;
    }
  }

  function cancelUpload() {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    stopProgressSimulation();
    setUploading(false);
    setUploadProgress(0);
  }

  async function copyLink() {
    if (!shareLink) return;
    await Clipboard.setStringAsync(shareLink);
    setCopied(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setTimeout(() => setCopied(false), 3000);
  }

  async function handleShare() {
    if (!shareLink) return;
    try {
      await Share.share({
        message: shareLink,
        url: shareLink,
      });
    } catch (e: any) {
    }
  }

  function handleViewDetails() {
    if (!imageData) return;
    router.push({ pathname: "/image/[id]", params: { id: imageData.id } });
  }

  function reset() {
    setSelectedImage(null);
    setShareLink(null);
    setCopied(false);
    setImageData(null);
    setUploadError(null);
    setUploadWarning(null);
    setUploadProgress(0);
    setPrivacy("public");
  }

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 100],
    outputRange: ["0%", "100%"],
  });

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + webTopInset + 12 },
        ]}
      >
        <View style={isWide ? { maxWidth: contentMaxWidth, alignSelf: 'center' as const, width: '100%' } : undefined}>
          <Text style={styles.headerTitle}>Upload</Text>
          <Text style={styles.headerSubtitle}>Share images with a private link</Text>
        </View>
      </View>

      <View style={[styles.content, { paddingBottom: insets.bottom + 100 }, isWide && { maxWidth: contentMaxWidth, alignSelf: 'center' as const, width: '100%' }]}>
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
              {!shareLink && !uploading && (
                <Pressable style={styles.changeBtn} onPress={pickImage}>
                  <Feather name="refresh-cw" size={16} color="#fff" />
                </Pressable>
              )}
            </View>

            {!shareLink && !uploading && !uploadError && (
              <View style={styles.privacySection}>
                <Text style={styles.privacyLabel}>Privacy</Text>
                <View style={styles.privacyChips}>
                  {(["public", "unlisted", "private"] as PrivacyOption[]).map((opt) => (
                    <Pressable
                      key={opt}
                      style={[
                        styles.privacyChip,
                        privacy === opt && styles.privacyChipActive,
                      ]}
                      onPress={() => setPrivacy(opt)}
                    >
                      <Feather
                        name={opt === "public" ? "globe" : opt === "unlisted" ? "link" : "lock"}
                        size={14}
                        color={privacy === opt ? "#fff" : Colors.textSecondary}
                      />
                      <Text
                        style={[
                          styles.privacyChipText,
                          privacy === opt && styles.privacyChipTextActive,
                        ]}
                      >
                        {opt.charAt(0).toUpperCase() + opt.slice(1)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            {uploading && (
              <View style={styles.progressSection}>
                <View style={styles.progressBarBg}>
                  <Animated.View
                    style={[
                      styles.progressBarFill,
                      { width: progressWidth },
                    ]}
                  />
                </View>
                <View style={styles.progressInfo}>
                  <Text style={styles.progressText}>
                    Uploading... {Math.round(uploadProgress)}%
                  </Text>
                  <Pressable
                    style={({ pressed }) => [
                      styles.cancelButton,
                      pressed && { opacity: 0.7 },
                    ]}
                    onPress={cancelUpload}
                  >
                    <Feather name="x" size={16} color={Colors.error} />
                    <Text style={styles.cancelText}>Cancel</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {uploadError && !uploading && (
              <View style={styles.errorSection}>
                <View style={styles.errorBadge}>
                  <Feather name="alert-circle" size={18} color={Colors.error} />
                  <Text style={styles.errorText}>{uploadError}</Text>
                </View>
                <Pressable
                  style={({ pressed }) => [
                    styles.retryButton,
                    pressed && { opacity: 0.9 },
                  ]}
                  onPress={handleUpload}
                >
                  <Feather name="refresh-cw" size={18} color="#fff" />
                  <Text style={styles.retryButtonText}>Retry Upload</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [
                    styles.newUploadButton,
                    pressed && { opacity: 0.8 },
                  ]}
                  onPress={reset}
                >
                  <Feather name="x" size={16} color={Colors.textSecondary} />
                  <Text style={[styles.newUploadText, { color: Colors.textSecondary }]}>Cancel</Text>
                </Pressable>
              </View>
            )}

            {!shareLink && !uploading && !uploadError && (
              <Pressable
                style={({ pressed }) => [
                  styles.uploadButton,
                  pressed && { opacity: 0.9, transform: [{ scale: 0.98 }] },
                ]}
                onPress={handleUpload}
              >
                <Feather name="upload" size={18} color="#fff" />
                <Text style={styles.uploadButtonText}>Upload & Generate Link</Text>
              </Pressable>
            )}

            {shareLink && (
              <View style={styles.successSection}>
                {uploadWarning ? (
                  <View style={styles.warningBadge}>
                    <Feather name="alert-triangle" size={16} color="#B45309" />
                    <Text style={styles.warningText}>{uploadWarning}</Text>
                  </View>
                ) : null}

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
                    styles.shareButton,
                    pressed && { opacity: 0.9 },
                  ]}
                  onPress={handleShare}
                >
                  <Feather name="share" size={18} color={Colors.primary} />
                  <Text style={styles.shareButtonText}>Share</Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.viewDetailsButton,
                    pressed && { opacity: 0.9 },
                  ]}
                  onPress={handleViewDetails}
                >
                  <Feather name="eye" size={18} color={Colors.primary} />
                  <Text style={styles.viewDetailsText}>View Details</Text>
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
  privacySection: {
    gap: 8,
  },
  privacyLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  privacyChips: {
    flexDirection: "row",
    gap: 10,
  },
  privacyChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: Colors.surfaceAlt,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  privacyChipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  privacyChipText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.textSecondary,
  },
  privacyChipTextActive: {
    color: "#fff",
  },
  progressSection: {
    gap: 10,
  },
  progressBarBg: {
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.surfaceAlt,
    overflow: "hidden",
  },
  progressBarFill: {
    height: "100%",
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
  progressInfo: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  progressText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.text,
  },
  cancelButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: Colors.error + "12",
  },
  cancelText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.error,
  },
  errorSection: {
    gap: 12,
  },
  errorBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "center",
  },
  errorText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.error,
  },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    padding: 17,
  },
  retryButtonText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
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
  warningBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#F59E0B15",
    borderWidth: 1,
    borderColor: "#F59E0B40",
    borderRadius: 12,
    padding: 12,
  },
  warningText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: "#B45309",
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
  shareButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.primary + "12",
    borderRadius: 14,
    padding: 17,
    borderWidth: 1.5,
    borderColor: Colors.primary + "30",
  },
  shareButtonText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  viewDetailsButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 14,
    padding: 17,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  viewDetailsText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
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
