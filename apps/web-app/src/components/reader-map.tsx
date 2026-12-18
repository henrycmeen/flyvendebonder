import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import L from "leaflet";
import "leaflet.markercluster";
import { Filter, Focus, MapPin } from "lucide-react";

import { PreviewDetails } from "@/components/analysis-details";
import { FilterPanel } from "@/components/filter-panel";
import { NativeSelect } from "@/components/ui/native-select";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { dayLabel } from "@/lib/library-analysis";
import type { LibraryOverlay } from "@/lib/library-catalog";
import { BASE_MAP_STYLES } from "@/lib/map-styles";
import { sortOrthophotoOverlaysForDisplay } from "@/lib/orthophoto-overlay-selection";
import type { PublishedPhoto, ReaderData } from "@/lib/reader";
import { monthToSeason, seasonFromCapturedDate, type SeasonFilter } from "@/lib/season-theme";
import { cn } from "@/lib/utils";

interface MapProps {
  data: ReaderData;
  focus: { layer?: string; photo?: PublishedPhoto };
  onSelect: (photo: PublishedPhoto) => void;
  expanded: boolean;
  onExpand: (value: boolean) => void;
  dock: ReactNode;
}

const localMapsOnly = import.meta.env.VITE_LOCAL_MAPS_ONLY === "1";
const backgrounds = ["none", "osm", "satellite"] as const;

function boundsFor({ bounds }: LibraryOverlay) {
  return L.latLngBounds([bounds.south, bounds.west], [bounds.north, bounds.east]);
}

function orthophoto(group: L.LayerGroup, item: LibraryOverlay) {
  const bounds = boundsFor(item);
  L.imageOverlay(item.imageUrl, bounds, { alt: item.label, pane: "overlayPane" }).addTo(group);
  const tiles = item.tileLayer;
  if (tiles) {
    L.tileLayer(tiles.urlTemplate, {
      minZoom: tiles.minZoom, maxNativeZoom: tiles.maxNativeZoom, tileSize: tiles.tileSize,
      maxZoom: 23, noWrap: true, bounds, pane: "overlayPane",
    }).addTo(group);
  }
}

function pin(photo: PublishedPhoto, focused: boolean) {
  const name = `Bilde ${photo.index + 1}, ${dayLabel(photo.day)} kl. ${photo.clock}`;
  const season = seasonFromCapturedDate(photo.day);
  const element = document.createElement("span");
  element.className = cn("fb-media-pin", focused && "fb-media-pin--active");
  element.dataset.season = season;
  element.dataset.kind = "drone";
  element.dataset.title = name;
  element.innerHTML = '<span class="fb-media-pin-core" aria-hidden="true"><span class="fb-media-pin-core-dot"></span></span>';
  const icon = L.divIcon({ html: element, className: "fb-media-pin-shell", iconSize: [34, 34] });
  return Object.assign(L.marker([photo.lat, photo.lng], { icon, title: name, alt: name, zIndexOffset: focused ? 500 : 0 }), { season });
}

function clusterIcon(cluster: L.MarkerCluster) {
  const count = cluster.getChildCount();
  const seasons = new Set(cluster.getAllChildMarkers().map(marker => (marker as ReturnType<typeof pin>).season));
  const season = seasons.size === 1 ? [...seasons][0] : "mixed";
  return L.divIcon({
    html: `<div><span>${count}</span></div>`,
    className: `marker-cluster marker-cluster-${count < 10 ? "small" : "medium"} fb-season-cluster fb-season-cluster--${season}`,
    iconSize: L.point(40, 40),
  });
}

