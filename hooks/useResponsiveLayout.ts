import { useWindowDimensions, Platform } from "react-native";
import { useMemo } from "react";

interface ResponsiveLayout {
  screenWidth: number;
  screenHeight: number;
  isWide: boolean;
  isTablet: boolean;
  contentMaxWidth: number;
  contentPadding: number;
  gridColumns: number;
  gridGap: number;
  gridItemSize: number;
}

export function useResponsiveLayout(): ResponsiveLayout {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  return useMemo(() => {
    const isTablet = screenWidth >= 768;
    const isWide = screenWidth >= 600;

    const contentMaxWidth = isTablet ? 700 : isWide ? 560 : screenWidth;
    const contentPadding = isWide ? 24 : 20;

    let gridColumns: number;
    if (screenWidth >= 1024) {
      gridColumns = 6;
    } else if (screenWidth >= 768) {
      gridColumns = 5;
    } else if (screenWidth >= 600) {
      gridColumns = 4;
    } else {
      gridColumns = 3;
    }

    const gridGap = 3;
    const effectiveWidth = Math.min(screenWidth, contentMaxWidth);
    const gridItemSize = (effectiveWidth - gridGap * (gridColumns + 1)) / gridColumns;

    return {
      screenWidth,
      screenHeight,
      isWide,
      isTablet,
      contentMaxWidth,
      contentPadding,
      gridColumns,
      gridGap,
      gridItemSize,
    };
  }, [screenWidth, screenHeight]);
}
