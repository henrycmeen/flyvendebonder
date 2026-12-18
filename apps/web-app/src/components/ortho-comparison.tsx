import { useRef, useState, type ReactNode } from "react";
import { Expand, Minus, Plus } from "lucide-react";

import { AnalysisImage, GreenLegend, RainLabel, Strength } from "@/components/analysis-image";
import { AnalysisDetails } from "@/components/analysis-details";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { dayLabel, drainage, land, number, sampleGround, type Analysis, type Position, type Report } from "@/lib/library-analysis";

const layers = [
  ["plain", "Original"], ["green", "Grønnandel"], ["drainage", "Drenering"], ["terrain", "Terreng"], ["land", "AR5"],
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
  if (layer === "green") return <GreenLegend />;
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
        : "NIBIO · kartlagt naturlig drenering. Jordfuktighet og tilstand på grøftene er ukjent."}</p>
    </div>
  );
}

export function OrthoComparison({ analysis }: { analysis: Pick<Analysis, "images" | "report"> }) {
  const { report, images } = analysis;
  const { first, second, context, metrics, samples } = report.pair;
  const [layer, setLayer] = useState<Layer>("plain");
  const [strength, setStrength] = useState({ plain: 0, green: 62, terrain: 72, land: 38, drainage: 52 });
  const opacity = strength[layer];
  const [position, setPosition] = useState<Position | null>(null);
  const sample = position && sampleGround(report.pair.samples, position);
  const [expanded, setExpanded] = useState<Slot | null>(null);

  function controls() {
    return (
      <div className="layer-tools">
        <div className="layer-picker comparison-picker" role="group" aria-label="Vis kartlag">
          {layers.map(([key, title]) => (
            <button key={key} type="button" aria-pressed={layer === key} onClick={() => setLayer(key)}>{title}</button>
          ))}
        </div>
        {layer !== "plain" && <Strength value={opacity} onChange={value => setStrength({ ...strength, [layer]: value })} />}
      </div>
    );
  }

  function image(slot: Slot, inspect = false) {
    return (
      <AnalysisImage src={images[slot]} alt={`Ortofoto fra ${dayLabel(report.pair[slot].day)}`}
        ratio={samples.span_x / samples.span_y} green={layer === "green"} opacity={opacity} point={inspect ? position : null}>
        {layer !== "plain" && layer !== "green" && (
          <img key={layer} src={images[layer]} alt="" draggable={false} className="image-overlay"
            style={{ opacity: opacity / 100, mixBlendMode: layer === "terrain" ? "soft-light" : "normal" }} />
        )}
      </AnalysisImage>
    );
  }

  return (
    <section className="space-y-4" aria-labelledby="ortho-comparison">
      <h2 id="ortho-comparison" className="text-lg font-semibold">Samme utsnitt, to datoer</h2>
      {controls()}
      <div className="grid gap-4 sm:grid-cols-2">
        {(["first", "second"] as const).map(slot => (
          <button key={slot} type="button" className="min-w-0 space-y-2 rounded-xl text-left" onClick={() => setExpanded(slot)}
            aria-label={`Forstørr ortofoto fra ${dayLabel(report.pair[slot].day)}`}>
            {image(slot)}
            <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm font-medium">
              <span className="inline-flex items-center gap-2">{dayLabel(report.pair[slot].day)}<Expand aria-hidden size={14} /></span>
              <RainLabel report={report} day={report.pair[slot].day} />
            </span>
          </button>
        ))}
      </div>
      <Legend context={context} layer={layer} />
      <p className="analysis-note">Nedbør ved MET {report.stations.rain} de tre siste hele døgnene før hvert opptak.
        {(layer === "land" || layer === "drainage") && " Kartfarger krever hele meterruter med gyldige bilder fra begge datoer."}</p>
      <dl className="reading-stats comparison-stats">
        <div><dt>Felles gyldig RGB</dt><dd>{number(metrics.common_daa, 2)} <small>daa</small></dd></div>
        <div><dt>Med nabodekning</dt><dd>{number(metrics.neighbor_cells)} <small>ruter</small></dd></div>
        <div><dt>Utslag begge dager</dt><dd>{number(metrics.simultaneous)} <small>ruter</small></dd></div>
        <div><dt>Stabile utslag</dt><dd>{number(metrics.stable)} <small>ruter</small></dd></div>
      </dl>
      <p className="text-sm">{metrics.stable === 0 && metrics.simultaneous === 0
        ? <><strong>Ingen stabile avvik i denne testen.</strong> Det betyr ikke at jordet er problemfritt.</>
        : "Årsaken til fargeforskjellene må undersøkes i felt."}</p>
      <AnalysisDetails report={report} />
      <Dialog open={expanded !== null} onOpenChange={(open) => { if (!open) setExpanded(null); }}>
        {expanded && (
          <DialogContent className="analysis-dialog max-w-5xl">
            <DialogTitle className="pr-10">Sammenlign ortofoto</DialogTitle>
            <DialogDescription className="sr-only">Bytt mellom to datoer med samme utsnitt og legg kart over bildet.</DialogDescription>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="layer-picker" role="group" aria-label="Opptaksdato">
              {[first, second].map(({ day }, i) => {
                const slot = i === 0 ? "first" : "second";
                return (
                  <button type="button" key={day} onClick={() => setExpanded(slot)} aria-pressed={expanded === slot}
                  >
                    {dayLabel(day)}
                  </button>
                );
              })}
              </div>
              <RainLabel report={report} day={report.pair[expanded].day} />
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
                {image(expanded, true)}
              </button>
            </ZoomView>
            {controls()}
            <Legend context={context} layer={layer} />
            <div className="text-sm" aria-live="polite">
              {sample ? (
                <dl className="reading-stats comparison-stats">
                  <div><dt>Høyde</dt><dd>{number(sample.height)} <small>moh.</small></dd></div>
                  <div><dt>Helning</dt><dd>{number(sample.slope)}°</dd></div>
                  <div><dt>NIBIO AR5</dt><dd>{sample.land}</dd></div>
                  <div><dt>Naturlig drenering</dt><dd>{sample.drainage}</dd></div>
                </dl>
              ) : position && "Ingen hel meterrute med gyldig RGB fra begge datoene her."}
            </div>
            <p id="point-instructions" className="analysis-note">
              Velg et punkt i bildet. Punktet følger med ved datobytte. Piltastene flytter det én meter.
              Nedbør er målt ved MET {report.stations.rain} før opptaket.
            </p>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
