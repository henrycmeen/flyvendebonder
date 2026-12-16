import { useEffect, useState } from "react";

import { PhotoDetails } from "@/components/analysis-details";
import { LibraryNavigation } from "@/components/library-navigation";
import { OrthoComparison } from "@/components/ortho-comparison";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { PageShell } from "@/components/ui/layout-primitives";
import { ApiError, apiGet } from "@/lib/api";
import { dayLabel, matchesLibrary, type Analysis } from "@/lib/library-analysis";
import type { LibraryView } from "@/lib/library-view";

interface PageProps {
  propertyId?: number;
  openAccess: boolean;
  onChangeLibraryView: (view: LibraryView) => void;
}

function PhotoReadings({ analysis }: { analysis: Analysis }) {
  const { images, report } = analysis;
  const [selected, setSelected] = useState<number | null>(null);
  const days = [...new Set(report.photos.map((photo) => photo.day))].sort();
  const photo = selected === null ? undefined : report.photos[selected];

  return (
    <section className="space-y-5" aria-labelledby="analysed-photos">
      <h2 id="analysed-photos" className="text-lg font-semibold">Enkeltbilder ({report.photos.length})</h2>
      {!days.length && <p>Ingen enkeltbilder er koblet til verifiserte originaler ennå.</p>}
      {days.map((day) => (
        <section key={day} className="space-y-2">
          <h3 className="font-medium">{dayLabel(day)}</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {report.photos.map((item, i) => item.day === day && (
              <button key={i} type="button" className="space-y-1.5 text-left" onClick={() => setSelected(i)}
                aria-label={`Åpne bilde ${i + 1}, ${dayLabel(day)} kl. ${item.clock}`}>
                <img src={images[`photo${i}`]} loading="lazy" alt="" className="aspect-video w-full rounded-lg bg-fb-surface-ghost object-cover" />
                <span className="block text-sm tabular-nums">{item.clock}</span>
                <span className="block text-xs text-fb-text-secondary">{item.target ? "Anslått motivpunkt" : "Kun droneposisjon"}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      <Dialog open={photo !== undefined} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        {photo && selected !== null && (
          <DialogContent className="max-h-[92dvh] overflow-y-auto p-4 sm:p-6">
            <DialogTitle className="pr-9">{dayLabel(photo.day)} kl. {photo.clock}</DialogTitle>
            <DialogDescription className="sr-only">Bilde med målinger fra originalen og kartdata for opptaket.</DialogDescription>
            <img src={images[`photo${selected}`]} className="max-h-[44dvh] w-full rounded-lg object-contain"
              alt={`Dronebilde ${selected + 1} fra ${dayLabel(photo.day)}`} />
            <div className="flex items-center justify-between">
              <Button variant="outline" disabled={selected === 0} onClick={() => setSelected(selected - 1)}>Forrige</Button>
              <span className="text-sm tabular-nums" aria-live="polite">{selected + 1} av {report.photos.length}</span>
              <Button variant="outline" disabled={selected === report.photos.length - 1} onClick={() => setSelected(selected + 1)}>Neste</Button>
            </div>
            <PhotoDetails report={report} photo={photo} />
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}

function PrivateReport({ propertyId }: { propertyId: number }) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void apiGet<Analysis>("/api/v1/library/analysis", {
      signal, cache: false, dedupe: false, retries: 0, timeoutMs: 30000,
    }).then(({ data }) => {
      if (signal.aborted) return;
      if (matchesLibrary(data, propertyId)) setAnalysis(data);
      else setStatus(409);
    }).catch((error) => {
      if (!signal.aborted) setStatus(error instanceof ApiError ? error.status : 500);
    });
    return () => controller.abort();
  }, [propertyId, attempt]);

  if (analysis?.property_id === propertyId) {
    return (
      <>
        <OrthoComparison analysis={analysis} />
        <PhotoReadings analysis={analysis} />
      </>
    );
  }
  if (status === null) return <p role="status">Henter bilder og analyser …</p>;
  if (status === 404) return <EmptyState title="Ingen analyser for denne eiendommen" description="Her vises bilder når originalene er kontrollert og koblet til eiendommen." />;
  if (status === 401 || status === 403) return <EmptyState title="Analysene er private" description="Logg inn som eier av gården for å se dem." />;
  if (status === 409) return <EmptyState title="Kildene må kontrolleres" description="Bildene og rapporten kan ikke kobles sikkert. Analysene er skjult til kildene er verifisert på nytt." />;
  return (
    <EmptyState title="Kunne ikke hente analysene" description="Kontroller forbindelsen og prøv igjen."
      actions={<Button variant="outline" onClick={() => { setStatus(null); setAttempt(attempt + 1); }}>Prøv igjen</Button>} />
  );
}

export function AnalysisPage({ propertyId, openAccess, onChangeLibraryView }: PageProps) {
  return (
    <div className="pointer-events-auto absolute inset-0 z-[620] overflow-y-auto">
      <div className="min-h-full bg-fb-surface-base px-3 pb-8 pt-4 text-fb-text-primary sm:px-6 sm:pt-6">
        <PageShell maxWidth="wide" className="space-y-6 px-0 pb-4">
          <h1 className="text-xl font-semibold tracking-tight">Bibliotek</h1>
          <LibraryNavigation active="analysis" onChange={onChangeLibraryView} />
          {openAccess ? (
            <EmptyState title="Analysene er private" description="Denne visningen krever personlig innlogging. Analysene er skjult i åpen modus." />
          ) : propertyId === undefined ? (
            <EmptyState title="Ingen aktiv eiendom" description="Analysene vises når en eiendom er knyttet til profilen din." />
          ) : <PrivateReport propertyId={propertyId} />}
        </PageShell>
      </div>
    </div>
  );
}
