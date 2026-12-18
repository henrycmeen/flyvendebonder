import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ImageIcon, Leaf, MapPin, Scan } from "lucide-react";

import { PhotoDetails } from "@/components/analysis-details";
import { AnalysisImage, GreenLegend, RainLabel, Strength } from "@/components/analysis-image";
import { Button } from "@/components/ui/button";
import { DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { dayLabel, number, type Position } from "@/lib/library-analysis";
import type { PublishedPhoto, ReaderData } from "@/lib/reader";

const modes = [
  ["plain", "Original", ImageIcon],
  ["area", "Målefelt", Scan],
  ["green", "Grønnandel", Leaf],
] as const;
type Mode = (typeof modes)[number][0];

interface Props {
  photos: PublishedPhoto[];
  report: ReaderData["report"];
  photo: PublishedPhoto;
  onSelect: (photo: PublishedPhoto) => void;
  onMap: () => void;
  onLogin?: () => void;
  onArchive?: () => void;
  notice?: string;
}

export function PhotoDialog({ photos, report, photo, onSelect, onMap, onLogin, onArchive, notice }: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const [requestedMode, setMode] = useState<Mode>("plain");
  const [opacity, setOpacity] = useState(62);
  const [point, setPoint] = useState<Position | null>(null);
  const mode = requestedMode === "area" && !("under" in photo) ? "plain" : requestedMode;
  const { day } = photo;
  const index = photos.indexOf(photo);

  function adjacent(step: number) {
    const next = photos[index + step];
    if (!next) return;
    setPoint(null);
    onSelect(next);
    if (dialog.current) dialog.current.scrollTop = 0;
  }

  const picture = (
    <AnalysisImage src={photo.src} alt={`Dronebilde ${index + 1} fra ${dayLabel(day)}`}
      ratio={photo.width / photo.height} green={mode === "green"} opacity={opacity} point={point}>
      {mode === "area" && "under" in photo && (
        <span className="measured-area">
          <span className="image-tag">Median {number(photo.green_percent)} %</span>
        </span>
      )}
      {mode !== "plain" && "under" in photo && <span className="image-tag image-rain"><RainLabel report={report} day={day} /></span>}
    </AnalysisImage>
  );

  return (
    <DialogContent ref={dialog} className="analysis-dialog max-w-[1180px]"
      onKeyDown={event => {
        if (event.defaultPrevented || event.target instanceof HTMLInputElement || event.altKey || event.metaKey) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          adjacent(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}>
      <div className="flex items-center justify-between gap-1 pr-11">
        <div aria-live="polite">
          <p className="text-xs font-medium tabular-nums text-fb-text-secondary">Bilde {index + 1} av {photos.length} · kl. {photo.clock}</p>
          <DialogTitle className="mt-1 text-base sm:text-xl">{dayLabel(day)}</DialogTitle>
        </div>
        <div className="flex sm:gap-1">
          <Button variant="ghost" size="icon" aria-label="Forrige bilde" disabled={index === 0} onClick={() => adjacent(-1)}>
            <ChevronLeft size={19} />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Neste bilde" disabled={index === photos.length - 1} onClick={() => adjacent(1)}>
            <ChevronRight size={19} />
          </Button>
        </div>
      </div>
      <DialogDescription className="sr-only">Dronebilde med målefelt, grønnandel og opplysninger om opptaket.</DialogDescription>
      <div className="photo-layout">
        <div className="min-w-0 space-y-3">
          <button type="button" disabled={mode !== "green"} className="block w-full cursor-crosshair rounded-xl disabled:cursor-default"
              aria-label={mode === "green" ? "Velg en rute for lokal grønnandel" : undefined}
              onClick={event => {
                const rect = event.currentTarget.getBoundingClientRect();
                setPoint(event.detail === 0 ? { x: 0.5, y: 0.5 } : {
                  x: (event.clientX - rect.left) / rect.width,
                  y: (event.clientY - rect.top) / rect.height,
                });
              }}>{picture}</button>
          <div className="layer-tools">
            <div className="layer-picker" role="group" aria-label="Bildevisning">
              {modes.filter(([key]) => key !== "area" || "under" in photo).map(([key, title, Icon]) => (
                <button key={key} type="button" aria-pressed={mode === key} onClick={() => { setPoint(null); setMode(key); }}>
                  <Icon size={16} aria-hidden />{title}
                </button>
              ))}
            </div>
            {mode === "green" && <Strength value={opacity} onChange={setOpacity} />}
          </div>
          {mode === "green" && (
            <>
              <GreenLegend />
              <p className="analysis-note">Trykk i bildet for lokal grønnandel. Fargene viser synlig RGB i visningsbildet.</p>
            </>
          )}
          {mode === "area" && <p className="analysis-note">Rammen viser den midtre firedelen som ble målt i originalfilen.</p>}
        </div>
        {"under" in photo ? <PhotoDetails key={photo.src} photo={photo} report={report} gps={photo}>
          <Button variant="secondary" className="w-full" onClick={onMap}><MapPin size={16} />Vis kamera i kart</Button>
          {onLogin && <Button variant="ghost" onClick={onLogin}>Logg inn for hele arkivet</Button>}
          {onArchive && <Button variant="ghost" onClick={onArchive}>Åpne hele arkivet</Button>}
          {notice && <p role="status" className="analysis-note">{notice}</p>}
        </PhotoDetails> : (
          <div className="space-y-3 text-sm">
            <p>Dronens GPS · {photo.lat.toFixed(6)}° N, {photo.lng.toFixed(6)}° Ø</p>
            <Button variant="secondary" onClick={onMap}><MapPin size={16} />Vis kamera i kart</Button>
          </div>
        )}
      </div>
    </DialogContent>
  );
}
