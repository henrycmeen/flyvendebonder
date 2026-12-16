import { lazy, Suspense, useEffect, useState } from "react";
import { Images, Map as MapIcon, MapPin } from "lucide-react";

import { PhotoDetails } from "@/components/analysis-details";
import { LibraryNavigation } from "@/components/library-navigation";
import { OrthoComparison } from "@/components/ortho-comparison";
import { OrthophotoPage } from "@/components/orthophoto-page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PageShell } from "@/components/ui/layout-primitives";
import { dayLabel } from "@/lib/library-analysis";
import { isLibraryView, type LibraryView } from "@/lib/library-view";
import { openLibrary, type PublishedPhoto, type ReaderData } from "@/lib/reader";

type View = LibraryView | "map";
const ReaderMap = lazy(() => import("@/components/reader-map").then(module => ({ default: module.ReaderMap })));

function initialView(): View {
  const view = new URLSearchParams(location.search).get("view");
  return view === "map" || isLibraryView(view) ? view : "analysis";
}

function PhotoGrid({ photos, onSelect }: { photos: PublishedPhoto[]; onSelect: (photo: PublishedPhoto) => void }) {
  const days = [...new Set(photos.map(photo => photo.day))].sort().reverse();
  if (!days.length) return <p>Det er ingen enkeltbilder i denne visningen.</p>;
  return (
    <div className="space-y-7">
      {days.map(day => (
        <section key={day} className="space-y-3">
          <h2 className="text-base font-semibold">{dayLabel(day)}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {photos.filter(photo => photo.day === day).map(photo => (
              <button key={photo.index} className="group space-y-2 rounded-xl text-left" onClick={() => onSelect(photo)}
                aria-label={`Åpne bilde ${photo.index + 1}, ${dayLabel(day)} kl. ${photo.clock}`}>
                <img src={photo.thumb} loading="lazy" alt=""
                  className="aspect-[4/3] w-full rounded-xl bg-fb-surface-ghost object-cover group-hover:opacity-90" />
                <span className="flex items-center justify-between gap-1 px-1 text-sm tabular-nums">
                  {photo.clock}<span className="text-xs text-fb-text-secondary">Bilde {photo.index + 1}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Library({ data }: { data: ReaderData }) {
  const [view, setView] = useState<View>(initialView);
  const [selected, select] = useState<PublishedPhoto | null>(null);
  const [focus, setFocus] = useState<{ layer?: string; photo?: PublishedPhoto }>({});
  const [lastTab, setLastTab] = useState<LibraryView>(view === "map" ? "album" : view);

  useEffect(() => {
    const back = () => { select(null); setView(initialView()); };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  const go = (next: View) => {
    select(null);
    if (next === view) return;
    if (view !== "map") setLastTab(view);
    history.pushState(null, "", "?view=" + next);
    setView(next);
  };
  const map = (target: typeof focus = {}) => { setFocus(target); go("map"); };
  const adjacent = (step: number) => {
    if (selected) select(data.photos[selected.index + step] ?? selected);
  };
  return (
    <div className="flex h-dvh flex-col bg-fb-surface-base text-fb-text-primary">
      <header className="border-b border-fb-border-subtle">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-1 px-2 py-2 sm:px-6">
          <div className="flex items-center gap-2 font-medium">
            <img width="32" height="32" src="/app/flyvendebonder-logo.svg" alt="Flyvendebønder" />
            <span className="hidden sm:inline">Flyvendebønder</span>
            <span className="text-sm text-fb-text-secondary">{data.year}</span>
          </div>
          <nav className="flex gap-1" aria-label="Hovedmeny">
            <Button variant={view === "map" ? "secondary" : "ghost"} aria-current={view === "map" ? "page" : undefined}
              onClick={() => { if (view !== "map") map(); }}><MapIcon size={16} />Kart</Button>
            <Button variant={view !== "map" ? "secondary" : "ghost"} aria-current={view !== "map" ? "page" : undefined}
              onClick={() => { if (view === "map") go(lastTab); }}><Images size={16} />Bibliotek</Button>
          </nav>
        </div>
      </header>
      <main className="relative min-h-0 flex-1">
        {view === "map" ? (
          <Suspense fallback={<p role="status" className="p-6">Åpner kartet …</p>}>
            <ReaderMap key={focus.photo?.index ?? focus.layer ?? "all"} data={data} focus={focus} onSelect={select} />
          </Suspense>
        ) : view === "orthophotos" ? (
          <OrthophotoPage overlays={data.overlays} onChangeLibraryView={go} onOpenInMap={layer => map({ layer })} />
        ) : (
          <div key={view} className="absolute inset-0 overflow-y-auto px-3 pb-8 pt-4 sm:px-6 sm:pt-6">
            <PageShell maxWidth="wide" className="space-y-6 px-0 pb-4">
              <h1 className="text-xl font-semibold tracking-tight">Bibliotek</h1>
              <LibraryNavigation active={view} onChange={go} />
              {view === "analysis" && (
                <>
                  <OrthoComparison analysis={data} />
                  <h2 className="text-lg font-semibold">Enkeltbilder med analyser ({data.photos.length})</h2>
                </>
              )}
              <PhotoGrid photos={data.photos} onSelect={select} />
            </PageShell>
          </div>
        )}
      </main>
      <Dialog open={!!selected} onOpenChange={open => { if (!open) select(null); }}>
        {selected && (
          <DialogContent className="max-h-[94dvh] max-w-5xl grid-cols-[minmax(0,1fr)] overflow-y-auto p-4 sm:p-6"
            onKeyDown={event => {
              if (event.key === "ArrowLeft") adjacent(-1);
              if (event.key === "ArrowRight") adjacent(1);
            }}>
            <DialogTitle className="pr-9">{dayLabel(selected.day)} kl. {selected.clock}</DialogTitle>
            <DialogDescription className="sr-only">Dronebilde, kameraets GPS-posisjon og målinger</DialogDescription>
            <img src={selected.src} className="max-h-[54dvh] w-full rounded-lg bg-fb-surface-ghost object-contain"
              alt={`Dronebilde ${selected.index + 1} fra ${dayLabel(selected.day)}`} />
            <div className="flex items-center justify-between gap-1">
              <Button variant="outline" disabled={selected.index === 0} onClick={() => adjacent(-1)}>Forrige</Button>
              <span className="text-sm tabular-nums">{selected.index + 1} av {data.photos.length}</span>
              <Button variant="outline" disabled={selected.index === data.photos.length - 1} onClick={() => adjacent(1)}>Neste</Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="tabular-nums">Dronens GPS · {Math.abs(selected.lat).toFixed(6)}° {selected.lat < 0 ? "S" : "N"},{" "}
                {Math.abs(selected.lng).toFixed(6)}° {selected.lng < 0 ? "V" : "Ø"}</span>
              <Button variant="secondary" onClick={() => map({ photo: selected })}><MapPin size={16} />Vis i kart</Button>
            </div>
            <PhotoDetails report={data.report} photo={selected} />
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

export function Reader() {
  const [data, setData] = useState<ReaderData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    openLibrary(controller.signal).then(setData).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, []);
  if (data) return <Library data={data} />;
  return (
    <main className="mx-auto max-w-md space-y-3 p-6">
      {failed ? <>
        <h1 className="text-lg font-semibold">Biblioteket er utilgjengelig</h1>
        <p>Kunne ikke hente en komplett visning av bildene og kartet.</p>
        <Button variant="outline" onClick={() => location.reload()}>Prøv på nytt</Button>
      </> : <p role="status">Henter biblioteket …</p>}
    </main>
  );
}
