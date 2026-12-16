import { dayLabel, drainage, land, number, type Ground, type Ortho, type Reading, type Report } from "@/lib/library-analysis";
import type { PreviewReading } from "@/lib/library-catalog";

function cells(count: number) {
  return `${count} ${count === 1 ? "rute" : "ruter"}`;
}

function measurement(value: number | null, unit: string) {
  return value == null ? "mangler" : `${number(value)} ${unit}`;
}

function Weather({ report, day }: { report: Pick<Report, "weather" | "stations">; day: string }) {
  const entry = report.weather.find((item) => item.day === day);
  if (!entry) return <p>Ingen verifiserte værdata for datoen.</p>;
  const { rain, regional, soil } = report.stations;
  return (
    <div className="space-y-1">
      <h4 className="font-medium text-fb-text-primary">Vær ved målestasjonene</h4>
      <p>Nedbør de siste 1, 3 og 7 døgnene før opptaksdatoen ved {rain} var henholdsvis{" "}
        {[entry.rain_1, entry.rain_3, entry.rain_7].map((v) => measurement(v, "mm")).join(", ")}.</p>
      <p>Ved {regional} falt det {measurement(entry.comparison_3, "mm")} over tre døgn.
        Lufttemperaturen dagen før var i snitt {measurement(entry.air_c, "°C")}.</p>
      <p>Jordtemperatur 10 cm under bakken ved LMT {soil} kl. 06 UTC på opptaksdagen var {measurement(entry.soil_c, "°C")}.</p>
      <p>MET / Frost og NIBIO LMT måler ved stasjonene. Regn og jordtemperatur kan være annerledes på jordet.</p>
    </div>
  );
}

export function PreviewDetails({ reading }: { reading: PreviewReading }) {
  const describe = (key: "land" | "drainage", labels: string[][]) => reading[key]
    .map(({ code, cells }) => `${labels[code][0]} ${number(cells / reading.points * 100)} %`).join(" · ");
  return (
    <details className="mt-2 px-1 text-sm leading-relaxed text-fb-text-secondary">
      <summary className="cursor-pointer py-2 font-medium text-fb-text-primary">Målinger i forhåndsvisningen</summary>
      <div className="space-y-3">
        <p>WebP · {reading.width} × {reading.height} piksler · ca. {number(reading.resolution_cm)} cm per bildepunkt i utsnittet.
          Dato og plassering følger lagrede kartopplysninger. Originalrasteret er ikke verifisert.</p>
        <p>Vi målte fargene i {number(reading.alpha_percent)} % av bildet etter at vi utelot gjennomsiktige og helt svarte piksler.
          Median lysstyrke er {number(reading.brightness)} av 255 og median grønnandel er {number(reading.green_percent)} %.
          Komprimering, skygger og skjøter kan påvirke verdiene.</p>
        <p>Omtrentlig kartgrunnlag fra {number(reading.points)} punkter med 5 m mellomrom.
          Median høyde er {number(reading.median_m)} moh. og median helning er {number(reading.slope_deg)}° (Kartverket DTM1).</p>
        <p>AR5 · {describe("land", land)}</p>
        <p>Naturlig drenering · {describe("drainage", drainage)}.
          {reading.survey_years.length > 0 && ` Kartlagt i ${reading.survey_years.join(", ")}.`}
          {" "}NIBIOs kart viser ikke om det sto vann her på dagen.</p>
        <Weather report={{ stations: reading.stations, weather: [reading.weather] }} day={reading.day} />
        <p>Beregnet {dayLabel(reading.prepared_on)}. Disse målingene er holdt utenfor RGB-testen av originalrasterne.</p>
      </div>
    </details>
  );
}

function GroundReading({ point }: { point: Ground }) {
  return (
    <p>{number(point.height_m)} moh. · {number(point.slope_deg)}° helning · {land[point.land][0]} (AR5).
      {" "}Naturlig drenering er klassifisert som «{drainage[point.drainage][0]}»
      {point.survey_year ? ` i ${point.survey_year}` : ""}.</p>
  );
}

