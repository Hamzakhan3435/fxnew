/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_ADS_ENABLED?: string;
  readonly VITE_AD_NETWORK?: string;
  readonly VITE_ADSENSE_CLIENT_ID?: string;
  readonly VITE_ADSENSE_SLOT_HEADER?: string;
  readonly VITE_ADSENSE_SLOT_SIDEBAR?: string;
  readonly VITE_ADSENSE_SLOT_INFEED?: string;
  readonly VITE_ADSENSE_SLOT_MOBILE?: string;
  readonly VITE_ADSTERRA_HEADER?: string;
  readonly VITE_ADSTERRA_SIDEBAR?: string;
  readonly VITE_ADSTERRA_INFEED?: string;
  readonly VITE_ADSTERRA_MOBILE?: string;
  readonly VITE_ADSTERRA_NATIVE?: string;
  readonly VITE_ADSTERRA_NATIVE_CONTAINER?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_PLAUSIBLE_DOMAIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

type AdPositionName = "header" | "sidebar" | "infeed" | "mobile" | "native";

interface Window {
  adsbygoogle?: unknown[];
  atOptions?: Record<string, unknown>;
  __MERIDIAN_CONFIG__?: {
    supabaseUrl?: string | null;
    supabaseAnonKey?: string | null;
    adsEnabled?: boolean;
    adNetwork?: "adsense" | "adsterra";
    adsenseClientId?: string | null;
    adsenseSlots?: Partial<Record<AdPositionName, string | null>>;
    adsterraZones?: Partial<Record<AdPositionName, string | null>>;
    adsterraNativeContainer?: string | null;
  };
}