export function ReaderMap({ data, focus, onSelect, expanded, onExpand, dock }: MapProps) {
  const mobile = useIsMobile();
  const frame = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const resetBounds = useRef<L.LatLngBounds | null>(null);
  const [day, setDay] = useState<string | undefined>(() =>
    focus.photo?.day ?? data.overlays.find(o => o.id === focus.layer)?.capturedDate ??
    [...data.photos.map(photo => photo.day), ...data.overlays.map(item => item.capturedDate)].sort().at(-1));
  const [year, setYear] = useState(day?.slice(0, 4) ?? "all");
  const [season, setSeason] = useState<SeasonFilter>("all");
  const [layer, setLayer] = useState(focus.layer ?? "");
  const [points, setPoints] = useState(true);
  const [background, setBackground] = useState(1);
  const [hover, setHover] = useState<PublishedPhoto | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const tools = useRef<HTMLDivElement>(null);
  const base = backgrounds[background];
  const selected = data.overlays.find(o => o.id === layer);
  const days = useMemo(() => {
    const counts = new Map(data.overlays.map(o => [o.capturedDate, 0]));
    for (const photo of data.photos) counts.set(photo.day, (counts.get(photo.day) ?? 0) + 1);
    return Array.from(counts, ([date, count], index) => ({ date, count, index }));
  }, [data]);
  const yearDays = days.filter(item => year === "all" || item.date.startsWith(year));
  const seasonCounts = { spring: 0, summer: 0, autumn: 0, winter: 0 };
  for (const entry of yearDays) seasonCounts[monthToSeason(entry.date.slice(5, 7))]++;
  const dates = yearDays.filter(item => season === "all" || seasonFromCapturedDate(item.date) === season);
  const visibleDates = useMemo(() => new Set(days.filter(item =>
    day ? item.date === day : (year === "all" || item.date.startsWith(year)) &&
      (season === "all" || seasonFromCapturedDate(item.date) === season)
  ).map(item => item.date)), [days, day, year, season]);
  const photos = useMemo(() => data.photos.filter(p => visibleDates.has(p.day)), [data, visibleDates]);
  const overlays = useMemo(() => sortOrthophotoOverlaysForDisplay(
    data.overlays.filter(o => visibleDates.has(o.capturedDate))), [data, visibleDates]);
  const focusPhoto = focus.photo && focus.photo.day === day && !layer ? focus.photo : undefined;
  const outside = focusPhoto && overlays.length > 0 && !overlays.some(item => boundsFor(item).contains([focusPhoto.lat, focusPhoto.lng]));
  const showAll = () => {
    setLayer("");
    setDay(undefined);
  };

  useEffect(() => {
    document.documentElement.dataset.season = day ? seasonFromCapturedDate(day)
      : season === "all" ? monthToSeason(new Date().getMonth() + 1) : season;
    return () => { delete document.documentElement.dataset.season; };
  }, [day, season]);

  useEffect(() => {
    if (!toolsOpen) return;
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && !tools.current?.contains(event.target)) setToolsOpen(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setToolsOpen(false); };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", escape);
    };
  }, [toolsOpen]);

  useEffect(() => {
    if (!frame.current) return;
    const current = L.map(frame.current, { minZoom: 9, maxZoom: 23, zoomSnap: 0.5 });
    map.current = current;
    current.attributionControl.setPrefix(false);
    const resize = new ResizeObserver(() => current.invalidateSize());
    resize.observe(frame.current);
    return () => { resize.disconnect(); current.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    if (!map.current) return;
    const scale = L.control.scale({ imperial: false, position: mobile ? "topright" : "bottomright" }).addTo(map.current);
    return () => { scale.remove(); };
  }, [mobile]);

  useEffect(() => {
    const current = map.current;
    if (localMapsOnly) return;
    const style = BASE_MAP_STYLES[base];
    if (!current || !style.tileUrl) return;
    const background = L.tileLayer(style.tileUrl, {
      attribution: style.attribution, maxNativeZoom: Math.min(style.maxZoom, 19), maxZoom: 23, noWrap: true,
    }).addTo(current);
    return () => { background.remove(); };
  }, [base]);

  useEffect(() => {
    const current = map.current;
    if (!current) return;
    const group = L.layerGroup().addTo(current);
    const bounds = L.latLngBounds([]);
    for (const item of (selected ? [selected] : overlays)) {
      orthophoto(group, item);
      bounds.extend(boundsFor(item));
    }
    if (!selected) photos.forEach(p => bounds.extend([p.lat, p.lng]));
    if (bounds.isValid()) {
      current.invalidateSize({ pan: false });
      resetBounds.current = bounds;
      current.fitBounds(bounds, { paddingTopLeft: [28, 58], paddingBottomRight: [28, mobile ? 142 : 76], maxZoom: 19, animate: false });
      if (focusPhoto && !outside) current.setView([focusPhoto.lat, focusPhoto.lng], 18, { animate: false });
    }
    return () => { group.remove(); };
  }, [selected, overlays, photos, focusPhoto, outside, mobile]);

  useEffect(() => {
    const current = map.current;
    if (!current || !points) return;
    const markers = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 48, animate: false, iconCreateFunction: clusterIcon });
    // Keep the requested camera at its real position even when several photos share a cluster.
    const group = L.layerGroup([markers]);
    photos.forEach(photo => {
      const marker = pin(photo, photo === focusPhoto);
      marker.on("add", () => {
        const icon = marker.getElement();
        if (icon && marker.options.title) icon.setAttribute("aria-label", marker.options.title);
        if (photo === focusPhoto) icon?.setAttribute("aria-current", "true");
      });
      marker.on("click", () => { setHover(null); onSelect(photo); });
      marker.on("mouseover", () => setHover(photo));
      marker.on("mouseout", () => setHover(null));
      if (photo === focusPhoto) group.addLayer(marker);
      else markers.addLayer(marker);
    });
    group.addTo(current);
    return () => { group.remove(); };
  }, [photos, points, focusPhoto, onSelect]);

  const toolClass = "fb-map-overlay-trigger pointer-events-auto inline-flex h-10 items-center gap-2 rounded-xl bg-white px-3 text-sm font-medium text-fb-text-primary shadow-fb-floating hover:bg-fb-surface-ghost";
  const mapTools = (
    <div ref={tools} className="pointer-events-none flex flex-col items-end gap-2">
      <div className="flex items-center gap-2" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
        <button className={toolClass} aria-label="Vis GPS-punkter" aria-pressed={points} onClick={() => setPoints(!points)}>
          <MapPin size={17} /><span className="hidden sm:inline">GPS · {photos.length}</span>
        </button>
        <button className={toolClass} aria-label="Vis hele utsnittet" title="Vis hele utsnittet" onClick={() => {
          if (resetBounds.current) map.current?.fitBounds(resetBounds.current, {
            paddingTopLeft: [28, 58], paddingBottomRight: [28, mobile ? 142 : 76], maxZoom: 19,
          });
        }}><Focus size={17} /></button>
        <button className={toolClass} aria-label="Vis kartfiltre" aria-expanded={toolsOpen} onClick={() => setToolsOpen(!toolsOpen)}>
          <Filter size={17} />
        </button>
      </div>
      {toolsOpen && (
        <div className="fb-map-layer-panel pointer-events-auto max-h-[55dvh] w-72 space-y-3 overflow-y-auto rounded-2xl bg-white p-4 text-sm shadow-fb-floating">
          <h2 className="font-semibold">Kartfiltre</h2>
          <NativeSelect aria-label="Ortofoto" className="w-full" value={layer} onChange={event => setLayer(event.target.value)}>
            <option value="">Alle ortofoto ({overlays.length})</option>
            {overlays.map(o => <option key={o.id} value={o.id}>{dayLabel(o.capturedDate, false)} · {o.label}</option>)}
          </NativeSelect>
          {!localMapsOnly && <>
            <NativeSelect aria-label="Bakgrunnskart" className="w-full" value={background}
              onChange={event => setBackground(Number(event.target.value))}>
              <option value={0}>Kun egne ortofoto</option><option value={1}>Kart · OSM</option><option value={2}>Satellitt · Esri</option>
            </NativeSelect>
            <p className="text-xs text-fb-text-secondary">Valgt kartleverandør ser kartutsnittet. Velg «Kun egne ortofoto» for å slå av bakgrunnskartet.</p>
          </>}
          <p className="text-xs leading-relaxed text-fb-text-secondary">GPS viser hvor dronen var ved opptak.</p>
          {selected?.reading && <PreviewDetails reading={selected.reading} />}
        </div>
      )}
    </div>
  );
  return (
    <>
      <div className="fb-mobile-control-surface">
        <FilterPanel availableOnly mapTools={mobile ? mapTools : undefined} expanded={expanded} onExpandedChange={onExpand}
          dates={dates} selectedDate={day} dayScope={day ? "selected" : "all"} availableYears={data.years}
          selectedYear={year} selectedSeason={season} seasonCounts={seasonCounts}
          onYearChange={value => { setYear(value); setSeason("all"); showAll(); }}
          onSeasonChange={value => { setSeason(value); showAll(); }}
          onSelectIndex={index => { setDay(days[index].date); setLayer(""); }}
          onDayScopeChange={showAll} />
        {dock}
      </div>
      {!mobile && <div className="pointer-events-none absolute right-4 top-4 z-[920]">{mapTools}</div>}
      <div ref={frame} role="region" aria-label="Kart med ortofoto og droneposisjoner"
        className="fb-photo-map absolute inset-0 z-0 !bg-[#e6ebe9]" />
      {outside && <p className="fb-map-overlay-alert pointer-events-none absolute left-1/2 top-16 z-[760] w-max max-w-[75%] -translate-x-1/2 rounded-xl bg-white p-3 text-sm">
        Dronens GPS-punkt er utenfor dagens ortofoto. Motivet kan ligge innenfor.
      </p>}
      {!mobile && hover && points && photos.includes(hover) && (
        <div className="fb-map-hover-preview-anchor pointer-events-none absolute z-[760]">
          <div className="fb-map-overlay-preview overflow-hidden rounded-2xl border border-fb-border-subtle bg-white p-2">
            <img src={hover.thumb} alt={`Bilde ${hover.index + 1}`} className="block h-[min(32vw,320px)] w-[min(32vw,320px)] rounded-xl object-cover" />
          </div>
        </div>
      )}
    </>
  );
}
