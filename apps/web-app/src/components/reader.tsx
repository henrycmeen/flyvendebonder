import { lazy, Suspense, useEffect, useMemo, useState } from "react";

import { Archive, LogIn, LogOut } from "lucide-react";

import { ArchiveAlbum } from "@/components/archive-album";
import { AlbumPage } from "@/components/album-page";
import { LibraryNavigation } from "@/components/library-navigation";
import { OrthoComparison } from "@/components/ortho-comparison";
import { OrthophotoPage } from "@/components/orthophoto-page";
import { PhotoDialog } from "@/components/photo-dialog";
import { ReaderNavigation, type ReaderView } from "@/components/reader-navigation";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { PageShell } from "@/components/ui/layout-primitives";
import { MobileDock, SidebarInset, SidebarMenuButton, SidebarProvider } from "@/components/ui/sidebar";
import { useArchive } from "@/hooks/use-archive";
import { PageControlsContext } from "@/hooks/use-page-controls";
import { dayLabel } from "@/lib/library-analysis";
import { isLibraryView } from "@/lib/library-view";
import { openLibrary, type PublishedPhoto, type ReaderData } from "@/lib/reader";

const ReaderMap = lazy(() => import("@/components/reader-map").then(module => ({ default: module.ReaderMap })));

function initialView(): ReaderView {
  const view = new URLSearchParams(location.search).get("view");
  return isLibraryView(view) ? view : "map";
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
  const archive = useArchive();
  const { setOpen: setArchiveOpen } = archive;
  const [view, setView] = useState<ReaderView>(initialView);
  const [albumOrder, setAlbumOrder] = useState<PublishedPhoto[]>([]);
  const [selected, select] = useState<PublishedPhoto | null>(null);
  const [focus, setFocus] = useState<{ layer?: string; photo?: PublishedPhoto }>({});
  const [filters, showFilters] = useState(false);
  const [controls, setControls] = useState<HTMLElement | null>(null);
  const [spinning, setSpinning] = useState(false);
  const analyzed = useMemo(() => data.photos.filter(photo => "under" in photo), [data]);
  const photos = useMemo(() => data.photos.map(photo => ({
    id: String(photo.index), captured_date: photo.day, captured_at: photo.day + "T" + photo.clock,
    title: `Bilde ${photo.index + 1}, ${dayLabel(photo.day)} kl. ${photo.clock}`,
    thumbnail_url: photo.thumb, image_url: photo.src,
  })), [data]);

  useEffect(() => {
    if (!spinning) return;
    const timer = window.setTimeout(() => setSpinning(false), 650);
    return () => window.clearTimeout(timer);
  }, [spinning]);

  useEffect(() => {
    const back = () => { select(null); showFilters(false); setArchiveOpen(false); setView(initialView()); };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [setArchiveOpen]);

  const go = (next: ReaderView) => {
    select(null);
    setArchiveOpen(false);
    showFilters(false);
    if (next === view) return;
    history.pushState(null, "", "?view=" + next);
    setView(next);
  };
  const openArchive = () => { go("album"); setArchiveOpen(true); };
  const signedIn = archive.session === "member";
  const archiveTitle = archive.session === "guest" ? "Logg inn" : archive.session === "logout-failed" ? "Prøv å logge ut" : "Logg ut";
  const map = (target: typeof focus) => { setFocus(target); go("map"); };
  const toggleFilters = () => showFilters(value => !value);
  const dock = <MobileDock activeView={view} onChangeView={go} onOpenMapFilters={toggleFilters} />;

  return (
    <div className="map-ui-standard relative h-dvh overflow-hidden bg-canvas text-fb-text-primary">
      <SidebarProvider>
        <PageControlsContext.Provider value={controls}>
          <div className="flex h-full overflow-hidden">
            <ReaderNavigation view={view} onChange={go} onFilters={toggleFilters} spinning={spinning}>
              {archive.session !== "off" && (
                <>
                  {signedIn && <SidebarMenuButton closeOnClick active={archive.open} onClick={openArchive}
                    aria-label="Hele bildearkivet" className="fb-sidebar-menu-button h-11 rounded-xl px-3.5">
                    <span className="inline-grid h-8 w-8 shrink-0 place-items-center"><Archive size={17} /></span>
                    <span className="fb-sidebar-label">Hele bildearkivet</span>
                  </SidebarMenuButton>}
                  <SidebarMenuButton closeOnClick aria-label={archiveTitle} className="fb-sidebar-settings-trigger h-11 rounded-xl px-3.5"
                    onClick={archive.session === "guest" ? archive.login : archive.logout}>
                    <span className="inline-grid h-8 w-8 shrink-0 place-items-center">
                      {archive.session === "guest" ? <LogIn size={17} /> : <LogOut size={17} />}
                    </span>
                    <span className="fb-sidebar-label">{archiveTitle}</span>
                  </SidebarMenuButton>
                </>
              )}
            </ReaderNavigation>
            <SidebarInset className="bg-canvas md:p-3 md:pl-0">
              <div data-view={view} className={`fb-app-content relative h-full overflow-hidden md:rounded-[28px] md:bg-[color:var(--fb-surface-ghost)]/28 ${isLibraryView(view) ? "md:border md:border-fb-border-subtle/80" : ""}`}>
                {archive.notice && !selected && (
                  <div role="status" className="absolute left-1/2 top-5 z-[980] flex w-[min(90%,28rem)] -translate-x-1/2 items-center gap-3 rounded-xl bg-white p-3 text-sm shadow-fb-floating">
                    {archive.notice}
                    <Button size="sm" variant="ghost" onClick={() => archive.setNotice("")}>Lukk</Button>
                  </div>
                )}
                {view !== "map" && (
                  <div className="fb-mobile-control-surface">
                    <div id="fb-mobile-page-controls" ref={setControls} />
                    {dock}
                  </div>
                )}
                {view === "map" ? (
                  <Suspense fallback={<p role="status" className="p-6">Åpner kartet …</p>}>
                    <ReaderMap key={focus.photo?.index ?? focus.layer ?? "all"} data={data} focus={focus} onSelect={select}
                      expanded={filters} onExpand={showFilters} dock={dock} />
                  </Suspense>
                ) : view === "album" && archive.open ? (
                  <ArchiveAlbum onLock={archive.lock} onRecheck={archive.refresh} onChange={go} onLogout={archive.logout} />
                ) : view === "album" ? (
                  <AlbumPage readOnly availableYears={data.years} photos={photos}
                    actions={signedIn ? <Button variant="outline" onClick={openArchive}>Hele arkivet</Button>
                      : archive.session === "guest" && <Button variant="outline" onClick={archive.login}>Logg inn</Button>}
                    isLoading={false} isLoadingMore={false} hasMore={false} loadFailed={false}
                    onOpenPhoto={(id, visible) => {
                      setAlbumOrder(visible.map(item => data.photos[Number(item.id)]));
                      select(data.photos[Number(id)]);
                    }}
                    onScrollActivity={() => setSpinning(true)} onChangeLibraryView={go} />
                ) : view === "orthophotos" ? (
                  <OrthophotoPage overlays={data.overlays} onChangeLibraryView={go} onOpenInMap={layer => map({ layer })} />
                ) : (
                  <div className="absolute inset-0 overflow-y-auto bg-fb-surface-base px-3 pb-8 pt-4 sm:px-6 sm:pt-6">
                    <PageShell maxWidth="wide" className="space-y-4 px-0 pb-4">
                      <h1 className="py-1 text-xl font-semibold tracking-tight sm:text-2xl">Bibliotek</h1>
                      <LibraryNavigation active={view} onChange={go} />
                      <OrthoComparison analysis={data} />
                      <h2 className="text-lg font-semibold">Enkeltbilder med analyser ({analyzed.length})</h2>
                      <PhotoGrid photos={analyzed} onSelect={select} />
                    </PageShell>
                  </div>
                )}
              </div>
            </SidebarInset>
          </div>
        </PageControlsContext.Provider>
      </SidebarProvider>
      <Dialog open={!!selected} onOpenChange={open => { if (!open) select(null); }}>
        {selected && <PhotoDialog photo={selected} photos={view === "album" ? albumOrder : view === "analysis" ? analyzed : data.photos} report={data.report} onSelect={select} onMap={() => map({ photo: selected })}
          onLogin={archive.session === "guest" ? archive.login : undefined}
          onArchive={signedIn ? openArchive : undefined} notice={archive.notice} />}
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
