import { createContext, useEffect, useState } from "react";

import { apiGet } from "@/lib/api";
import type { Report } from "@/lib/library-analysis";
import type { OrthophotoOverlayDefinition } from "@/lib/orthophoto-overlays";
import type { ProfileResponse } from "@/types";

export interface PreviewReading extends Pick<Report["pair"]["context"],
  "low_m" | "median_m" | "high_m" | "slope_deg" | "land" | "drainage" | "survey_years"> {
  day: string;
  prepared_on: string;
  width: number;
  height: number;
  resolution_cm: number;
  alpha_percent: number;
  brightness: number;
  green_percent: number;
  points: number;
  stations: Report["stations"];
  weather: Report["weather"][number];
}

export interface LibraryOverlay extends OrthophotoOverlayDefinition {
  reading?: PreviewReading;
}

interface LibraryCatalog {
  property_id: number | null;
  model_url: string | null;
  overlays: LibraryOverlay[];
}

const empty: LibraryCatalog = { property_id: null, model_url: null, overlays: [] };
export const CatalogContext = createContext(empty);

export function useLibraryCatalog(profile: ProfileResponse | null, signedIn: boolean) {
  const [loaded, setLoaded] = useState<{ profile: ProfileResponse; data: LibraryCatalog } | null>(null);
  useEffect(() => {
    if (!signedIn || !profile?.property) return;
    const controller = new AbortController();
    const { signal } = controller;
    void apiGet<LibraryCatalog>("/api/v1/library/catalog", { signal, cache: false, dedupe: false, retries: 0 })
      .then(({ data }) => {
        if (!signal.aborted && data.property_id === profile.property?.id) setLoaded({ profile, data });
      })
      .catch(() => { if (!signal.aborted) setLoaded(null); });
    return () => {
      controller.abort();
      setLoaded(null);
    };
  }, [signedIn, profile]);

  return signedIn && profile && loaded?.profile === profile ? loaded.data : empty;
}
