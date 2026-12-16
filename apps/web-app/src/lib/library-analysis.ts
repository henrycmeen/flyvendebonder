export interface Ground {
  height_m: number;
  slope_deg: number;
  land: number;
  drainage: number;
  survey_year: number | null;
}

interface Capture {
  day: string;
  width: number;
  height: number;
}

export interface Reading extends Capture {
  clock: string;
  brightness: number;
  green_percent: number;
  angle_deg: number;
  under: Ground;
  target: {
    distance_m: number;
    sensitivity_m: number;
    ground: Ground;
    land_consistent: boolean;
    soil_consistent: boolean;
    in_ortho: boolean | null;
    overlap_consistent: boolean;
  } | null;
}

export interface Ortho extends Capture {
  input_count: number | null;
  reconstructed: number | null;
  edition: number | null;
  resolution_cm: number;
  kind: "regenerated" | "mosaic";
  median_rgb: [number, number, number];
}

export interface Category {
  code: number;
  cells: number;
}

export interface SampleGrid {
  span_x: number;
  span_y: number;
  offset_x: number;
  offset_y: number;
  width: number;
  height: number;
  data: string;
}

export interface Position {
  x: number;
  y: number;
}

export function sampleGround(grid: SampleGrid, position: Position) {
  const col = Math.floor(position.x * grid.span_x - grid.offset_x);
  const row = Math.floor(position.y * grid.span_y - grid.offset_y);
  if (col < 0 || row < 0 || col >= grid.width || row >= grid.height) return null;

  // Decode only the two base64 groups containing this four-byte cell.
  const offset = (row * grid.width + col) * 4;
  const start = Math.floor(offset / 3) * 4;
  const bytes = atob(grid.data.slice(start, start + 8)).slice(offset % 3);
  const height = new DataView(Uint8Array.of(bytes.charCodeAt(0), bytes.charCodeAt(1)).buffer).getInt16(0);
  if (height === -32768) return null;
  return {
    height: height / 10,
    slope: bytes.charCodeAt(2) / 2,
    land: land[bytes.charCodeAt(3) >> 4][0],
    drainage: drainage[bytes.charCodeAt(3) & 15][0],
  };
}

export interface Report {
  prepared_on: string;
  terrain_release: string;
  soil_release: string;
  stations: { rain: string; regional: string; soil: number };
  interval: { observed_days: number; nearby_days: number; rain_mm: number; mean_c: number } | null;
  pair: {
    samples: SampleGrid;
    first: Ortho;
    second: Ortho;
    metrics: {
      common_daa: number;
      shared_pixels: number;
      coverage_percent: number;
      full_cells: number;
      neighbor_cells: number;
      dark: number;
      green: number;
      simultaneous: number;
      relaxed: number;
      stable: number;
      grid_m: number;
      shift_m: number;
      brightness_limit: number;
      green_limit_pp: number;
    };
    context: {
      cells: number;
      land: Category[];
      drainage: Category[];
      survey_years: number[];
      low_m: number;
      median_m: number;
      high_m: number;
      slope_deg: number;
      reference_m: number;
      dark_m: number | null;
      green_m: number | null;
    };
  };
  photos: Reading[];
  weather: {
    day: string;
    rain_1: number | null;
    rain_3: number | null;
    rain_7: number | null;
    comparison_3: number | null;
    air_c: number | null;
    soil_c: number | null;
  }[];
}

export interface Analysis {
  property_id: number;
  report: Report;
  images: Record<string, string>;
}

export function matchesLibrary(data: Analysis, propertyId: number) {
  const { report, images } = data;
  if (data.property_id !== propertyId || !report?.pair || !Array.isArray(report.photos)) return false;
  const { first, second } = report.pair;
  if (!(first.day < second.day) || !report.pair.samples?.data || images.first === images.second) return false;
  const slots = ["first", "second", "terrain", "land", "drainage", ...report.photos.map((_, i) => `photo${i}`)];
  return slots.every((slot) => images[slot]?.startsWith("data:image/webp;base64,"));
}

export function number(value: number, digits = 1) {
  return value.toLocaleString("nb-NO", { maximumFractionDigits: digits });
}

export function dayLabel(day: string, year = true) {
  return new Date(day + "T12:00Z").toLocaleDateString("nb-NO", {
    day: "numeric", month: year ? "long" : "short", year: year ? "numeric" : undefined, timeZone: "UTC",
  });
}

// Numeric classes and colours are shared by the local renderer and the legend.
export const land = [
  ["Ukjent", "#808790"], ["Fulldyrka jord", "#edbe54"], ["Overflatedyrka jord", "#ffff4c"],
  ["Innmarksbeite", "#fcf2a9"], ["Skog", "#43804b"], ["Åpen fastmark", "#d9d9d9"],
  ["Ferskvann", "#91e7ff"], ["Hav", "#ccfefe"], ["Bre", "#e6ffff"], ["Bebygd", "#dda99f"], ["Samferdsel", "#915e38"],
];

export const drainage = [
  ["Ikke kartlagt", "#808790"], ["Selvdrenert", "#d6b86f"], ["Selvdrenert med våte drag", "#a0c08f"],
  ["Delvis selvdrenert", "#66a4a6"], ["Ikke selvdrenert", "#2c6c99"],
];
