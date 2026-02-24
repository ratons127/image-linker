import { createContext, useContext, useState, useEffect, ReactNode, useMemo } from "react";
import { getApiUrl } from "@/lib/query-client";

interface BrandingSettings {
  primaryColor: string;
  accentColor: string;
  fontFamily: string;
  logoUrl: string;
  appName: string;
}

interface BrandingContextValue {
  branding: BrandingSettings;
  isLoading: boolean;
  refetch: () => Promise<void>;
}

const defaultBranding: BrandingSettings = {
  primaryColor: "#0D9488",
  accentColor: "#F97066",
  fontFamily: "Inter",
  logoUrl: "",
  appName: "Otiqo Share",
};

const BrandingContext = createContext<BrandingContextValue>({
  branding: defaultBranding,
  isLoading: true,
  refetch: async () => {},
});

export function BrandingProvider({ children }: { children: ReactNode }) {
  const [branding, setBranding] = useState<BrandingSettings>(defaultBranding);
  const [isLoading, setIsLoading] = useState(true);

  async function fetchBranding() {
    try {
      const baseUrl = getApiUrl();
      const res = await fetch(`${baseUrl}api/settings/branding`, {
        credentials: "include",
      });
      if (res.ok) {
        const data = await res.json();
        setBranding({
          primaryColor: data.primaryColor || defaultBranding.primaryColor,
          accentColor: data.accentColor || defaultBranding.accentColor,
          fontFamily: data.fontFamily || defaultBranding.fontFamily,
          logoUrl: data.logoUrl || defaultBranding.logoUrl,
          appName: data.appName || defaultBranding.appName,
        });
      }
    } catch (e) {
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    fetchBranding();
  }, []);

  const value = useMemo(
    () => ({ branding, isLoading, refetch: fetchBranding }),
    [branding, isLoading]
  );

  return (
    <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>
  );
}

export function useBranding() {
  return useContext(BrandingContext);
}
