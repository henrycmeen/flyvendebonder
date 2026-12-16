import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet.markercluster";

import { PreviewDetails } from "@/components/analysis-details";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { dayLabel } from "@/lib/library-analysis";
import type { LibraryOverlay } from "@/lib/library-catalog";
import { BASE_MAP_STYLES, type BaseMapStyle } from "@/lib/map-styles";
import type { PublishedPhoto, ReaderData } from "@/lib/reader";

interface MapProps {
  data: ReaderData;
  focus: { layer?: string; photo?: PublishedPhoto };
  onSelect: (photo: PublishedPhoto) => void;
}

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
  const element = document.createElement("span");
  element.textContent = String(photo.index + 1);
  element.className = "grid h-8 w-8 place-items-center rounded-full border-2 border-white text-sm font-semibold text-white shadow-lg " +
    (focused ? "bg-amber-700 ring-2 ring-amber-300" : "bg-slate-900");
  const icon = L.divIcon({ html: element, className: "reader-pin", iconSize: [32, 32] });
  return L.marker([photo.lat, photo.lng], { icon, title: name, alt: name, zIndexOffset: focused ? 500 : 0 });
}

export function ReaderMap({ data, focus, onSelect }: MapProps) {
  const frame = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const resetBounds = useRef<L.LatLngBounds | null>(null);
  const days = [...new Set([...data.photos.map(p => p.day), ...data.overlays.map(o => o.capturedDate)])].sort().reverse();
  const [day, setDay] = useState(focus.photo?.day ?? data.overlays.find(o => o.id === focus.layer)?.capturedDate ?? days[0]);
  const [layer, setLayer] = useState(focus.layer ?? "");
  const [points, setPoints] = useState(true);
  const [base, setBase] = useState<BaseMapStyle>("none");
  const selected = data.overlays.find(o => o.id === layer);
  const photos = useMemo(() => data.photos.filter(p => p.day === day), [data, day]);
  const overlays = useMemo(() => data.overlays.filter(o => o.capturedDate === day), [data, day]);
  const focusPhoto = focus.photo?.day === day && !layer ? focus.photo : undefined;
  const outside = focusPhoto && !overlays.some(item =>
    boundsFor(item).contains([focusPhoto.lat, focusPhoto.lng]));

  useEffect(() => {
    if (!frame.current) return;
    const current = L.map(frame.current, { minZoom: 9, maxZoom: 23, zoomSnap: 0.5 });
    map.current = current;
    current.attributionControl.setPrefix(false);
    L.control.scale({ imperial: false }).addTo(current);
    const resize = new ResizeObserver(() => current.invalidateSize());
    resize.observe(frame.current);
    return () => { resize.disconnect(); current.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const current = map.current;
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
      resetBounds.current = bounds;
      current.fitBounds(bounds, { padding: [26, 26], maxZoom: 19, animate: false });
      if (focusPhoto && !outside) current.setView([focusPhoto.lat, focusPhoto.lng], 18, { animate: false });
    }
    return () => { group.remove(); };
  }, [selected, overlays, photos, focusPhoto, outside]);

  useEffect(() => {
    const current = map.current;
    if (!current || !points) return;
    const markers = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 36, animate: false });
    photos.forEach(photo => {
      const marker = pin(photo, photo === focusPhoto);
      marker.on("click", () => onSelect(photo));
      markers.addLayer(marker);
    });
    current.addLayer(markers);
    return () => { current.removeLayer(markers); };
  }, [photos, points, focusPhoto, onSelect]);

  return (
    <section className="mx-auto flex h-full max-w-7xl flex-col gap-3 overflow-y-auto p-3 sm:p-5">
      <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
        <NativeSelect aria-label="Opptaksdato" value={day} onChange={event => { setLayer(""); setDay(event.target.value); }}>
          {days.map(value => <option key={value} value={value}>{dayLabel(value)}</option>)}
        </NativeSelect>
        <NativeSelect aria-label="Ortofoto" value={layer} onChange={event => setLayer(event.target.value)}>
          <option value="">Alle ortofoto ({overlays.length})</option>
          {overlays.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
        </NativeSelect>
        <NativeSelect aria-label="Bakgrunnskart" value={base} onChange={event => setBase(event.target.value as BaseMapStyle)}>
          <option value="none">Kun ortofoto</option>
          <option value="satellite">Satellitt · Esri</option>
          <option value="osm">Kart · OSM</option>
        </NativeSelect>
        <Button variant={points ? "secondary" : "outline"} aria-pressed={points} onClick={() => setPoints(!points)}>
          GPS-punkter ({photos.length})
        </Button>
      </div>
      <div ref={frame} role="region" aria-label="Kart med ortofoto og droneposisjoner"
        className="relative z-0 min-h-[45dvh] flex-1 overflow-hidden rounded-xl !bg-[#e6ebe9]" />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-fb-text-secondary">
        <p>{outside
          ? "Det valgte GPS-punktet ligger utenfor dagens ortofoto. Motivet kan ligge innenfor."
          : "GPS viser dronens posisjon. Velg et punkt for å se bildet og målingene."}</p>
        <Button variant="outline" size="sm" onClick={() => {
          if (resetBounds.current) map.current?.fitBounds(resetBounds.current, { padding: [26, 26], maxZoom: 19 });
        }}>Vis hele utsnittet</Button>
      </div>
      {selected?.reading && <PreviewDetails reading={selected.reading} />}
    </section>
  );
}
