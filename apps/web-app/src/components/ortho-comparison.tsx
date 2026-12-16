import { useRef, useState, type ReactNode } from "react";
import { Expand, Minus, Plus } from "lucide-react";

import { AnalysisDetails } from "@/components/analysis-details";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { dayLabel, drainage, land, number, sampleGround, type Analysis, type Position, type Report } from "@/lib/library-analysis";

const layers = [
  ["plain", "Foto"], ["terrain", "Terreng"], ["land", "AR5"], ["drainage", "Drenering"],
] as const;
type Layer = (typeof layers)[number][0];
type Slot = "first" | "second";

function ZoomView({ position, children }: { position: Position | null; children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  function changeZoom(value: number) {
    const area = viewport.current;
    if (!area) return;
    const x = position?.x ?? (area.scrollLeft + area.clientWidth / 2) / area.scrollWidth;
    const y = position?.y ?? (area.scrollTop + area.clientHeight / 2) / area.scrollHeight;
    setZoom(value);
    requestAnimationFrame(() => {
      area.scrollLeft = area.scrollWidth * x - area.clientWidth / 2;
      area.scrollTop = area.scrollHeight * y - area.clientHeight / 2;
    });
  }

  return (
    <div className="min-w-0 space-y-2">
      <div ref={viewport} className="max-h-[52dvh] overflow-auto overscroll-contain rounded-xl">
        <div style={{ width: `${zoom * 100}%` }}>{children}</div>
      </div>
      <div className="flex items-center justify-center gap-1">
        <Button variant="ghost" aria-label="Zoom ut" disabled={zoom === 1} onClick={() => changeZoom(zoom - 1)}>
          <Minus size={16} />
        </Button>
        <Button variant="ghost" aria-label="Vis hele utsnittet" onClick={() => changeZoom(1)}>
          <span className="tabular-nums">{zoom}×</span>
        </Button>
        <Button variant="ghost" aria-label="Zoom inn" disabled={zoom >= 6} onClick={() => changeZoom(zoom + 1)}>
          <Plus size={16} />
        </Button>
      </div>
    </div>
  );
}

function Legend({ context, layer }: { context: Report["pair"]["context"]; layer: Layer }) {
  if (layer === "plain") return null;
  if (layer === "terrain") {
    return (
      <p className="max-w-3xl text-sm text-fb-text-secondary">
        Skyggerelieff fra Kartverket DTM1 med beregnet lys fra nordvest.
        Halvparten av meterrutene ligger under {number(context.median_m)} moh.
        De midterste 80 % ligger mellom {number(context.low_m)} og {number(context.high_m)} moh.
      </p>
    );
  }
  const classes = layer === "land" ? land : drainage;
  return (
    <div className="space-y-2 text-sm text-fb-text-secondary">
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {context[layer].map(({ code, cells }) => (
          <li key={code} className="flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-3 rounded-sm border border-black/10" style={{ backgroundColor: classes[code][1] }} />
            {classes[code][0]} · {number(100 * cells / context.cells)} %
          </li>
        ))}
      </ul>
      <p>{layer === "land"
        ? "Arealtype fra NIBIO AR5. Uklare kartfarger er grå."
        : "Naturlig drenering fra NIBIO. Kartet sier ikke om grøftene virker eller hvor det sto vann."}</p>
    </div>
  );
}

export function OrthoComparison({ analysis }: { analysis: Pick<Analysis, "images" | "report"> }) {
  const { report, images } = analysis;
  const { first, second, context, metrics } = report.pair;
  const [layer, setLayer] = useState<Layer>("plain");
  const [strength, setStrength] = useState({ plain: 0, terrain: 72, land: 38, drainage: 38 });
  const opacity = strength[layer];
  const [position, setPosition] = useState<Position | null>(null);
  const sample = position && sampleGround(report.pair.samples, position);
  const [expanded, setExpanded] = useState<Slot | null>(null);

  function controls() {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Vis kartlag">
            {layers.map(([key, title]) => (
              <button type="button" key={key} aria-pressed={layer === key}
                onClick={() => setLayer(key)}
                className="min-h-10 rounded-lg px-2.5 text-sm font-medium text-fb-text-secondary aria-pressed:bg-fb-text-primary aria-pressed:text-fb-surface-base">
                {title}
              </button>
            ))}
          </div>
          {layer !== "plain" && (
            <label className="flex items-center gap-3 text-sm text-fb-text-secondary">Kartstyrke
              <input type="range" min="0" max="100" value={opacity} className="accent-fb-text-primary" onChange={(event) => setStrength({ ...strength, [layer]: Number(event.currentTarget.value) })} />
              <span className="w-10 tabular-nums">{opacity} %</span>
            </label>
          )}
        </div>
        <Legend context={context} layer={layer} />
      </div>
    );
  }

  function image(slot: Slot) {
    return (
      <span className="relative isolate block overflow-hidden rounded-xl bg-white ring-1 ring-inset ring-fb-border-subtle">
        <img src={images[slot]} alt={`Ortofoto fra ${dayLabel(report.pair[slot].day)}`} draggable={false} className="block w-full" />
        {layer !== "plain" && (
          <img src={images[layer]} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" style={{ opacity: opacity / 100, mixBlendMode: layer === "terrain" ? "soft-light" : "normal" }} />
        )}
      </span>
    );
  }

  return (
    <section className="space-y-4" aria-labelledby="ortho-comparison">
      <h2 id="ortho-comparison" className="text-lg font-semibold">Samme utsnitt, to datoer</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {(["first", "second"] as const).map((slot) => (
          <button key={slot} type="button" className="min-w-0 space-y-2 text-left" onClick={() => setExpanded(slot)}
            aria-label={`Forstørr ortofoto fra ${dayLabel(report.pair[slot].day)}`}>
            {image(slot)}
            <span className="flex items-center justify-between gap-2 text-sm font-medium">
              {dayLabel(report.pair[slot].day)}
              <Expand aria-hidden className="h-4 w-4 text-fb-text-secondary" />
            </span>
          </button>
        ))}
      </div>
      <div className="space-y-1 leading-relaxed">
        <h3 className="font-semibold">{metrics.stable === 0 && metrics.simultaneous === 0
          ? "Ingen stabile avvik i denne testen"
          : `${metrics.simultaneous} ${metrics.simultaneous === 1 ? "rute" : "ruter"} med utslag på begge datoene`}</h3>
        <p className="text-sm text-fb-text-secondary">{metrics.simultaneous === 0
          ? "Mørke partier i det første bildet falt ikke sammen med lav grønnandel i det andre ved de valgte grensene. Det betyr ikke at jordet er problemfritt."
          : "Fargeforskjellene gir steder å undersøke. Årsaken må sjekkes i felt."}</p>
      </div>
      {controls()}
      {(layer === "land" || layer === "drainage") && (
        <p className="text-sm text-fb-text-secondary">Kartfargene vises bare der hele meterruter har bildedekning fra begge datoene.</p>
      )}
      <AnalysisDetails report={report} />
      <Dialog open={expanded !== null} onOpenChange={(open) => { if (!open) setExpanded(null); }}>
        {expanded && (
          <DialogContent className="max-h-[92dvh] max-w-5xl grid-cols-[minmax(0,1fr)] overflow-y-auto p-4 sm:p-6">
            <DialogTitle className="pr-10">Sammenlign ortofoto</DialogTitle>
            <DialogDescription className="sr-only">Bytt mellom to datoer med samme utsnitt og legg kart over bildet.</DialogDescription>
            <div className="flex flex-wrap gap-1">
              {[first, second].map(({ day }, i) => {
                const slot = i === 0 ? "first" : "second";
                return (
                  <button type="button" key={day} onClick={() => setExpanded(slot)} aria-pressed={expanded === slot}
                    className="min-h-10 rounded-lg px-2 text-sm font-medium aria-pressed:bg-fb-surface-ghost">
                    {dayLabel(day)}
                  </button>
                );
              })}
            </div>
            <ZoomView position={position}>
              <button
                type="button" className="relative block w-full cursor-crosshair rounded-xl" aria-label="Velg et målepunkt i ortofotoet"
                aria-describedby="point-instructions"
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  setPosition(event.detail === 0 ? { x: 0.5, y: 0.5 } : {
                    x: (event.clientX - rect.left) / rect.width,
                    y: (event.clientY - rect.top) / rect.height,
                  });
                }}
                onKeyDown={(event) => {
                  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
                  event.preventDefault();
                  const p = position ?? { x: 0.5, y: 0.5 };
                  const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
                  const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
                  const { span_x, span_y } = report.pair.samples;
                  setPosition({
                    x: Math.min(1, Math.max(0, p.x + dx / span_x)),
                    y: Math.min(1, Math.max(0, p.y + dy / span_y)),
                  });
                }}
              >
                {image(expanded)}
                {position && (
                  <span aria-hidden className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ring-1 ring-black"
                    style={{ left: `${position.x * 100}%`, top: `${position.y * 100}%` }} />
                )}
              </button>
            </ZoomView>
            <div className="space-y-1 text-sm">
              <p id="point-instructions" className="text-fb-text-secondary">Velg et sted i bildet. Punktet følger med når du bytter dato. Forstørr med +. Piltastene flytter punktet én meter.</p>
              <p aria-live="polite" className="font-medium">
                {sample ? `${number(sample.height)} moh. · ${number(sample.slope)}° helning · ${sample.land} · ${sample.drainage.toLocaleLowerCase("nb-NO")}`
                  : position ? "Ingen hel meterrute med gyldig RGB fra begge datoene her." : null}
              </p>
            </div>
            {controls()}
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
