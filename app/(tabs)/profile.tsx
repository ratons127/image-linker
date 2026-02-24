import { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  Pressable,
  Platform,
  Alert,
  ScrollView,
  TextInput,
  ActivityIndicator,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { apiRequest } from "@/lib/query-client";
import Colors from "@/constants/colors";
import * as Haptics from "expo-haptics";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";

interface StorageData {
  storageUsed: number;
  storageLimit: number;
  uploadLimit: number;
  planTier: string;
  imageCount: number;
}

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const { contentMaxWidth, isWide } = useResponsiveLayout();
  const webTopInset = Platform.OS === "web" ? 67 : 0;

  const { data: storageData } = useQuery<StorageData>({
    queryKey: ["/api/user/storage"],
    enabled: !!user,
  });

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordError, setPasswordError] = useState("");

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const storageUsed = storageData?.storageUsed ?? 0;
  const storageLimit = storageData?.storageLimit ?? 1;
  const storagePercent = Math.min((storageUsed / storageLimit) * 100, 100);
  const imageCount = storageData?.imageCount ?? 0;
  const planTier = storageData?.planTier ?? "Free";

  const getBarColor = (percent: number) => {
    if (percent > 80) return Colors.error;
    if (percent >= 50) return "#EAB308";
    return Colors.success;
  };

  const barColor = getBarColor(storagePercent);

  async function handleLogout() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await logout();
    router.replace("/(auth)/login");
  }

  async function handleChangePassword() {
    setPasswordMessage("");
    setPasswordError("");

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError("All fields are required");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match");
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError("New password must be at least 6 characters");
      return;
    }

    setPasswordLoading(true);
    try {
      await apiRequest("PUT", "/api/user/change-password", {
        currentPassword,
        newPassword,
      });
      setPasswordMessage("Password changed successfully");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (e: any) {
      setPasswordError(e.message || "Failed to change password");
    } finally {
      setPasswordLoading(false);
    }
  }

  const initial = user?.username?.charAt(0).toUpperCase() ?? "?";

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + webTopInset + 12 },
        ]}
      >
        <View style={isWide ? { maxWidth: contentMaxWidth, alignSelf: 'center', width: '100%' } : undefined}>
          <Text style={styles.headerTitle}>Profile</Text>
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 100 },
          isWide && { maxWidth: contentMaxWidth, alignSelf: 'center', width: '100%' },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.profileCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
          <Text style={styles.username}>{user?.username}</Text>
          <Text style={styles.email}>{user?.email}</Text>
          <View style={[styles.planBadge, { backgroundColor: Colors.primary + "15" }]}>
            <Feather name="award" size={14} color={Colors.primary} />
            <Text style={styles.planBadgeText}>{planTier} Plan</Text>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <View style={styles.statIconCircle}>
              <Feather name="image" size={20} color={Colors.primary} />
            </View>
            <Text style={styles.statValue}>{imageCount}</Text>
            <Text style={styles.statLabel}>Images</Text>
          </View>
          <View style={styles.statCard}>
            <View style={[styles.statIconCircle, { backgroundColor: Colors.accent + "15" }]}>
              <Feather name="hard-drive" size={20} color={Colors.accent} />
            </View>
            <Text style={styles.statValue}>{formatSize(storageUsed)}</Text>
            <Text style={styles.statLabel}>Storage</Text>
          </View>
          <View style={styles.statCard}>
            <View style={[styles.statIconCircle, { backgroundColor: Colors.success + "15" }]}>
              <Feather name="upload" size={20} color={Colors.success} />
            </View>
            <Text style={styles.statValue}>{formatSize(storageData?.uploadLimit ?? 0)}</Text>
            <Text style={styles.statLabel}>Upload Limit</Text>
          </View>
        </View>

        <View style={styles.storageSection}>
          <View style={styles.storageSectionHeader}>
            <Text style={styles.sectionTitle}>Storage Usage</Text>
            <Text style={[styles.storagePercentText, { color: barColor }]}>
              {storagePercent.toFixed(0)}%
            </Text>
          </View>
          <View style={styles.storageBarBackground}>
            <View
              style={[
                styles.storageBarFill,
                {
                  width: `${storagePercent}%`,
                  backgroundColor: barColor,
                },
              ]}
            />
          </View>
          <Text style={styles.storageText}>
            {formatSize(storageUsed)} / {formatSize(storageLimit)} used
          </Text>
        </View>

        <View style={styles.passwordSection}>
          <Text style={styles.sectionTitle}>Change Password</Text>

          {passwordMessage ? (
            <View style={styles.successMsg}>
              <Feather name="check-circle" size={16} color={Colors.success} />
              <Text style={styles.successMsgText}>{passwordMessage}</Text>
            </View>
          ) : null}

          {passwordError ? (
            <View style={styles.errorMsg}>
              <Feather name="alert-circle" size={16} color={Colors.error} />
              <Text style={styles.errorMsgText}>{passwordError}</Text>
            </View>
          ) : null}

          <View style={styles.inputWrapper}>
            <Feather name="lock" size={18} color={Colors.textSecondary} style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="Current password"
              placeholderTextColor={Colors.textTertiary}
              secureTextEntry
              value={currentPassword}
              onChangeText={setCurrentPassword}
              autoCapitalize="none"
            />
          </View>

          <View style={styles.inputWrapper}>
            <Feather name="key" size={18} color={Colors.textSecondary} style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="New password"
              placeholderTextColor={Colors.textTertiary}
              secureTextEntry
              value={newPassword}
              onChangeText={setNewPassword}
              autoCapitalize="none"
            />
          </View>

          <View style={styles.inputWrapper}>
            <Feather name="check-square" size={18} color={Colors.textSecondary} style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="Confirm new password"
              placeholderTextColor={Colors.textTertiary}
              secureTextEntry
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              autoCapitalize="none"
            />
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.changePasswordButton,
              pressed && { opacity: 0.9, transform: [{ scale: 0.98 }] },
              passwordLoading && { opacity: 0.7 },
            ]}
            onPress={handleChangePassword}
            disabled={passwordLoading}
          >
            {passwordLoading ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Feather name="shield" size={18} color="#fff" />
                <Text style={styles.changePasswordText}>Update Password</Text>
              </>
            )}
          </Pressable>
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.logoutButton,
            pressed && { opacity: 0.9, transform: [{ scale: 0.98 }] },
          ]}
          onPress={handleLogout}
        >
          <Feather name="log-out" size={18} color={Colors.error} />
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </ScrollView>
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
  scrollView: {
    flex: 1,
  },
  content: {
    padding: 20,
    gap: 20,
  },
  profileCard: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 28,
    alignItems: "center",
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  avatarText: {
    fontSize: 32,
    fontFamily: "Inter_700Bold",
    color: "#fff",
  },
  username: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.text,
    marginBottom: 4,
  },
  email: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.textSecondary,
    marginBottom: 12,
  },
  planBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
  },
  planBadgeText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  statsRow: {
    flexDirection: "row",
    gap: 12,
  },
  statCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 16,
    alignItems: "center",
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  statIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.primaryLight + "15",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  statValue: {
    fontSize: 18,
    fontFamily: "Inter_700Bold",
    color: Colors.text,
    marginBottom: 2,
  },
  statLabel: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
  },
  storageSection: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  storageSectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: "Inter_700Bold",
    color: Colors.text,
  },
  storagePercentText: {
    fontSize: 14,
    fontFamily: "Inter_700Bold",
  },
  storageBarBackground: {
    height: 10,
    backgroundColor: Colors.borderLight,
    borderRadius: 5,
    overflow: "hidden",
    marginBottom: 8,
  },
  storageBarFill: {
    height: "100%",
    borderRadius: 5,
  },
  storageText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
  },
  passwordSection: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    gap: 12,
  },
  inputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.text,
  },
  changePasswordButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    padding: 17,
    marginTop: 4,
  },
  changePasswordText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  successMsg: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.success + "12",
    padding: 12,
    borderRadius: 10,
  },
  successMsgText: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.success,
    flex: 1,
  },
  errorMsg: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.error + "12",
    padding: 12,
    borderRadius: 10,
  },
  errorMsgText: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.error,
    flex: 1,
  },
  logoutButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.error + "10",
    borderRadius: 14,
    padding: 17,
    borderWidth: 1.5,
    borderColor: Colors.error + "20",
  },
  logoutText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.error,
  },
});