export function PhotoDetails({ report, photo }: { report: Report; photo: Reading }) {
  const { target } = photo;
  return (
    <div className="space-y-4 text-sm leading-relaxed text-fb-text-secondary">
      <section>
        <h3 className="font-medium text-fb-text-primary">Målt i bildet</h3>
        <p>Median lysstyrke {number(photo.brightness)} av 255. Median grønnandel er {number(photo.green_percent)} %.
          Målt i den midterste firedelen av originalen ({number(photo.width)} × {number(photo.height)} piksler).</p>
        <p>Lys, skygge, himmel og andre motiver påvirker fargene. RGB alene kan ikke avgjøre plantehelse eller jordfuktighet.</p>
      </section>
      <section>
        <h3 className="font-medium text-fb-text-primary">Under dronen</h3>
        <GroundReading point={photo.under} />
        <p>GPS viser hvor kameraet var. Kameraet pekte {number(photo.angle_deg)}° ned fra horisonten.</p>
      </section>
      <section>
        <h3 className="font-medium text-fb-text-primary">Anslått midtpunkt i motivet</h3>
        {target ? (
          <>
            <p>Omtrent {number(target.distance_m)} m fra dronen målt langs bakken. Punktet kan flytte seg omtrent {target.sensitivity_m} m i følsomhetstesten.</p>
            <GroundReading point={target.ground} />
            {(!target.land_consistent || !target.soil_consistent) && (
              <p>Kartklassen varierer i testen for {[
                !target.land_consistent && "AR5", !target.soil_consistent && "jordsmonn",
              ].filter(Boolean).join(" og ")}. Sjekk motivet i felt.</p>
            )}
            <p>{target.in_ortho == null
              ? "Ingen verifisert ortofotodekning å sammenligne med fra denne datoen."
              : !target.overlap_consistent
              ? "Punktet ligger så nær en grense eller et hull at treff i dagens ortofoto er usikkert."
              : target.in_ortho
              ? "Punktet treffer gyldige piksler i ortofotoet fra samme dag. Vi vet ikke om akkurat dette bildet inngår i mosaikken."
              : "Punktet er utenfor gyldige piksler i ortofotoet fra samme dag."}</p>
            <details>
              <summary className="cursor-pointer py-2 font-medium text-fb-text-primary">Hvordan er punktet beregnet?</summary>
              <p>Vi bruker kameraets retning og vinkel fra originalfilen og høyde over startstedet.
                Beregningen antar flatt terreng i samme høyde som startstedet, uten trær og bygninger.
                Vi varierte høyden med ±10 m og begge vinklene med ±3°. Oppgitt avstand i testen er største flytting i disse forsøkene.
                Feilen kan være større.</p>
            </details>
          </>
        ) : <p>Motivet er for usikkert plassert. Vi viser bare et anslag ved minst 30° nedover og høyst 200 m beregnet avstand.</p>}
      </section>
      <Weather report={report} day={photo.day} />
      <p>Kartverket DTM1, NIBIO AR5 og jordsmonn. Kartene beskriver terreng og jordegenskaper. Vann på opptaksdagen må bekreftes i felt.</p>
    </div>
  );
}

function OrthoSource({ image, report }: { image: Ortho; report: Report }) {
  return (
    <section className="space-y-2">
      <h3 className="font-semibold text-fb-text-primary">{dayLabel(image.day)}</h3>
      <p>{image.kind === "regenerated" ? "Regenerert ortofoto" : "Sammensatt mosaikk med mulige hull og skjøter"}
        {image.edition != null && ` (r${image.edition})`}.
        {image.reconstructed != null && ` Rekonstruert fra ${image.reconstructed} av ${image.input_count} bilder.`}
        {" "}GeoTIFF · {number(image.width)} × {number(image.height)} piksler · ca. {number(image.resolution_cm, 2)} cm per piksel.</p>
      <p>Median for rødt, grønt og blått i hele felles meterruter er {image.median_rgb.map((v) => number(v)).join(" / ")}.</p>
      <Weather report={report} day={image.day} />
    </section>
  );
}

