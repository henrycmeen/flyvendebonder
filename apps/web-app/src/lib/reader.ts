import type { Analysis, Reading } from "@/lib/library-analysis";
import type { LibraryOverlay } from "@/lib/library-catalog";

interface Capture {
  lat: number;
  lng: number;
  thumb: string;
  src: string;
}

type HistoricalPhoto = Capture & Pick<Reading, "day" | "clock" | "width" | "height">;
export type PublishedPhoto = (HistoricalPhoto | (Reading & Capture)) & { index: number };

export interface ReaderData extends Pick<Analysis, "report" | "images"> {
  year: number;
  years: string[];
  photos: PublishedPhoto[];
  overlays: LibraryOverlay[];
}

interface Document extends Pick<ReaderData, "year" | "report" | "images"> {
  captures: Capture[];
  history?: HistoricalPhoto[];
  overlays: Omit<LibraryOverlay, "propertyReference">[];
}

const publishedImage = /^\/api\/v1\/published\/images\/[a-f0-9]{64}\.webp$/;
const tileTemplate = /^\/api\/v1\/published\/tiles\/[0-9]+\/\{z\}\/\{x\}\/\{y\}\.webp$/;

export async function openLibrary(signal: AbortSignal): Promise<ReaderData> {
  const response = await fetch("/api/v1/published/library.json", {
    method: "GET", credentials: "omit", cache: "no-store", redirect: "error", signal,
  });
  if (!response.ok) throw new Error("Biblioteket er utilgjengelig");
  const { year, captures, history = [], overlays, images, report }: Document = await response.json();
  const { first, second } = report.pair;
  const inYear = (day: string) => day.startsWith(String(year) + "-");
  if (!Number.isInteger(year) || !inYear(first.day) || !inYear(second.day) || first.day >= second.day ||
      !report.pair.samples?.data || captures.length !== report.photos.length ||
      !["first", "second", "terrain", "land", "drainage"].every(key => publishedImage.test(images[key])) ||
      images.first === images.second || !history.every(p => /^\d{4}-\d\d-\d\d$/.test(p.day) && Number(p.day.slice(0, 4)) < year &&
        /^\d\d:\d\d$/.test(p.clock) && p.width > 0 && p.height > 0) ||
      ![...captures, ...history].every(p => publishedImage.test(p.src) && publishedImage.test(p.thumb) &&
        Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180) ||
      !report.photos.every(p => inYear(p.day)) || !overlays.every(o => inYear(o.capturedDate) &&
        o.capturedDate === o.reading?.day && publishedImage.test(o.imageUrl) &&
        (!o.tileLayer || tileTemplate.test(o.tileLayer.urlTemplate)))) {
    throw new Error("Ufullstendig bibliotek");
  }
  return {
    year, images, report,
    years: [...new Set([String(year), ...history.map(item => item.day.slice(0, 4))])].sort().reverse(),
    photos: [...report.photos.map((item, index) => ({ ...item, ...captures[index] })), ...history]
      .sort((a, b) => b.day.localeCompare(a.day) || a.clock.localeCompare(b.clock))
      .map((item, index) => ({ ...item, index })),
    // The shared orthophoto page groups by its display title. No parcel reference is published.
    overlays: overlays.map(item => ({ ...item, propertyReference: "Opptak fra " + year })),
  };
}
