import { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  ActivityIndicator,
  ScrollView,
  Platform,
  TextInput,
  Linking,
} from "react-native";
import { Image } from "expo-image";
import { useLocalSearchParams } from "expo-router";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getApiUrl } from "@/lib/query-client";
import Colors from "@/constants/colors";

interface SharedImage {
  id: string;
  originalName: string;
  shareCode: string;
  mimeType: string;
  filename: string;
  createdAt: string;
  allowDownload: boolean;
  needsPassword: boolean;
  viewCount: number;
  viewLimit: number | null;
  expiresAt: string | null;
}

export default function ShareScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const insets = useSafeAreaInsets();
  const webTopInset = Platform.OS === "web" ? 67 : 0;
  const baseUrl = getApiUrl();

  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [unlockedData, setUnlockedData] = useState<SharedImage | null>(null);

  const { data: image, isLoading, error } = useQuery<SharedImage>({
    queryKey: [`/api/share/${code}`],
    queryFn: async () => {
      const res = await fetch(`${baseUrl}api/share/${code}`, {
        credentials: "include",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || "Failed to load");
      }
      return res.json();
    },
    enabled: !!code,
    retry: false,
  });

  const verifyMutation = useMutation({
    mutationFn: async (pwd: string) => {
      const res = await fetch(`${baseUrl}api/share/${code}/verify-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: pwd }),
        credentials: "include",
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || "Incorrect password");
      }
      return res.json();
    },
    onSuccess: (data) => {
      setUnlocked(true);
      setUnlockedData(data);
      setPasswordError("");
    },
    onError: (err: Error) => {
      setPasswordError(err.message);
    },
  });

  function handleUnlock() {
    if (!password.trim()) {
      setPasswordError("Please enter a password");
      return;
    }
    verifyMutation.mutate(password);
  }

  const displayImage = unlocked ? unlockedData : image;
  const imageUrl = displayImage?.filename
    ? `${baseUrl}uploads/${displayImage.filename}`
    : null;

  if (isLoading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + webTopInset }]}>
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={styles.loadingText}>Loading shared file...</Text>
        </View>
      </View>
    );
  }

  if (error) {
    const errMsg = (error as Error).message || "This link is not available";
    return (
      <View style={[styles.container, { paddingTop: insets.top + webTopInset }]}>
        <View style={styles.centerContent}>
          <View style={styles.errorIcon}>
            <Feather name="alert-circle" size={48} color={Colors.error} />
          </View>
          <Text style={styles.errorTitle}>Link Unavailable</Text>
          <Text style={styles.errorMessage}>{errMsg}</Text>
        </View>
      </View>
    );
  }

  if (image?.needsPassword && !unlocked) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + webTopInset }]}>
        <View style={styles.centerContent}>
          <View style={styles.lockIcon}>
            <Feather name="lock" size={48} color={Colors.primary} />
          </View>
          <Text style={styles.passwordTitle}>Password Protected</Text>
          <Text style={styles.passwordSubtitle}>
            Enter the password to view this file
          </Text>
          <View style={styles.passwordForm}>
            <TextInput
              style={styles.passwordInput}
              placeholder="Enter password"
              placeholderTextColor={Colors.textSecondary}
              secureTextEntry
              value={password}
              onChangeText={setPassword}
              onSubmitEditing={handleUnlock}
            />
            {passwordError ? (
              <Text style={styles.passwordErrorText}>{passwordError}</Text>
            ) : null}
            <Pressable
              style={({ pressed }) => [
                styles.unlockButton,
                pressed && { opacity: 0.9 },
              ]}
              onPress={handleUnlock}
              disabled={verifyMutation.isPending}
            >
              {verifyMutation.isPending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Feather name="unlock" size={18} color="#fff" />
                  <Text style={styles.unlockButtonText}>Unlock</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  const isImage = displayImage?.mimeType?.startsWith("image/");
  const date = displayImage?.createdAt
    ? new Date(displayImage.createdAt).toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "";

  return (
    <View style={[styles.container, { paddingTop: insets.top + webTopInset }]}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 40 },
        ]}
      >
        <View style={styles.brandHeader}>
          <Feather name="share-2" size={20} color={Colors.primary} />
          <Text style={styles.brandText}>Otiqo Share</Text>
        </View>

        {isImage && imageUrl ? (
          <View style={styles.imageContainer}>
            <Image
              source={{ uri: imageUrl }}
              style={styles.sharedImage}
              contentFit="contain"
            />
          </View>
        ) : (
          <View style={styles.fileContainer}>
            <Feather name="file" size={64} color={Colors.primary} />
          </View>
        )}

        <View style={styles.infoCard}>
          <Text style={styles.fileName}>{displayImage?.originalName}</Text>
          <Text style={styles.fileDate}>Shared on {date}</Text>

          {displayImage?.viewLimit && (
            <View style={styles.viewInfo}>
              <Feather name="eye" size={14} color={Colors.textSecondary} />
              <Text style={styles.viewText}>
                {displayImage.viewCount} / {displayImage.viewLimit} views
              </Text>
            </View>
          )}

          {displayImage?.allowDownload && imageUrl && (
            <Pressable
              style={({ pressed }) => [
                styles.downloadButton,
                pressed && { opacity: 0.9 },
              ]}
              onPress={() => {
                if (Platform.OS === "web") {
                  const a = document.createElement("a");
                  a.href = imageUrl;
                  a.download = displayImage?.originalName || "download";
                  a.click();
                } else {
                  Linking.openURL(imageUrl);
                }
              }}
            >
              <Feather name="download" size={18} color="#fff" />
              <Text style={styles.downloadButtonText}>Download</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0F172A",
  },
  centerContent: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    color: "#94A3B8",
  },
  errorIcon: {
    marginBottom: 16,
  },
  errorTitle: {
    fontSize: 24,
    fontFamily: "Inter_700Bold",
    color: "#F8FAFC",
    marginBottom: 8,
  },
  errorMessage: {
    fontSize: 16,
    fontFamily: "Inter_400Regular",
    color: "#94A3B8",
    textAlign: "center",
  },
  lockIcon: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: Colors.primary + "20",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  passwordTitle: {
    fontSize: 24,
    fontFamily: "Inter_700Bold",
    color: "#F8FAFC",
    marginBottom: 8,
  },
  passwordSubtitle: {
    fontSize: 16,
    fontFamily: "Inter_400Regular",
    color: "#94A3B8",
    marginBottom: 24,
  },
  passwordForm: {
    width: "100%",
    maxWidth: 360,
    gap: 12,
  },
  passwordInput: {
    backgroundColor: "#1E293B",
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    fontFamily: "Inter_400Regular",
    color: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#334155",
  },
  passwordErrorText: {
    color: Colors.error,
    fontSize: 14,
    fontFamily: "Inter_500Medium",
  },
  unlockButton: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  unlockButtonText: {
    color: "#fff",
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    alignItems: "center",
  },
  brandHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 24,
  },
  brandText: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.primary,
  },
  imageContainer: {
    width: "100%",
    maxWidth: 700,
    aspectRatio: 1,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#1E293B",
    marginBottom: 20,
  },
  sharedImage: {
    width: "100%",
    height: "100%",
  },
  fileContainer: {
    width: 200,
    height: 200,
    borderRadius: 16,
    backgroundColor: "#1E293B",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  infoCard: {
    width: "100%",
    maxWidth: 700,
    backgroundColor: "#1E293B",
    borderRadius: 16,
    padding: 24,
    alignItems: "center",
    gap: 8,
  },
  fileName: {
    fontSize: 20,
    fontFamily: "Inter_600SemiBold",
    color: "#F8FAFC",
    textAlign: "center",
  },
  fileDate: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: "#94A3B8",
  },
  viewInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
  },
  viewText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: "#94A3B8",
  },
  downloadButton: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingHorizontal: 28,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
  },
  downloadButtonText: {
    color: "#fff",
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
  },
});
