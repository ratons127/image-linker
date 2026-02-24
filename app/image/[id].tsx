import { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  ActivityIndicator,
  ScrollView,
  Platform,
  Alert,
  Dimensions,
} from "react-native";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getApiUrl, apiRequest } from "@/lib/query-client";
import Colors from "@/constants/colors";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";

const SCREEN_WIDTH = Dimensions.get("window").width;

interface ImageDetail {
  id: string;
  filename: string;
  originalName: string;
  shareCode: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export default function ImageDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const webTopInset = Platform.OS === "web" ? 67 : 0;
  const [copied, setCopied] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const { data: image, isLoading } = useQuery<ImageDetail>({
    queryKey: [`/api/images/${id}`],
  });

  const baseUrl = getApiUrl();
  const imageUrl = image ? `${baseUrl}uploads/${image.filename}` : "";
  const shareLink = image ? `${baseUrl}share/${image.shareCode}` : "";

  async function copyLink() {
    await Clipboard.setStringAsync(shareLink);
    setCopied(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setTimeout(() => setCopied(false), 3000);
  }

  async function handleDelete() {
    const doDelete = async () => {
      setDeleting(true);
      try {
        await apiRequest("DELETE", `/api/images/${id}`);
        queryClient.invalidateQueries({ queryKey: ["/api/images"] });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        router.back();
      } catch (error) {
        Alert.alert("Error", "Failed to delete image");
      } finally {
        setDeleting(false);
      }
    };

    if (Platform.OS === "web") {
      if (confirm("Delete this image? This will also remove the share link.")) {
        doDelete();
      }
    } else {
      Alert.alert(
        "Delete Image",
        "This will also remove the share link. This action cannot be undone.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Delete", style: "destructive", onPress: doDelete },
        ]
      );
    }
  }

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  if (isLoading) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }

  if (!image) {
    return (
      <View style={[styles.container, styles.centered]}>
        <Text style={styles.errorText}>Image not found</Text>
        <Pressable onPress={() => router.back()}>
          <Text style={styles.linkText}>Go Back</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={[styles.topBar, { paddingTop: insets.top + webTopInset + 8 }]}>
        <Pressable
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.back();
          }}
          style={styles.backBtn}
        >
          <Feather name="arrow-left" size={22} color={Colors.text} />
        </Pressable>
        <Text style={styles.topBarTitle} numberOfLines={1}>
          {image.originalName}
        </Text>
        <Pressable onPress={handleDelete} style={styles.deleteBtn} disabled={deleting}>
          {deleting ? (
            <ActivityIndicator size="small" color={Colors.error} />
          ) : (
            <Feather name="trash-2" size={20} color={Colors.error} />
          )}
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.imageContainer}>
          <Image
            source={{ uri: imageUrl }}
            style={styles.fullImage}
            contentFit="contain"
            transition={300}
          />
        </View>

        <View style={styles.detailsSection}>
          <View style={styles.shareSection}>
            <Text style={styles.sectionTitle}>Share Link</Text>
            <View style={styles.linkBox}>
              <Feather name="link" size={16} color={Colors.primary} />
              <Text style={styles.linkBoxText} numberOfLines={1}>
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
                {copied ? "Copied!" : "Copy Share Link"}
              </Text>
            </Pressable>
          </View>

          <View style={styles.metaSection}>
            <Text style={styles.sectionTitle}>Details</Text>
            <View style={styles.metaRow}>
              <Feather name="file" size={16} color={Colors.textTertiary} />
              <Text style={styles.metaLabel}>Name</Text>
              <Text style={styles.metaValue} numberOfLines={1}>
                {image.originalName}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Feather name="image" size={16} color={Colors.textTertiary} />
              <Text style={styles.metaLabel}>Type</Text>
              <Text style={styles.metaValue}>{image.mimeType}</Text>
            </View>
            <View style={styles.metaRow}>
              <Feather name="hard-drive" size={16} color={Colors.textTertiary} />
              <Text style={styles.metaLabel}>Size</Text>
              <Text style={styles.metaValue}>{formatSize(image.size)}</Text>
            </View>
            <View style={styles.metaRow}>
              <Feather name="calendar" size={16} color={Colors.textTertiary} />
              <Text style={styles.metaLabel}>Uploaded</Text>
              <Text style={styles.metaValue}>{formatDate(image.createdAt)}</Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  centered: {
    justifyContent: "center",
    alignItems: "center",
    gap: 12,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
    gap: 12,
  },
  backBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  topBarTitle: {
    flex: 1,
    fontSize: 17,
    fontFamily: "Inter_600SemiBold",
    color: Colors.text,
  },
  deleteBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  imageContainer: {
    backgroundColor: "#0F172A",
    width: SCREEN_WIDTH,
  },
  fullImage: {
    width: SCREEN_WIDTH,
    height: SCREEN_WIDTH * 0.75,
  },
  detailsSection: {
    padding: 20,
    gap: 24,
  },
  shareSection: {
    gap: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.text,
    marginBottom: 4,
  },
  linkBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  linkBoxText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.textSecondary,
  },
  copyButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    padding: 16,
  },
  copiedButton: {
    backgroundColor: Colors.success + "15",
    borderWidth: 1.5,
    borderColor: Colors.success,
  },
  copyButtonText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  metaSection: {
    gap: 12,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
  metaLabel: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
    width: 72,
  },
  metaValue: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.text,
  },
  errorText: {
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
  },
  linkText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
});
