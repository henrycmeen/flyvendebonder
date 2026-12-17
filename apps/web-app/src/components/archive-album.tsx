import { useEffect, useState } from "react";

import { AlbumPage, type AlbumPhoto } from "@/components/album-page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { dayLabel } from "@/lib/library-analysis";
import type { LibraryView } from "@/lib/library-view";

interface Entry {
  id: string;
  day: string;
  clock: string;
}

function albumPhoto(entry: Entry): AlbumPhoto {
  if (!/^[A-Za-z0-9_-]{24}$/.test(entry.id) || !/^\d{4}-\d\d-\d\d$/.test(entry.day) ||
      !/^\d\d:\d\d$/.test(entry.clock)) throw new Error();
  const prefix = "/archive/images/" + entry.id;
  return {
    id: entry.id, title: `Arkivbilde fra ${dayLabel(entry.day)} kl. ${entry.clock}`,
    captured_date: entry.day, captured_at: entry.day + "T" + entry.clock,
    thumbnail_url: prefix + "/thumb", image_url: prefix + "/view",
  };
}

interface Props {
  onChange: (view: LibraryView) => void;
  onLock: () => void;
  onRecheck: () => void;
  onLogout: () => void;
}

export function ArchiveAlbum({ onLock, onLogout, onChange, onRecheck }: Props) {
  const [photos, setPhotos] = useState<AlbumPhoto[]>([]);
  const [visible, setVisible] = useState<AlbumPhoto[]>([]);
  const [index, setIndex] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const selected = index === null ? undefined : visible[index];

  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/archive/photos", {
      signal: ctrl.signal, cache: "no-store", credentials: "same-origin", redirect: "error",
      headers: { "X-Archive-Action": "photos" },
    })
      .then(async response => {
        if (ctrl.signal.aborted) return;
        if ([401, 403].includes(response.status)) { onLock(); return; }
        if (!response.ok) throw new Error();
        const list: Entry[] = await response.json();
        if (!Array.isArray(list) || !list.length) throw new Error();
        if (!ctrl.signal.aborted) setPhotos(list.map(albumPhoto));
      }).catch(() => { if (!ctrl.signal.aborted) setFailed(true); });
    return () => ctrl.abort();
  }, [onLock, attempt]);

  const unavailable = () => {
    setIndex(null);
    setPhotos([]);
    setVisible([]);
    setFailed(true);
    onRecheck();
  };

  const move = (step: number) => {
    if (index !== null && visible[index + step]) setIndex(index + step);
  };

  return (
    <>
      <AlbumPage readOnly title="Bildearkiv" photos={photos} availableYears={[]}
        isLoading={!failed && !photos.length} isLoadingMore={false} loadFailed={failed} hasMore={false}
        onChangeLibraryView={onChange} onOpenPhoto={(id, list) => {
          setVisible(list);
          setIndex(list.findIndex(item => item.id === id));
        }}
        onImageError={unavailable} onLoadMore={() => { setFailed(false); setAttempt(value => value + 1); }}
        actions={<Button variant="outline" onClick={onLogout}>Logg ut</Button>} />
      <Dialog open={!!selected} onOpenChange={value => { if (!value) setIndex(null); }}>
        {selected && index !== null && (
          <DialogContent className="analysis-dialog max-w-5xl" onKeyDown={event => {
            if (event.key === "ArrowLeft") move(-1);
            if (event.key === "ArrowRight") move(1);
          }}>
            <DialogTitle className="pr-10 text-base">{selected.title}</DialogTitle>
            <DialogDescription className="sr-only">Privat lesekopi fra bildearkivet.</DialogDescription>
            <img key={selected.id} src={selected.image_url!} alt={selected.title} referrerPolicy="no-referrer"
              onError={unavailable} className="max-h-[65dvh] w-full rounded-xl bg-fb-surface-ghost object-contain" />
            <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
              <Button variant="outline" disabled={index === 0} onClick={() => move(-1)}>Forrige</Button>
              <span>{index + 1} av {visible.length}</span>
              <Button variant="outline" disabled={index === visible.length - 1} onClick={() => move(1)}>Neste</Button>
              <Button variant="ghost" onClick={onLogout}>Logg ut</Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
