import { useEffect, useRef, useState, type ReactNode } from "react";
import { Droplets } from "lucide-react";

import "./analysis-visuals.css";

import { cellSize, greenBreaks, greenColors, paintGreen, type GreenGrid } from "@/lib/green-share";
import { number, type Position, type Report } from "@/lib/library-analysis";

export function GreenLegend() {
  return (
    <div className="rgb-legend">
      <div className="flex justify-between gap-2">
        <strong>Grønnandel (%)</strong>
        <span>Visningsbilde · {cellSize} × {cellSize} piksler</span>
      </div>
      <div className="rgb-ramp" aria-hidden>
        {greenColors.map((color, i) => (
          <span key={color} style={{ backgroundColor: "#" + color.toString(16).padStart(6, "0") }}>
            {i > 0 && <span>{number(greenBreaks[i - 1])}</span>}
          </span>
        ))}
      </div>
      <span className="sr-only">Fra oker til mørkegrønt. Klassegrenser i prosent er {greenBreaks.map(v => number(v)).join(", ")}.</span>
    </div>
  );
}

export function GreenMethod() {
  return (
    <p>Grønnandel er grønt delt på summen av rødt, grønt og blått. Fargelaget viser gjennomsnittet
      av andelene i ruter på inntil {cellSize} × {cellSize} piksler i det nedskalerte visningsbildet.
      Svarte piksler og alfa under 16 utelates. Samme fargeskala brukes på alle datoer.
      Lys, skygger og komprimering påvirker resultatet. RGB måler verken NDVI, plantedekke eller jordfuktighet.</p>
  );
}

export function RainLabel({ report, day }: { report: Report; day: string }) {
  const rain = report.weather.find(item => item.day === day)?.rain_3;
  return (
    <span className="rain-label" title={`MET ${report.stations.rain} · tre hele døgn før opptaksdatoen`}>
      <Droplets aria-hidden size={15} />
      <span className="sr-only">Nedbør ved MET {report.stations.rain} før opptaket</span>
      {rain == null ? "Mangler nedbør" : `${number(rain)} mm`} · 3 døgn
    </span>
  );
}

export function Strength({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <label className="layer-strength">Styrke
      <input type="range" min="0" max="100" value={value} aria-valuetext={`${value} %`}
        onChange={event => onChange(Number(event.currentTarget.value))} />
      <span className="w-10 text-right tabular-nums">{value} %</span>
    </label>
  );
}

export function PointMarker({ point, label }: { point: Position; label?: string }) {
  return (
    <span className="image-point" style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}>
      {label && <span role="status" className="image-tag" style={{
        [point.x > 0.5 ? "right" : "left"]: 14, [point.y > 0.5 ? "bottom" : "top"]: 0,
      }}>{label}</span>}
    </span>
  );
}

function GreenLayer({ image, opacity, point }: { image: HTMLImageElement; opacity: number; point?: Position | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [result, setResult] = useState<GreenGrid | "failed" | null>(null);

  useEffect(() => {
    const target = canvas.current!;
    let frame: number;
    try {
      const ctx = target.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error();
      target.width = image.naturalWidth;
      target.height = image.naturalHeight;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, target.width, target.height);
      const painter = paintGreen(pixels);
      const advance = () => {
        try {
          const until = performance.now() + 6;
          do {
            const row = painter.next();
            if (row.done) {
              ctx.putImageData(pixels, 0, 0);
              setResult(row.value);
              return;
            }
          } while (performance.now() < until);
          frame = requestAnimationFrame(advance);
        } catch { setResult("failed"); }
      };
      frame = requestAnimationFrame(advance);
    } catch { setResult("failed"); }

    return () => {
      cancelAnimationFrame(frame);
      target.width = target.height = 0;
    };
  }, [image]);

  const value = result && result !== "failed" && point ? result.at(point) : null;
  return (
    <>
      <canvas ref={canvas} aria-hidden className="image-overlay" style={{ opacity: !result || result === "failed" ? 0 : opacity / 100 }} />
      {(!result || result === "failed") && (
        <span className="image-tag image-status" role="status">{result ? "Fargelag utilgjengelig" : "Beregner farger …"}</span>
      )}
      {point && result && result !== "failed" && (
        <PointMarker point={point} label={value == null ? "Uten RGB" : `${number(value)} %`} />
      )}
    </>
  );
}

interface ImageProps {
  src: string;
  alt: string;
  ratio: number;
  green: boolean;
  opacity: number;
  point?: Position | null;
  children?: ReactNode;
}

// A new source gets a fresh image, canvas and loading state, even on a fast date switch.
export function AnalysisImage(props: ImageProps) {
  return <ImageFrame key={props.src} {...props} />;
}

function ImageFrame({ src, alt, ratio, green, opacity, point, children }: ImageProps) {
  const [image, setImage] = useState<HTMLImageElement | "failed" | null>(null);
  return (
    <span className="analysis-image">
      <img src={src} alt={alt} draggable={false} style={{ aspectRatio: `auto ${ratio}` }}
        onLoad={event => setImage(event.currentTarget)} onError={() => setImage("failed")} />
      {image === "failed" ? <span role="status" className="image-tag image-status">Bildet kunne ikke åpnes</span> : image && (
        <>
          {green && <GreenLayer image={image} opacity={opacity} point={point} />}
          {children}
          {point && !green && <PointMarker point={point} />}
        </>
      )}
    </span>
  );
}