export function AnalysisDetails({ report }: { report: Report }) {
  const { first, second, metrics: m, context: c } = report.pair;
  return (
    <details className="border-y border-fb-border-subtle text-sm leading-relaxed text-fb-text-secondary">
      <summary className="cursor-pointer py-3 font-medium text-fb-text-primary">Se målinger, metode og kilder</summary>
      <div className="space-y-4 pb-5">
        <section className="space-y-1">
          <h3 className="font-medium text-fb-text-primary">Samme areal i begge originalene</h3>
          <p>{number(m.common_daa, 2)} daa felles gyldig RGB ({number(m.shared_pixels)} piksler).
            Det tilsvarer {number(m.coverage_percent)} % av det første bildets gyldige areal.
            Vi brukte pikselmidtene i det første rasteret, alfa ≥ 16 i begge og positive fargekanaler i det andre, som har null som manglende data.</p>
          <p>Av {m.full_cells} hele ruter på {m.grid_m} × {m.grid_m} m hadde {m.neighbor_cells} alle åtte naborutene dekket.
            Medianen av meterrutene er sammenlignet med medianen i nabolaget.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>{cells(m.dark)} var minst {number(m.brightness_limit)} lysnivåer mørkere enn omgivelsene {dayLabel(first.day, false)}</li>
            <li>{cells(m.green)} hadde minst {number(m.green_limit_pp)} prosentpoeng lavere grønnandel {dayLabel(second.day, false)}</li>
            <li>{cells(m.simultaneous)} ga utslag på begge datoene.</li>
            <li>Ved halverte terskler ga {cells(m.relaxed)} utslag på begge datoene. {cells(m.stable)} beholdt utslaget da vi flyttet måleruten {m.shift_m} m i hver av fire retninger og beholdt samme nabolag.</li>
          </ul>
          <p>Lysstyrke er gjennomsnittet av rødt, grønt og blått. Grønnandel er grønt delt på summen av kanalene.
            Årstid, skygger, mosaikkskjøter og unøyaktig plassering kan forklare fargeforskjeller. Vi har ingen feltfasit.</p>
        </section>
        <section>
          <h3 className="font-medium text-fb-text-primary">Hvordan ligger rutene i terrenget?</h3>
          <p>Median høyde i alle rutene med nabodekning var {number(c.reference_m)} moh.
            {c.dark_m != null && ` Rutene med mørkt utslag lå på ${number(c.dark_m)} moh. i median.`}
            {c.green_m != null && ` Rutene med lav grønnandel lå på ${number(c.green_m)} moh. i median.`}
            {" "}Høyde alene sier lite om hvor vannet blir stående.</p>
          <p>Kartlagene dekker {number(c.cells)} hele meterruter i begge foto. Delvis dekkede ruter er utelatt her.
            Median helning er {number(c.slope_deg)}°, beregnet over 10 m.</p>
        </section>
        {report.interval && (
          <section>
            <h3 className="font-medium text-fb-text-primary">Vær mellom opptakene</h3>
            <p>Ved {report.stations.regional} falt det {number(report.interval.rain_mm)} mm. Middeltemperaturen var {number(report.interval.mean_c)} °C.
              Perioden dekker {report.interval.observed_days} døgn, begge opptaksdatoene inkludert.</p>
            {report.interval.nearby_days < report.interval.observed_days && (
              <p>Stasjon {report.stations.rain} hadde bare {report.interval.nearby_days} godkjente nedbørsdøgn. Derfor er den utelatt fra periodesummen.</p>
            )}
          </section>
        )}
        <div className="grid gap-5 md:grid-cols-2">
          <OrthoSource image={first} report={report} />
          <OrthoSource image={second} report={report} />
        </div>
        <section className="space-y-1">
          <h3 className="font-medium text-fb-text-primary">Kilder og tidspunkt</h3>
          <p>Private originalbilder og ortofoto. Bearbeidet {dayLabel(report.prepared_on)}. Bildene vises i redusert størrelse.</p>
          <p>Kartverket DTM1, 1 m, høyder i NN2000. Distribusjon {dayLabel(report.terrain_release)}. Måledato er ukjent.</p>
          <p>NIBIO AR5 er lest fra entydige kartfarger i 5 m ruter. Kartet kan ha endret seg siden opptaket.
            NIBIO jordsmonn, uttrekk {dayLabel(report.soil_release)}{c.survey_years.length > 0 && `, kartlagt ${c.survey_years.join(", ")}`}.
            Naturlig drenering beskriver jordas egenskaper. Grøftetilstand og vann på dagen er ukjent.</p>
          <p>MET / Frost (CC BY 3.0 NO). Nedbør følger stasjonens døgn kl. 06 UTC. Vi bruker hele døgn før opptaksdatoen med godkjente verdier.
            NIBIO Landbruksmeteorologisk tjeneste (LMT) leverer timeverdien for jordtemperatur.</p>
        </section>
      </div>
    </details>
  );
}
