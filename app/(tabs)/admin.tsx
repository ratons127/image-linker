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
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { apiRequest } from "@/lib/query-client";
import Colors from "@/constants/colors";
import * as Haptics from "expo-haptics";
import { useState } from "react";

interface AdminUser {
  id: string;
  username: string;
  email: string;
  isAdmin: boolean;
  isBlocked: boolean;
  createdAt: string;
  imageCount: number;
}

export default function AdminScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const webTopInset = Platform.OS === "web" ? 67 : 0;

  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [formUsername, setFormUsername] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [formError, setFormError] = useState("");

  const { data: users, isLoading } = useQuery<AdminUser[]>({
    queryKey: ["/api/admin/users"],
    enabled: !!user?.isAdmin,
  });

  const addUserMutation = useMutation({
    mutationFn: async (data: { username: string; email: string; password: string }) => {
      const res = await apiRequest("POST", "/api/admin/users", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
      setShowAddModal(false);
      resetForm();
    },
    onError: (err: Error) => setFormError(err.message),
  });

  const editUserMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: { username?: string; email?: string } }) => {
      const res = await apiRequest("PUT", `/api/admin/users/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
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

  function resetForm() {
    setFormUsername("");
    setFormEmail("");
    setFormPassword("");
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
    editUserMutation.mutate({
      id: editingUser.id,
      data: {
        username: formUsername.trim(),
        email: formEmail.trim(),
      },
    });
  }

  if (!user?.isAdmin) {
    return (
      <View style={[styles.container, { justifyContent: "center", alignItems: "center" }]}>
        <Feather name="lock" size={48} color={Colors.textTertiary} />
        <Text style={[styles.emptyText, { marginTop: 16 }]}>Admin access required</Text>
      </View>
    );
  }

  function renderUserCard({ item: u }: { item: AdminUser }) {
    const isSelf = u.id === user?.id;
    const initial = u.username.charAt(0).toUpperCase();
    const dateStr = new Date(u.createdAt).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });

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

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + webTopInset + 12 }]}>
        <Text style={styles.headerTitle}>Admin Panel</Text>
        <Pressable
          style={({ pressed }) => [styles.addButton, pressed && { opacity: 0.8, transform: [{ scale: 0.95 }] }]}
          onPress={handleAdd}
          testID="add-user-button"
        >
          <Feather name="user-plus" size={18} color="#fff" />
          <Text style={styles.addButtonText}>Add User</Text>
        </Pressable>
      </View>

      <View style={styles.statsBar}>
        <View style={styles.statItem}>
          <Text style={styles.statNum}>{users?.length ?? 0}</Text>
          <Text style={styles.statLbl}>Total</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statItem}>
          <Text style={styles.statNum}>{users?.filter((u) => u.isAdmin).length ?? 0}</Text>
          <Text style={styles.statLbl}>Admins</Text>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statItem}>
          <Text style={[styles.statNum, { color: Colors.error }]}>{users?.filter((u) => u.isBlocked).length ?? 0}</Text>
          <Text style={styles.statLbl}>Blocked</Text>
        </View>
      </View>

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
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 100 }]}
          scrollEnabled={!!users && users.length > 0}
          showsVerticalScrollIndicator={false}
        />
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
  statsBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.surface,
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  statItem: {
    flex: 1,
    alignItems: "center",
  },
  statNum: {
    fontSize: 22,
    fontFamily: "Inter_700Bold",
    color: Colors.text,
  },
  statLbl: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
    marginTop: 2,
  },
  statDivider: {
    width: 1,
    height: 30,
    backgroundColor: Colors.border,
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
    justifyContent: "center",
    gap: 4,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  selfText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.textTertiary,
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
    borderWidth: 1,
    borderColor: Colors.error + "20",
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
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    color: Colors.text,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modalActions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 4,
  },
  modalBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    borderRadius: 12,
  },
  cancelBtn: {
    backgroundColor: Colors.surfaceAlt,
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
