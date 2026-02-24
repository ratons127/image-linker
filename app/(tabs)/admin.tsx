import {
  StyleSheet,
  Text,
  View,
  Pressable,
  Platform,
  Alert,
  FlatList,
  TextInput,
  Modal,
  ScrollView,
  ActivityIndicator,
  Image,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { apiRequest, getApiUrl } from "@/lib/query-client";
import Colors from "@/constants/colors";
import * as Haptics from "expo-haptics";
import { useState, useEffect } from "react";
import { useBranding } from "@/contexts/BrandingContext";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";

interface AdminUser {
  id: string;
  username: string;
  email: string;
  isAdmin: boolean;
  isBlocked: boolean;
  createdAt: string;
  imageCount: number;
  storageUsed: number;
  storageLimit: number;
  uploadLimit: number;
  planTier: string;
}

interface AdminStats {
  totalUsers: number;
  totalImages: number;
  totalStorage: number;
  totalViews: number;
  blockedUsers: number;
  adminUsers: number;
  recentLogs: AuditLog[];
}

interface AdminImage {
  id: string;
  filename: string;
  originalName: string;
  mimetype: string;
  size: number;
  views: number;
  userId: string;
  username: string;
  createdAt: string;
  url: string;
}

interface AuditLog {
  id: string;
  action: string;
  userId?: string;
  username?: string;
  ip?: string;
  details?: string;
  createdAt: string;
}

type AdminTab = "Users" | "Content" | "Logs" | "Settings";
type PlanTier = "free" | "pro" | "enterprise";

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

export default function AdminScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const webTopInset = Platform.OS === "web" ? 67 : 0;
  const { contentMaxWidth, isWide } = useResponsiveLayout();
  const wideStyle = isWide ? { maxWidth: contentMaxWidth, alignSelf: 'center' as const, width: '100%' as const } : undefined;

  const [activeTab, setActiveTab] = useState<AdminTab>("Users");
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [formUsername, setFormUsername] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formStorageLimit, setFormStorageLimit] = useState("");
  const [formUploadLimit, setFormUploadLimit] = useState("");
  const [formPlanTier, setFormPlanTier] = useState<PlanTier>("free");
  const [formError, setFormError] = useState("");

  const { branding, refetch: refetchBranding } = useBranding();
  const [brandAppName, setBrandAppName] = useState("");
  const [brandPrimaryColor, setBrandPrimaryColor] = useState("");
  const [brandAccentColor, setBrandAccentColor] = useState("");
  const [brandFontFamily, setBrandFontFamily] = useState("");
  const [brandLogoUrl, setBrandLogoUrl] = useState("");
  const [brandSaving, setBrandSaving] = useState(false);
  const [brandSuccess, setBrandSuccess] = useState(false);

  useEffect(() => {
    setBrandAppName(branding.appName);
    setBrandPrimaryColor(branding.primaryColor);
    setBrandAccentColor(branding.accentColor);
    setBrandFontFamily(branding.fontFamily);
    setBrandLogoUrl(branding.logoUrl);
  }, [branding]);

  const { data: stats } = useQuery<AdminStats>({
    queryKey: ["/api/admin/stats"],
    enabled: !!user?.isAdmin,
  });

  const { data: users, isLoading } = useQuery<AdminUser[]>({
    queryKey: ["/api/admin/users"],
    enabled: !!user?.isAdmin,
  });

  const { data: images, isLoading: imagesLoading } = useQuery<AdminImage[]>({
    queryKey: ["/api/admin/images"],
    enabled: !!user?.isAdmin && activeTab === "Content",
  });

  const { data: auditLogs, isLoading: logsLoading } = useQuery<AuditLog[]>({
    queryKey: ["/api/admin/audit-logs"],
    enabled: !!user?.isAdmin && activeTab === "Logs",
  });

  const addUserMutation = useMutation({
    mutationFn: async (data: { username: string; email: string; password: string }) => {
      const res = await apiRequest("POST", "/api/admin/users", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
      setShowAddModal(false);
      resetForm();
    },
    onError: (err: Error) => setFormError(err.message),
  });

  const editUserMutation = useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: {
        username?: string;
        email?: string;
        storageLimit?: number;
        uploadLimit?: number;
        planTier?: string;
      };
    }) => {
      const res = await apiRequest("PUT", `/api/admin/users/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
      setShowEditModal(false);
      setEditingUser(null);
      resetForm();
    },
    onError: (err: Error) => setFormError(err.message),
  });

  const deleteUserMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/admin/users/${id}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
    },
    onError: (err: Error) => {
      const msg = err.message.includes(":") ? err.message.split(":").slice(1).join(":").trim() : err.message;
      try {
        const parsed = JSON.parse(msg);
        showAlert("Error", parsed.message || "Failed to delete user");
      } catch {
        showAlert("Error", msg || "Failed to delete user");
      }
    },
  });

  const blockMutation = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "block" | "unblock" }) => {
      const res = await apiRequest("POST", `/api/admin/users/${id}/${action}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
    },
    onError: (err: Error) => {
      const msg = err.message.includes(":") ? err.message.split(":").slice(1).join(":").trim() : err.message;
      try {
        const parsed = JSON.parse(msg);
        showAlert("Error", parsed.message || "Action failed");
      } catch {
        showAlert("Error", msg || "Action failed");
      }
    },
  });

  const deleteImageMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/admin/images/${id}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/images"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/stats"] });
    },
    onError: (err: Error) => {
      const msg = err.message.includes(":") ? err.message.split(":").slice(1).join(":").trim() : err.message;
      showAlert("Error", msg || "Failed to delete image");
    },
  });

  function resetForm() {
    setFormUsername("");
    setFormEmail("");
    setFormPassword("");
    setFormStorageLimit("");
    setFormUploadLimit("");
    setFormPlanTier("free");
    setFormError("");
  }

  function showAlert(title: string, message: string) {
    if (Platform.OS === "web") {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  }

  function handleAdd() {
    resetForm();
    setShowAddModal(true);
  }

  function handleEdit(u: AdminUser) {
    setEditingUser(u);
    setFormUsername(u.username);
    setFormEmail(u.email);
    setFormStorageLimit(String(Math.round(u.storageLimit / (1024 * 1024))));
    setFormUploadLimit(String(Math.round(u.uploadLimit / (1024 * 1024))));
    setFormPlanTier((u.planTier || "free") as PlanTier);
    setFormError("");
    setShowEditModal(true);
  }

  function handleDelete(u: AdminUser) {
    const doDelete = () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      deleteUserMutation.mutate(u.id);
    };

    if (Platform.OS === "web") {
      if (window.confirm(`Delete user "${u.username}"? This will also remove all their images.`)) {
        doDelete();
      }
    } else {
      Alert.alert(
        "Delete User",
        `Delete "${u.username}"? This will also remove all their images.`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Delete", style: "destructive", onPress: doDelete },
        ]
      );
    }
  }

  function handleBlock(u: AdminUser) {
    const action = u.isBlocked ? "unblock" : "block";
    const doAction = () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      blockMutation.mutate({ id: u.id, action });
    };

    if (Platform.OS === "web") {
      if (window.confirm(`${u.isBlocked ? "Unblock" : "Block"} user "${u.username}"?`)) {
        doAction();
      }
    } else {
      Alert.alert(
        `${u.isBlocked ? "Unblock" : "Block"} User`,
        `${u.isBlocked ? "Unblock" : "Block"} "${u.username}"?`,
        [
          { text: "Cancel", style: "cancel" },
          { text: u.isBlocked ? "Unblock" : "Block", onPress: doAction },
        ]
      );
    }
  }

  function handleDeleteImage(img: AdminImage) {
    const doDelete = () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      deleteImageMutation.mutate(img.id);
    };

    if (Platform.OS === "web") {
      if (window.confirm(`Delete image "${img.originalName || img.filename}"?`)) {
        doDelete();
      }
    } else {
      Alert.alert(
        "Delete Image",
        `Delete "${img.originalName || img.filename}"?`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Delete", style: "destructive", onPress: doDelete },
        ]
      );
    }
  }

  function submitAdd() {
    setFormError("");
    if (!formUsername.trim() || !formEmail.trim() || !formPassword.trim()) {
      setFormError("All fields are required");
      return;
    }
    if (formPassword.length < 6) {
      setFormError("Password must be at least 6 characters");
      return;
    }
    addUserMutation.mutate({
      username: formUsername.trim(),
      email: formEmail.trim(),
      password: formPassword,
    });
  }

  function submitEdit() {
    setFormError("");
    if (!formUsername.trim() || !formEmail.trim()) {
      setFormError("Username and email are required");
      return;
    }
    if (!editingUser) return;

    const storageLimitMB = parseInt(formStorageLimit, 10);
    const uploadLimitMB = parseInt(formUploadLimit, 10);

    if (isNaN(storageLimitMB) || storageLimitMB <= 0) {
      setFormError("Storage limit must be a positive number");
      return;
    }
    if (isNaN(uploadLimitMB) || uploadLimitMB <= 0) {
      setFormError("Upload limit must be a positive number");
      return;
    }

    editUserMutation.mutate({
      id: editingUser.id,
      data: {
        username: formUsername.trim(),
        email: formEmail.trim(),
        storageLimit: storageLimitMB * 1024 * 1024,
        uploadLimit: uploadLimitMB * 1024 * 1024,
        planTier: formPlanTier,
      },
    });
  }

  async function saveBrandingSettings() {
    setBrandSaving(true);
    setBrandSuccess(false);
    try {
      await apiRequest("PUT", "/api/admin/settings", {
        settings: {
          appName: brandAppName,
          primaryColor: brandPrimaryColor,
          accentColor: brandAccentColor,
          fontFamily: brandFontFamily,
          logoUrl: brandLogoUrl,
        },
      });
      await refetchBranding();
      setBrandSuccess(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setTimeout(() => setBrandSuccess(false), 3000);
    } catch (e: any) {
      showAlert("Error", e.message || "Failed to save settings");
    } finally {
      setBrandSaving(false);
    }
  }

  if (!user?.isAdmin) {
    return (
      <View style={[styles.container, { justifyContent: "center", alignItems: "center" }]}>
        <Feather name="lock" size={48} color={Colors.textTertiary} />
        <Text style={[styles.emptyText, { marginTop: 16 }]}>Admin access required</Text>
      </View>
    );
  }

  const planColors: Record<string, string> = {
    free: Colors.textSecondary,
    pro: "#8B5CF6",
    enterprise: "#F59E0B",
  };

  function getPlanColor(tier: string): string {
    return planColors[tier] || Colors.textSecondary;
  }

  function renderUserCard({ item: u }: { item: AdminUser }) {
    const isSelf = u.id === user?.id;
    const initial = u.username.charAt(0).toUpperCase();
    const dateStr = new Date(u.createdAt).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const storagePercent = u.storageLimit > 0 ? Math.min((u.storageUsed / u.storageLimit) * 100, 100) : 0;
    const tierLabel = (u.planTier || "free").charAt(0).toUpperCase() + (u.planTier || "free").slice(1);

    return (
      <View style={[styles.userCard, u.isBlocked && styles.userCardBlocked]} testID={`user-card-${u.username}`}>
        <View style={styles.userCardTop}>
          <View style={[styles.userAvatar, u.isBlocked && styles.userAvatarBlocked, u.isAdmin && styles.userAvatarAdmin]}>
            <Text style={styles.userAvatarText}>{initial}</Text>
          </View>
          <View style={styles.userInfo}>
            <View style={styles.userNameRow}>
              <Text style={[styles.userName, u.isBlocked && styles.userNameBlocked]} numberOfLines={1}>
                {u.username}
              </Text>
              {u.isAdmin && (
                <View style={styles.adminBadge}>
                  <Text style={styles.adminBadgeText}>Admin</Text>
                </View>
              )}
              {u.isBlocked && (
                <View style={styles.blockedBadge}>
                  <Text style={styles.blockedBadgeText}>Blocked</Text>
                </View>
              )}
              <View style={[styles.planBadge, { backgroundColor: getPlanColor(u.planTier || "free") + "20" }]}>
                <Text style={[styles.planBadgeText, { color: getPlanColor(u.planTier || "free") }]}>{tierLabel}</Text>
              </View>
            </View>
            <Text style={styles.userEmail} numberOfLines={1}>{u.email}</Text>
            <View style={styles.userMeta}>
              <Feather name="image" size={12} color={Colors.textTertiary} />
              <Text style={styles.userMetaText}>{u.imageCount} images</Text>
              <Text style={styles.userMetaDot}>·</Text>
              <Text style={styles.userMetaText}>{dateStr}</Text>
            </View>
          </View>
        </View>

        <View style={styles.storageRow}>
          <View style={styles.storageInfo}>
            <Feather name="hard-drive" size={12} color={Colors.textTertiary} />
            <Text style={styles.storageText}>
              {formatBytes(u.storageUsed)} / {formatBytes(u.storageLimit)}
            </Text>
          </View>
          <View style={styles.storageBarBg}>
            <View
              style={[
                styles.storageBarFill,
                {
                  width: `${storagePercent}%` as any,
                  backgroundColor: storagePercent > 90 ? Colors.error : storagePercent > 70 ? "#F59E0B" : Colors.primary,
                },
              ]}
            />
          </View>
        </View>

        {!isSelf && (
          <View style={styles.userActions}>
            <Pressable
              style={({ pressed }) => [styles.actionBtn, styles.editBtn, pressed && { opacity: 0.7 }]}
              onPress={() => handleEdit(u)}
              testID={`edit-${u.username}`}
            >
              <Feather name="edit-2" size={14} color={Colors.primary} />
              <Text style={[styles.actionBtnText, { color: Colors.primary }]}>Edit</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.actionBtn,
                u.isBlocked ? styles.unblockBtn : styles.blockBtn,
                pressed && { opacity: 0.7 },
              ]}
              onPress={() => handleBlock(u)}
              testID={`block-${u.username}`}
            >
              <Feather name={u.isBlocked ? "unlock" : "lock"} size={14} color={u.isBlocked ? Colors.success : "#F59E0B"} />
              <Text style={[styles.actionBtnText, { color: u.isBlocked ? Colors.success : "#F59E0B" }]}>
                {u.isBlocked ? "Unblock" : "Block"}
              </Text>
            </Pressable>

            {!u.isAdmin && (
              <Pressable
                style={({ pressed }) => [styles.actionBtn, styles.deleteBtn, pressed && { opacity: 0.7 }]}
                onPress={() => handleDelete(u)}
                testID={`delete-${u.username}`}
              >
                <Feather name="trash-2" size={14} color={Colors.error} />
                <Text style={[styles.actionBtnText, { color: Colors.error }]}>Delete</Text>
              </Pressable>
            )}
          </View>
        )}
        {isSelf && (
          <View style={styles.selfIndicator}>
            <Feather name="user" size={12} color={Colors.textTertiary} />
            <Text style={styles.selfText}>You</Text>
          </View>
        )}
      </View>
    );
  }

  function renderImageCard({ item: img }: { item: AdminImage }) {
    const baseUrl = getApiUrl();
    const imageUrl = img.url?.startsWith("http") ? img.url : `${baseUrl}${img.url?.startsWith("/") ? img.url.slice(1) : img.url}`;
    const dateStr = new Date(img.createdAt).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });

    return (
      <View style={styles.imageCard}>
        <Image source={{ uri: imageUrl }} style={styles.imageThumbnail} resizeMode="cover" />
        <View style={styles.imageInfo}>
          <Text style={styles.imageTitle} numberOfLines={1}>{img.originalName || img.filename}</Text>
          <Text style={styles.imageSubtext}>by {img.username || "Unknown"}</Text>
          <View style={styles.imageMetaRow}>
            <View style={styles.imageStat}>
              <Feather name="eye" size={11} color={Colors.textTertiary} />
              <Text style={styles.imageStatText}>{img.views ?? 0}</Text>
            </View>
            <View style={styles.imageStat}>
              <Feather name="hard-drive" size={11} color={Colors.textTertiary} />
              <Text style={styles.imageStatText}>{formatBytes(img.size || 0)}</Text>
            </View>
            <Text style={styles.imageStatText}>{dateStr}</Text>
          </View>
        </View>
        <Pressable
          style={({ pressed }) => [styles.imageDeleteBtn, pressed && { opacity: 0.7 }]}
          onPress={() => handleDeleteImage(img)}
        >
          <Feather name="trash-2" size={16} color={Colors.error} />
        </Pressable>
      </View>
    );
  }

  function renderLogItem({ item: log }: { item: AuditLog }) {
    const dateStr = new Date(log.createdAt).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const actionIcons: Record<string, string> = {
      login: "log-in",
      logout: "log-out",
      register: "user-plus",
      upload: "upload",
      delete: "trash-2",
      block: "lock",
      unblock: "unlock",
      edit: "edit-2",
    };

    const actionKey = Object.keys(actionIcons).find((k) => log.action.toLowerCase().includes(k));
    const iconName = actionKey ? actionIcons[actionKey] : "activity";

    return (
      <View style={styles.logItem}>
        <View style={styles.logIconWrap}>
          <Feather name={iconName as any} size={14} color={Colors.primary} />
        </View>
        <View style={styles.logContent}>
          <Text style={styles.logAction}>{log.action}</Text>
          <View style={styles.logMetaRow}>
            {log.username ? (
              <>
                <Feather name="user" size={11} color={Colors.textTertiary} />
                <Text style={styles.logMetaText}>{log.username}</Text>
              </>
            ) : null}
            {log.ip ? (
              <>
                <Feather name="globe" size={11} color={Colors.textTertiary} />
                <Text style={styles.logMetaText}>{log.ip}</Text>
              </>
            ) : null}
          </View>
          {log.details ? <Text style={styles.logDetails} numberOfLines={2}>{log.details}</Text> : null}
        </View>
        <Text style={styles.logTime}>{dateStr}</Text>
      </View>
    );
  }

  const tabs: AdminTab[] = ["Users", "Content", "Logs", "Settings"];

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + webTopInset + 12 }]}>
        <View style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%' }, wideStyle]}>
          <Text style={styles.headerTitle}>Admin Panel</Text>
          {activeTab === "Users" && (
            <Pressable
              style={({ pressed }) => [styles.addButton, pressed && { opacity: 0.8, transform: [{ scale: 0.95 }] }]}
              onPress={handleAdd}
              testID="add-user-button"
            >
              <Feather name="user-plus" size={18} color="#fff" />
              <Text style={styles.addButtonText}>Add User</Text>
            </Pressable>
          )}
        </View>
      </View>

      <View style={styles.statsDashboard}>
        <View style={[styles.statsGrid, wideStyle]}>
          <View style={styles.dashStatCard}>
            <View style={[styles.dashStatIcon, { backgroundColor: Colors.primary + "15" }]}>
              <Feather name="users" size={18} color={Colors.primary} />
            </View>
            <Text style={styles.dashStatNum}>{stats?.totalUsers ?? users?.length ?? 0}</Text>
            <Text style={styles.dashStatLbl}>Users</Text>
          </View>
          <View style={styles.dashStatCard}>
            <View style={[styles.dashStatIcon, { backgroundColor: "#8B5CF6" + "15" }]}>
              <Feather name="image" size={18} color="#8B5CF6" />
            </View>
            <Text style={styles.dashStatNum}>{stats?.totalImages ?? 0}</Text>
            <Text style={styles.dashStatLbl}>Files</Text>
          </View>
          <View style={styles.dashStatCard}>
            <View style={[styles.dashStatIcon, { backgroundColor: "#F59E0B" + "15" }]}>
              <Feather name="hard-drive" size={18} color="#F59E0B" />
            </View>
            <Text style={styles.dashStatNum}>{formatBytes(stats?.totalStorage ?? 0)}</Text>
            <Text style={styles.dashStatLbl}>Storage</Text>
          </View>
          <View style={styles.dashStatCard}>
            <View style={[styles.dashStatIcon, { backgroundColor: Colors.success + "15" }]}>
              <Feather name="eye" size={18} color={Colors.success} />
            </View>
            <Text style={styles.dashStatNum}>{stats?.totalViews ?? 0}</Text>
            <Text style={styles.dashStatLbl}>Views</Text>
          </View>
        </View>
      </View>

      <View style={styles.tabBar}>
        <View style={[{ flexDirection: 'row', width: '100%' }, wideStyle]}>
        {tabs.map((tab) => (
          <Pressable
            key={tab}
            style={[styles.tabItem, activeTab === tab && styles.tabItemActive]}
            onPress={() => setActiveTab(tab)}
          >
            <Feather
              name={tab === "Users" ? "users" : tab === "Content" ? "grid" : tab === "Logs" ? "file-text" : "sliders"}
              size={16}
              color={activeTab === tab ? Colors.primary : Colors.textTertiary}
            />
            <Text style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>{tab}</Text>
          </Pressable>
        ))}
        </View>
      </View>

      {activeTab === "Users" && (
        <>
          {isLoading ? (
            <View style={styles.centered}>
              <ActivityIndicator size="large" color={Colors.primary} />
            </View>
          ) : !users || users.length === 0 ? (
            <View style={styles.centered}>
              <Feather name="users" size={48} color={Colors.textTertiary} />
              <Text style={styles.emptyText}>No users found</Text>
            </View>
          ) : (
            <FlatList
              data={users}
              keyExtractor={(item) => item.id}
              renderItem={renderUserCard}
              contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 100 }, wideStyle]}
              scrollEnabled={!!users && users.length > 0}
              showsVerticalScrollIndicator={false}
            />
          )}
        </>
      )}

      {activeTab === "Content" && (
        <>
          {imagesLoading ? (
            <View style={styles.centered}>
              <ActivityIndicator size="large" color={Colors.primary} />
            </View>
          ) : !images || images.length === 0 ? (
            <View style={styles.centered}>
              <Feather name="image" size={48} color={Colors.textTertiary} />
              <Text style={styles.emptyText}>No images found</Text>
            </View>
          ) : (
            <FlatList
              data={images}
              keyExtractor={(item) => item.id}
              renderItem={renderImageCard}
              contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 100 }, wideStyle]}
              scrollEnabled={!!images && images.length > 0}
              showsVerticalScrollIndicator={false}
            />
          )}
        </>
      )}

      {activeTab === "Logs" && (
        <>
          {logsLoading ? (
            <View style={styles.centered}>
              <ActivityIndicator size="large" color={Colors.primary} />
            </View>
          ) : !auditLogs || auditLogs.length === 0 ? (
            <View style={styles.centered}>
              <Feather name="file-text" size={48} color={Colors.textTertiary} />
              <Text style={styles.emptyText}>No audit logs found</Text>
            </View>
          ) : (
            <FlatList
              data={auditLogs}
              keyExtractor={(item) => item.id}
              renderItem={renderLogItem}
              contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 100 }, wideStyle]}
              scrollEnabled={!!auditLogs && auditLogs.length > 0}
              showsVerticalScrollIndicator={false}
            />
          )}
        </>
      )}

      {activeTab === "Settings" && (
        <ScrollView
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 100 }, wideStyle]}
          showsVerticalScrollIndicator={false}
        >
          <View style={settingsStyles.section}>
            <View style={settingsStyles.sectionHeader}>
              <Feather name="type" size={16} color={Colors.primary} />
              <Text style={settingsStyles.sectionTitle}>App Identity</Text>
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>App Name</Text>
              <TextInput
                style={styles.input}
                value={brandAppName}
                onChangeText={setBrandAppName}
                placeholder="e.g. Otiqo Share"
                placeholderTextColor={Colors.textTertiary}
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Logo URL</Text>
              <TextInput
                style={styles.input}
                value={brandLogoUrl}
                onChangeText={setBrandLogoUrl}
                placeholder="https://example.com/logo.png"
                placeholderTextColor={Colors.textTertiary}
                autoCapitalize="none"
              />
            </View>
          </View>

          <View style={settingsStyles.section}>
            <View style={settingsStyles.sectionHeader}>
              <Feather name="droplet" size={16} color={Colors.primary} />
              <Text style={settingsStyles.sectionTitle}>Colors</Text>
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Primary Color</Text>
              <View style={settingsStyles.colorInputRow}>
                <View style={[settingsStyles.colorPreview, { backgroundColor: brandPrimaryColor || "#ccc" }]} />
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={brandPrimaryColor}
                  onChangeText={setBrandPrimaryColor}
                  placeholder="#0D9488"
                  placeholderTextColor={Colors.textTertiary}
                  autoCapitalize="none"
                />
              </View>
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Accent Color</Text>
              <View style={settingsStyles.colorInputRow}>
                <View style={[settingsStyles.colorPreview, { backgroundColor: brandAccentColor || "#ccc" }]} />
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={brandAccentColor}
                  onChangeText={setBrandAccentColor}
                  placeholder="#F97066"
                  placeholderTextColor={Colors.textTertiary}
                  autoCapitalize="none"
                />
              </View>
            </View>
          </View>

          <View style={settingsStyles.section}>
            <View style={settingsStyles.sectionHeader}>
              <Feather name="type" size={16} color={Colors.primary} />
              <Text style={settingsStyles.sectionTitle}>Typography</Text>
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Font Family</Text>
              <TextInput
                style={styles.input}
                value={brandFontFamily}
                onChangeText={setBrandFontFamily}
                placeholder="Inter"
                placeholderTextColor={Colors.textTertiary}
              />
            </View>
          </View>

          {brandSuccess && (
            <View style={settingsStyles.successBox}>
              <Feather name="check-circle" size={16} color={Colors.success} />
              <Text style={settingsStyles.successText}>Settings saved successfully!</Text>
            </View>
          )}

          <Pressable
            style={({ pressed }) => [
              settingsStyles.saveButton,
              pressed && { opacity: 0.8, transform: [{ scale: 0.98 }] },
              brandSaving && { opacity: 0.7 },
            ]}
            onPress={saveBrandingSettings}
            disabled={brandSaving}
          >
            {brandSaving ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Feather name="save" size={18} color="#fff" />
                <Text style={settingsStyles.saveButtonText}>Save Settings</Text>
              </>
            )}
          </Pressable>
        </ScrollView>
      )}

      <Modal visible={showAddModal} transparent animationType="fade" onRequestClose={() => setShowAddModal(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setShowAddModal(false)}>
          <Pressable style={styles.modalContent} onPress={() => {}}>
            <Text style={styles.modalTitle}>Add New User</Text>

            {!!formError && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{formError}</Text>
              </View>
            )}

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Username</Text>
              <TextInput
                style={styles.input}
                value={formUsername}
                onChangeText={setFormUsername}
                placeholder="Enter username"
                placeholderTextColor={Colors.textTertiary}
                autoCapitalize="none"
                testID="add-username-input"
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Email</Text>
              <TextInput
                style={styles.input}
                value={formEmail}
                onChangeText={setFormEmail}
                placeholder="Enter email"
                placeholderTextColor={Colors.textTertiary}
                autoCapitalize="none"
                keyboardType="email-address"
                testID="add-email-input"
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Password</Text>
              <TextInput
                style={styles.input}
                value={formPassword}
                onChangeText={setFormPassword}
                placeholder="Min 6 characters"
                placeholderTextColor={Colors.textTertiary}
                secureTextEntry
                testID="add-password-input"
              />
            </View>

            <View style={styles.modalActions}>
              <Pressable
                style={({ pressed }) => [styles.modalBtn, styles.cancelBtn, pressed && { opacity: 0.7 }]}
                onPress={() => setShowAddModal(false)}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.modalBtn, styles.saveBtn, pressed && { opacity: 0.8 }]}
                onPress={submitAdd}
                testID="submit-add-user"
              >
                {addUserMutation.isPending ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={styles.saveBtnText}>Add User</Text>
                )}
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={showEditModal} transparent animationType="fade" onRequestClose={() => setShowEditModal(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setShowEditModal(false)}>
          <Pressable style={styles.modalContent} onPress={() => {}}>
            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.modalTitle}>Edit User</Text>

              {!!formError && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{formError}</Text>
                </View>
              )}

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Username</Text>
                <TextInput
                  style={styles.input}
                  value={formUsername}
                  onChangeText={setFormUsername}
                  placeholder="Enter username"
                  placeholderTextColor={Colors.textTertiary}
                  autoCapitalize="none"
                  testID="edit-username-input"
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Email</Text>
                <TextInput
                  style={styles.input}
                  value={formEmail}
                  onChangeText={setFormEmail}
                  placeholder="Enter email"
                  placeholderTextColor={Colors.textTertiary}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  testID="edit-email-input"
                />
              </View>

              <View style={styles.editSectionHeader}>
                <Feather name="settings" size={14} color={Colors.textSecondary} />
                <Text style={styles.editSectionTitle}>Limits & Plan</Text>
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Storage Limit (MB)</Text>
                <TextInput
                  style={styles.input}
                  value={formStorageLimit}
                  onChangeText={setFormStorageLimit}
                  placeholder="e.g. 500"
                  placeholderTextColor={Colors.textTertiary}
                  keyboardType="numeric"
                  testID="edit-storage-limit-input"
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Upload Limit (MB)</Text>
                <TextInput
                  style={styles.input}
                  value={formUploadLimit}
                  onChangeText={setFormUploadLimit}
                  placeholder="e.g. 10"
                  placeholderTextColor={Colors.textTertiary}
                  keyboardType="numeric"
                  testID="edit-upload-limit-input"
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={styles.inputLabel}>Plan Tier</Text>
                <View style={styles.tierPicker}>
                  {(["free", "pro", "enterprise"] as PlanTier[]).map((tier) => (
                    <Pressable
                      key={tier}
                      style={[
                        styles.tierOption,
                        formPlanTier === tier && styles.tierOptionActive,
                        formPlanTier === tier && { borderColor: getPlanColor(tier) },
                      ]}
                      onPress={() => setFormPlanTier(tier)}
                    >
                      <Text
                        style={[
                          styles.tierOptionText,
                          formPlanTier === tier && { color: getPlanColor(tier), fontFamily: "Inter_600SemiBold" },
                        ]}
                      >
                        {tier.charAt(0).toUpperCase() + tier.slice(1)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={styles.modalActions}>
                <Pressable
                  style={({ pressed }) => [styles.modalBtn, styles.cancelBtn, pressed && { opacity: 0.7 }]}
                  onPress={() => setShowEditModal(false)}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.modalBtn, styles.saveBtn, pressed && { opacity: 0.8 }]}
                  onPress={submitEdit}
                  testID="submit-edit-user"
                >
                  {editUserMutation.isPending ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.saveBtnText}>Save Changes</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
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
  addButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  addButtonText: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
  statsDashboard: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  statsGrid: {
    flexDirection: "row",
    gap: 10,
  },
  dashStatCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 12,
    alignItems: "center",
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  dashStatIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  dashStatNum: {
    fontSize: 16,
    fontFamily: "Inter_700Bold",
    color: Colors.text,
  },
  dashStatLbl: {
    fontSize: 11,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
    marginTop: 2,
  },
  tabBar: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 4,
    backgroundColor: Colors.surface,
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  tabItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  tabItemActive: {
    backgroundColor: Colors.primary + "12",
  },
  tabText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.textTertiary,
  },
  tabTextActive: {
    color: Colors.primary,
    fontFamily: "Inter_600SemiBold",
  },
  centered: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  emptyText: {
    fontSize: 16,
    fontFamily: "Inter_500Medium",
    color: Colors.textTertiary,
    marginTop: 12,
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
  userCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  userCardBlocked: {
    borderColor: Colors.error + "30",
    backgroundColor: Colors.error + "05",
  },
  userCardTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  userAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  userAvatarBlocked: {
    backgroundColor: Colors.textTertiary,
  },
  userAvatarAdmin: {
    backgroundColor: "#8B5CF6",
  },
  userAvatarText: {
    fontSize: 20,
    fontFamily: "Inter_700Bold",
    color: "#fff",
  },
  userInfo: {
    flex: 1,
  },
  userNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  userName: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.text,
  },
  userNameBlocked: {
    color: Colors.textTertiary,
  },
  adminBadge: {
    backgroundColor: "#8B5CF6" + "20",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  adminBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    color: "#8B5CF6",
  },
  blockedBadge: {
    backgroundColor: Colors.error + "20",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  blockedBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
    color: Colors.error,
  },
  planBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  planBadgeText: {
    fontSize: 11,
    fontFamily: "Inter_600SemiBold",
  },
  userEmail: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.textSecondary,
    marginTop: 2,
  },
  userMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  userMetaText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.textTertiary,
  },
  userMetaDot: {
    fontSize: 12,
    color: Colors.textTertiary,
  },
  storageRow: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  storageInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  storageText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.textSecondary,
  },
  storageBarBg: {
    height: 6,
    backgroundColor: Colors.borderLight,
    borderRadius: 3,
    overflow: "hidden",
  },
  storageBarFill: {
    height: 6,
    borderRadius: 3,
  },
  userActions: {
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 8,
    borderRadius: 10,
  },
  actionBtnText: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
  },
  editBtn: {
    backgroundColor: Colors.primary + "10",
  },
  blockBtn: {
    backgroundColor: "#F59E0B" + "10",
  },
  unblockBtn: {
    backgroundColor: Colors.success + "10",
  },
  deleteBtn: {
    backgroundColor: Colors.error + "10",
  },
  selfIndicator: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
    justifyContent: "center",
  },
  selfText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.textTertiary,
  },
  imageCard: {
    flexDirection: "row",
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    overflow: "hidden",
    alignItems: "center",
  },
  imageThumbnail: {
    width: 72,
    height: 72,
    backgroundColor: Colors.borderLight,
  },
  imageInfo: {
    flex: 1,
    padding: 12,
  },
  imageTitle: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.text,
  },
  imageSubtext: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.textSecondary,
    marginTop: 2,
  },
  imageMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 4,
  },
  imageStat: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  imageStatText: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    color: Colors.textTertiary,
  },
  imageDeleteBtn: {
    padding: 14,
  },
  logItem: {
    flexDirection: "row",
    backgroundColor: Colors.surface,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    alignItems: "flex-start",
    gap: 12,
  },
  logIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: Colors.primary + "12",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  logContent: {
    flex: 1,
  },
  logAction: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.text,
  },
  logMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
  },
  logMetaText: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.textTertiary,
    marginRight: 6,
  },
  logDetails: {
    fontSize: 12,
    fontFamily: "Inter_400Regular",
    color: Colors.textSecondary,
    marginTop: 4,
  },
  logTime: {
    fontSize: 11,
    fontFamily: "Inter_400Regular",
    color: Colors.textTertiary,
    marginTop: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: Colors.overlay,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  modalContent: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 24,
    width: "100%",
    maxWidth: 400,
    maxHeight: "80%",
  },
  modalTitle: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.text,
    marginBottom: 20,
  },
  errorBox: {
    backgroundColor: Colors.error + "10",
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.error,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 13,
    fontFamily: "Inter_600SemiBold",
    color: Colors.textSecondary,
    marginBottom: 6,
  },
  input: {
    backgroundColor: Colors.background,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.text,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  editSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 14,
    marginTop: 4,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  editSectionTitle: {
    fontSize: 14,
    fontFamily: "Inter_600SemiBold",
    color: Colors.textSecondary,
  },
  tierPicker: {
    flexDirection: "row",
    gap: 8,
  },
  tierOption: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
  },
  tierOptionActive: {
    backgroundColor: Colors.surface,
  },
  tierOptionText: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 8,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelBtn: {
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cancelBtnText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: Colors.textSecondary,
  },
  saveBtn: {
    backgroundColor: Colors.primary,
  },
  saveBtnText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
});

const settingsStyles = StyleSheet.create({
  section: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: Colors.text,
  },
  colorInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  colorPreview: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  successBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.success + "10",
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  successText: {
    fontSize: 14,
    fontFamily: "Inter_500Medium",
    color: Colors.success,
  },
  saveButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    padding: 16,
  },
  saveButtonText: {
    fontSize: 16,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
});
