import { useCallback, useMemo, useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  Platform,
  Alert,
  TextInput,
  ScrollView,
  useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { getApiUrl } from "@/lib/query-client";
import { fetch } from "expo/fetch";
import { useAuth } from "@/contexts/AuthContext";
import { useBranding } from "@/contexts/BrandingContext";
import { useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import Colors from "@/constants/colors";
import * as Haptics from "expo-haptics";

const GRID_GAP = 3;

interface ImageItem {
  id: string;
  filename: string;
  originalName: string;
  shareCode: string;
  mimeType: string;
  size: number;
  privacy: string;
  allowDownload: boolean;
  viewCount: number;
  viewLimit: number | null;
  expiresAt: string | null;
  isRevoked: boolean;
  linkPassword: string | null;
  createdAt: string;
}

type PrivacyFilter = "all" | "public" | "unlisted" | "private";
type SortOption = "newest" | "oldest" | "largest" | "smallest";

const FILTER_OPTIONS: { label: string; value: PrivacyFilter }[] = [
  { label: "All", value: "all" },
  { label: "Public", value: "public" },
  { label: "Unlisted", value: "unlisted" },
  { label: "Private", value: "private" },
];

const SORT_OPTIONS: { label: string; value: SortOption; icon: string }[] = [
  { label: "Newest", value: "newest", icon: "arrow-down" },
  { label: "Oldest", value: "oldest", icon: "arrow-up" },
  { label: "Largest", value: "largest", icon: "arrow-down" },
  { label: "Smallest", value: "smallest", icon: "arrow-up" },
];

export default function GalleryScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { branding } = useBranding();
  const { screenWidth, gridColumns, gridItemSize, contentMaxWidth, isWide } = useResponsiveLayout();
  const webTopInset = Platform.OS === "web" ? 67 : 0;

  const [searchQuery, setSearchQuery] = useState("");
  const [privacyFilter, setPrivacyFilter] = useState<PrivacyFilter>("all");
  const [sortOption, setSortOption] = useState<SortOption>("newest");
  const [showSortMenu, setShowSortMenu] = useState(false);

  const {
    data: images,
    isLoading,
    refetch,
    isRefetching,
  } = useQuery<ImageItem[]>({
    queryKey: ["/api/images"],
    enabled: !!user,
  });

  const filteredImages = useMemo(() => {
    if (!images) return [];
    let result = [...images];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (img) =>
          img.filename.toLowerCase().includes(q) ||
          img.originalName.toLowerCase().includes(q)
      );
    }

    if (privacyFilter !== "all") {
      result = result.filter((img) => img.privacy === privacyFilter);
    }

    result.sort((a, b) => {
      switch (sortOption) {
        case "newest":
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        case "oldest":
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        case "largest":
          return b.size - a.size;
        case "smallest":
          return a.size - b.size;
        default:
          return 0;
      }
    });

    return result;
  }, [images, searchQuery, privacyFilter, sortOption]);

  const renderItem = useCallback(
    ({ item }: { item: ImageItem }) => {
      const baseUrl = getApiUrl();
      const imageUrl = `${baseUrl}uploads/${item.filename}`;

      return (
        <Pressable
          style={({ pressed }) => [
            { width: gridItemSize, height: gridItemSize, borderRadius: 4, overflow: "hidden" as const },
            pressed && { opacity: 0.8 },
          ]}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            router.push({ pathname: "/image/[id]", params: { id: item.id } });
          }}
        >
          <Image
            source={{ uri: imageUrl }}
            style={styles.gridImage}
            contentFit="cover"
            transition={200}
          />
          {item.privacy === "private" && (
            <View style={styles.privacyBadge}>
              <Feather name="lock" size={10} color="#fff" />
            </View>
          )}
          {item.privacy === "unlisted" && (
            <View style={[styles.privacyBadge, styles.privacyBadgeUnlisted]}>
              <Feather name="eye-off" size={10} color="#fff" />
            </View>
          )}
        </Pressable>
      );
    },
    [gridItemSize]
  );

  const renderEmpty = () => {
    if (isLoading) return null;
    return (
      <View style={styles.emptyContainer}>
        <View style={styles.emptyIconCircle}>
          <Feather name="image" size={40} color={Colors.textTertiary} />
        </View>
        <Text style={styles.emptyTitle}>No images yet</Text>
        <Text style={styles.emptyText}>
          Upload your first image and get a shareable link
        </Text>
        <Pressable
          style={({ pressed }) => [
            styles.emptyButton,
            pressed && { opacity: 0.9, transform: [{ scale: 0.98 }] },
          ]}
          onPress={() => router.push("/(tabs)/upload")}
        >
          <Feather name="plus" size={18} color="#fff" />
          <Text style={styles.emptyButtonText}>Upload Image</Text>
        </Pressable>
      </View>
    );
  };

  const currentSortLabel = SORT_OPTIONS.find((s) => s.value === sortOption)?.label ?? "Newest";

  return (
    <View style={styles.container}>
      <View
        style={[
          styles.header,
          { paddingTop: insets.top + webTopInset + 12 },
        ]}
      >
        <View style={isWide ? { maxWidth: contentMaxWidth, alignSelf: "center" as const, width: "100%" as any } : undefined}>
          <Text style={styles.headerTitle}>{branding.appName}</Text>
          <Text style={styles.headerCount}>
            {filteredImages.length} {filteredImages.length === 1 ? "image" : "images"}
          </Text>

          <View style={styles.searchContainer}>
            <Feather name="search" size={16} color={Colors.textTertiary} style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search images..."
              placeholderTextColor={Colors.textTertiary}
              value={searchQuery}
              onChangeText={setSearchQuery}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {searchQuery.length > 0 && (
              <Pressable onPress={() => setSearchQuery("")} hitSlop={8}>
                <Feather name="x" size={16} color={Colors.textTertiary} />
              </Pressable>
            )}
          </View>

          <View style={styles.controlsRow}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChipsContainer}
            >
              {FILTER_OPTIONS.map((opt) => (
                <Pressable
                  key={opt.value}
                  style={[
                    styles.filterChip,
                    privacyFilter === opt.value && styles.filterChipActive,
                  ]}
                  onPress={() => setPrivacyFilter(opt.value)}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      privacyFilter === opt.value && styles.filterChipTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <Pressable
              style={styles.sortButton}
              onPress={() => setShowSortMenu(!showSortMenu)}
            >
              <Feather name="sliders" size={14} color={Colors.textSecondary} />
              <Text style={styles.sortButtonText}>{currentSortLabel}</Text>
            </Pressable>
          </View>

          {showSortMenu && (
            <View style={styles.sortMenu}>
              {SORT_OPTIONS.map((opt) => (
                <Pressable
                  key={opt.value}
                  style={[
                    styles.sortMenuItem,
                    sortOption === opt.value && styles.sortMenuItemActive,
                  ]}
                  onPress={() => {
                    setSortOption(opt.value);
                    setShowSortMenu(false);
                  }}
                >
                  <Text
                    style={[
                      styles.sortMenuItemText,
                      sortOption === opt.value && styles.sortMenuItemTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                  {sortOption === opt.value && (
                    <Feather name="check" size={14} color={Colors.primary} />
                  )}
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </View>

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      ) : (
        <FlatList
          key={`grid-${gridColumns}`}
          data={filteredImages}
          renderItem={renderItem}
          keyExtractor={(item) => item.id}
          numColumns={gridColumns}
          contentContainerStyle={[
            styles.gridContainer,
            { paddingBottom: insets.bottom + 100 },
            isWide && { maxWidth: contentMaxWidth, alignSelf: "center" as const },
          ]}
          columnWrapperStyle={styles.row}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={renderEmpty}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor={Colors.primary}
            />
          }
          scrollEnabled={!!(images && images.length > 0)}
        />
      )}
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
    paddingBottom: 12,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  headerTitle: {
    fontSize: 28,
    fontFamily: "Inter_700Bold",
    color: Colors.text,
  },
  headerCount: {
    fontSize: 13,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
    marginTop: 4,
  },
  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.background,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginTop: 12,
    height: 40,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.text,
    height: 40,
    ...(Platform.OS === "web" ? { outlineStyle: "none" as any } : {}),
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 10,
    gap: 8,
  },
  filterChipsContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  filterChipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  filterChipText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
  },
  filterChipTextActive: {
    color: "#fff",
  },
  sortButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  sortButtonText: {
    fontSize: 12,
    fontFamily: "Inter_500Medium",
    color: Colors.textSecondary,
  },
  sortMenu: {
    marginTop: 8,
    backgroundColor: Colors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  sortMenuItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  sortMenuItemActive: {
    backgroundColor: Colors.background,
  },
  sortMenuItemText: {
    fontSize: 13,
    fontFamily: "Inter_400Regular",
    color: Colors.text,
  },
  sortMenuItemTextActive: {
    fontFamily: "Inter_600SemiBold",
    color: Colors.primary,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  gridContainer: {
    padding: GRID_GAP,
  },
  row: {
    gap: GRID_GAP,
    marginBottom: GRID_GAP,
  },
  gridImage: {
    width: "100%",
    height: "100%",
  },
  privacyBadge: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  privacyBadgeUnlisted: {
    backgroundColor: "rgba(100,116,139,0.7)",
  },
  emptyContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingTop: 80,
    paddingHorizontal: 40,
  },
  emptyIconCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: Colors.surfaceAlt,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  emptyTitle: {
    fontSize: 20,
    fontFamily: "Inter_600SemiBold",
    color: Colors.text,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    fontFamily: "Inter_400Regular",
    color: Colors.textSecondary,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 28,
  },
  emptyButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.primary,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 14,
  },
  emptyButtonText: {
    fontSize: 15,
    fontFamily: "Inter_600SemiBold",
    color: "#fff",
  },
});
