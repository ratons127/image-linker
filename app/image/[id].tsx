import { useEffect, useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  ActivityIndicator,
  ScrollView,
  Platform,
  Alert,
  Share,
  Switch,
  TextInput,
} from "react-native";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { getApiUrl, getShareBaseUrl, apiRequest } from "@/lib/query-client";
import Colors from "@/constants/colors";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";

interface ImageDetail {
  id: string;
  filename: string;
  originalName: string;
  shareCode: string;
  mimeType: string;
  size: number;
  privacy: string;
  allowDownload: boolean;
  linkPassword: string | null;
  expiresAt: string | null;
  viewLimit: number | null;
  viewCount: number;
  isRevoked: boolean;
  createdAt: string;
}

interface AuditLogEntry {
  id: string;
  imageId: string;
  userId: string | null;
  action: string;
  ip: string | null;
  userAgent: string | null;
  details: string | null;
  createdAt: string;
}

export default function ImageDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { screenWidth, contentMaxWidth, isWide } = useResponsiveLayout();
  const queryClient = useQueryClient();
  const webTopInset = Platform.OS === "web" ? 67 : 0;
  const [copied, setCopied] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [privacy, setPrivacy] = useState("public");
  const [allowDownload, setAllowDownload] = useState(true);
  const [linkPassword, setLinkPassword] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [viewLimitInput, setViewLimitInput] = useState("");
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [auditExpanded, setAuditExpanded] = useState(false);

  const { data: image, isLoading } = useQuery<ImageDetail>({
    queryKey: [`/api/images/${id}`],
  });

  const { data: auditLogs } = useQuery<AuditLogEntry[]>({
    queryKey: [`/api/images/${id}/audit-logs`],
    enabled: auditExpanded,
  });

  useEffect(() => {
    setSettingsLoaded(false);
    setAuditExpanded(false);
  }, [id]);

  useEffect(() => {
    if (!image || settingsLoaded) return;

    setPrivacy(image.privacy);
    setAllowDownload(image.allowDownload);
    setLinkPassword("");
    setExpiresAt(image.expiresAt ?? "");
    setViewLimitInput(image.viewLimit != null ? String(image.viewLimit) : "");
    setSettingsLoaded(true);
  }, [image, settingsLoaded]);

  const baseUrl = getApiUrl();
  const shareBase = getShareBaseUrl();
  const imageUrl = image ? `${baseUrl}uploads/${image.filename}` : "";
  const shareLink = image ? `${shareBase}share/${image.shareCode}` : "";

  const settingsMutation = useMutation({
    mutationFn: async (settings: Record<string, unknown>) => {
      await apiRequest("PUT", `/api/images/${id}/settings`, settings);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/images/${id}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/images"] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert("Success", "Settings saved");
    },
    onError: () => {
      Alert.alert("Error", "Failed to save settings");
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", `/api/images/${id}/revoke`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/images/${id}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/images"] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    },
    onError: () => {
      Alert.alert("Error", "Failed to revoke link");
    },
  });

  const regenerateMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", `/api/images/${id}/regenerate-link`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/images/${id}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/images"] });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSettingsLoaded(false);
    },
    onError: () => {
      Alert.alert("Error", "Failed to regenerate link");
    },
  });

  async function copyLink() {
    await Clipboard.setStringAsync(shareLink);
    setCopied(true);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setTimeout(() => setCopied(false), 3000);
  }

  async function handleShare() {
    try {
      await Share.share({
        message: shareLink,
        url: shareLink,
      });
    } catch (_e) {}
  }

  function handleSaveSettings() {
    const settings: Record<string, unknown> = {
      privacy,
      allowDownload,
      linkPassword: linkPassword || null,
      expiresAt: expiresAt || null,
      viewLimit: viewLimitInput ? parseInt(viewLimitInput, 10) : null,
    };
    settingsMutation.mutate(settings);
  }

  async function handleDelete() {
    const doDelete = async () => {
      setDeleting(true);
      try {
        await apiRequest("DELETE", `/api/images/${id}`);
        queryClient.invalidateQueries({ queryKey: ["/api/images"] });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        router.back();
      } catch (_error) {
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

  const maskIp = (ip: string | null) => {
    if (!ip) return "Unknown";
    const parts = ip.split(".");
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.***.***`;
    }
    return ip.substring(0, Math.min(ip.length, 8)) + "***";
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

  const privacyOptions = ["public", "unlisted", "private"] as const;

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
        <View style={[styles.imageContainer, { width: screenWidth }]}>
          <Image
            source={{ uri: imageUrl }}
            style={{ width: screenWidth, height: screenWidth * 0.75 }}
            contentFit="contain"
            transition={300}
          />
        </View>

        <View style={[styles.detailsSection, isWide && { maxWidth: contentMaxWidth, alignSelf: 'center' as const, width: '100%' }]}>
          {/* Share Link Section */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Share Link</Text>
            <View style={styles.linkBox}>
              <Feather name="link" size={16} color={Colors.primary} />
              <Text style={styles.linkBoxText} numberOfLines={1}>
                {shareLink}
              </Text>
            </View>
            <View style={styles.shareButtons}>
              <Pressable
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.copyBtn,
                  copied && styles.copiedButton,
                  pressed && { opacity: 0.9 },
                ]}
                onPress={copyLink}
              >
                <Feather
                  name={copied ? "check" : "copy"}
                  size={16}
                  color={copied ? Colors.success : "#fff"}
                />
                <Text style={[styles.actionButtonText, copied && { color: Colors.success }]}>
                  {copied ? "Copied!" : "Copy"}
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.shareBtn,
                  pressed && { opacity: 0.9 },
                ]}
                onPress={handleShare}
              >
                <Feather name="share" size={16} color="#fff" />
                <Text style={styles.actionButtonText}>Share</Text>
              </Pressable>
            </View>
          </View>

          {/* Privacy Settings Section */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Privacy Settings</Text>

            <Text style={styles.fieldLabel}>Privacy</Text>
            <View style={styles.chipRow}>
              {privacyOptions.map((opt) => (
                <Pressable
                  key={opt}
                  style={[styles.chip, privacy === opt && styles.chipActive]}
                  onPress={() => setPrivacy(opt)}
                >
                  <Text style={[styles.chipText, privacy === opt && styles.chipTextActive]}>
                    {opt.charAt(0).toUpperCase() + opt.slice(1)}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.toggleRow}>
              <Text style={styles.fieldLabel}>Allow Downloads</Text>
              <Switch
                value={allowDownload}
                onValueChange={setAllowDownload}
                trackColor={{ false: Colors.border, true: Colors.primary }}
                thumbColor="#fff"
              />
            </View>

            <Text style={styles.fieldLabel}>Password Protection</Text>
            <TextInput
              style={styles.textInput}
              placeholder="Set password (leave empty to remove)"
              placeholderTextColor={Colors.textTertiary}
              value={linkPassword}
              onChangeText={setLinkPassword}
              secureTextEntry
              autoCapitalize="none"
            />
            {image.linkPassword && (
              <Text style={styles.hintText}>Password is currently set</Text>
            )}

            <Text style={styles.fieldLabel}>Expiring Link (ISO date)</Text>
            <TextInput
              style={styles.textInput}
              placeholder="e.g. 2025-12-31T23:59:59Z"
              placeholderTextColor={Colors.textTertiary}
              value={expiresAt}
              onChangeText={setExpiresAt}
              autoCapitalize="none"
            />

            <Text style={styles.fieldLabel}>View Limit</Text>
            <TextInput
              style={styles.textInput}
              placeholder="Max views (empty = unlimited)"
              placeholderTextColor={Colors.textTertiary}
              value={viewLimitInput}
              onChangeText={setViewLimitInput}
              keyboardType="number-pad"
            />

            <Pressable
              style={({ pressed }) => [
                styles.saveButton,
                pressed && { opacity: 0.9 },
                settingsMutation.isPending && { opacity: 0.7 },
              ]}
              onPress={handleSaveSettings}
              disabled={settingsMutation.isPending}
            >
              {settingsMutation.isPending ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Feather name="save" size={16} color="#fff" />
                  <Text style={styles.saveButtonText}>Save Settings</Text>
                </>
              )}
            </Pressable>
          </View>

          {/* Link Management Section */}
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Link Management</Text>

            <View style={styles.statsGrid}>
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{image.viewCount}</Text>
                <Text style={styles.statLabel}>Views</Text>
              </View>
              <View style={styles.statItem}>
                <Text style={styles.statValue}>
                  {image.viewLimit != null ? image.viewLimit : "\u221E"}
                </Text>
                <Text style={styles.statLabel}>Limit</Text>
              </View>
            </View>

            {image.expiresAt && (
              <View style={styles.infoRow}>
                <Feather name="clock" size={14} color={Colors.textSecondary} />
                <Text style={styles.infoText}>Expires: {formatDate(image.expiresAt)}</Text>
              </View>
            )}

            {image.isRevoked && (
              <View style={[styles.infoRow, styles.revokedBadge]}>
                <Feather name="slash" size={14} color={Colors.error} />
                <Text style={[styles.infoText, { color: Colors.error }]}>Link is revoked</Text>
              </View>
            )}

            <View style={styles.linkActions}>
              <Pressable
                style={({ pressed }) => [
                  styles.dangerButton,
                  pressed && { opacity: 0.9 },
                  revokeMutation.isPending && { opacity: 0.7 },
                ]}
                onPress={() => revokeMutation.mutate()}
                disabled={revokeMutation.isPending}
              >
                {revokeMutation.isPending ? (
                  <ActivityIndicator size="small" color={Colors.error} />
                ) : (
                  <>
                    <Feather name="slash" size={16} color={Colors.error} />
                    <Text style={styles.dangerButtonText}>Revoke Link</Text>
                  </>
                )}
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.outlineButton,
                  pressed && { opacity: 0.9 },
                  regenerateMutation.isPending && { opacity: 0.7 },
                ]}
                onPress={() => regenerateMutation.mutate()}
                disabled={regenerateMutation.isPending}
              >
                {regenerateMutation.isPending ? (
                  <ActivityIndicator size="small" color={Colors.primary} />
                ) : (
                  <>
                    <Feather name="refresh-cw" size={16} color={Colors.primary} />
                    <Text style={styles.outlineButtonText}>Regenerate Link</Text>
                  </>
                )}
              </Pressable>
            </View>
          </View>

          {/* Audit Log Section */}
          <View style={styles.sectionCard}>
            <Pressable
              style={styles.auditHeader}
              onPress={() => setAuditExpanded(!auditExpanded)}
            >
              <Text style={styles.sectionTitle}>Audit Log</Text>
              <Feather
                name={auditExpanded ? "chevron-up" : "chevron-down"}
                size={20}
                color={Colors.textSecondary}
              />
            </Pressable>

            {auditExpanded && (
              <View style={styles.auditContent}>
                {!auditLogs ? (
                  <ActivityIndicator size="small" color={Colors.primary} />
                ) : auditLogs.length === 0 ? (
                  <Text style={styles.emptyText}>No audit logs yet</Text>
                ) : (
                  auditLogs.map((log) => (
                    <View key={log.id} style={styles.auditRow}>
                      <View style={styles.auditIcon}>
                        <Feather name="eye" size={14} color={Colors.textTertiary} />
                      </View>
                      <View style={styles.auditInfo}>
                        <Text style={styles.auditAction}>{log.action}</Text>
                        <Text style={styles.auditMeta}>
                          {maskIp(log.ip)} &middot; {formatDate(log.createdAt)}
                        </Text>
                      </View>
                    </View>
                  ))
                )}
              </View>
            )}
          </View>

          {/* Details Section */}
          <View style={styles.sectionCard}>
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
    backgroundColor: "#F8FAFB",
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
    backgroundColor: "#FFFFFF",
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
  },
  fullImage: {
  },
  detailsSection: {
    padding: 16,
    gap: 16,
  },
  sectionCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  sectionTitle: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.text,
  },
  linkBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  linkBoxText: {
    flex: 1,
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.textSecondary,
  },
  shareButtons: {
    flexDirection: "row",
    gap: 10,
  },
  actionButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    padding: 14,
  },
  copyBtn: {
    backgroundColor: "#0D9488",
  },
  shareBtn: {
    backgroundColor: "#0F766E",
  },
  copiedButton: {
    backgroundColor: "#22C55E" + "15",
    borderWidth: 1.5,
    borderColor: "#22C55E",
  },
  actionButtonText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  fieldLabel: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
    marginTop: 4,
  },
  chipRow: {
    flexDirection: "row",
    gap: 8,
  },
  chip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: "center",
    backgroundColor: Colors.surfaceAlt,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  chipActive: {
    backgroundColor: "#0D9488" + "15",
    borderColor: "#0D9488",
  },
  chipText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
  },
  chipTextActive: {
    color: "#0D9488",
    fontFamily: "Inter_600SemiBold",
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
  },
  textInput: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.text,
    backgroundColor: Colors.surfaceAlt,
  },
  hintText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: "#22C55E",
    marginTop: -4,
  },
  saveButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#0D9488",
    borderRadius: 12,
    padding: 14,
    marginTop: 4,
  },
  saveButtonText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  statsGrid: {
    flexDirection: "row",
    gap: 12,
  },
  statItem: {
    flex: 1,
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 10,
    padding: 14,
    alignItems: "center",
    gap: 4,
  },
  statValue: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.text,
  },
  statLabel: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  revokedBadge: {
    backgroundColor: "#EF4444" + "10",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  infoText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.textSecondary,
  },
  linkActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
  dangerButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1.5,
    borderColor: "#EF4444",
    backgroundColor: "#EF4444" + "08",
  },
  dangerButtonText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: "#EF4444",
  },
  outlineButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1.5,
    borderColor: "#0D9488",
    backgroundColor: "#0D9488" + "08",
  },
  outlineButtonText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: "#0D9488",
  },
  auditHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  auditContent: {
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.textTertiary,
    textAlign: "center",
    paddingVertical: 12,
  },
  auditRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  auditIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  auditInfo: {
    flex: 1,
    gap: 2,
  },
  auditAction: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.text,
  },
  auditMeta: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.textTertiary,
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
    color: "#0D9488",
  },
});
