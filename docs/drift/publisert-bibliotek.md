# Offentlig lesevisning

Alle som har nettadressen, kan lese og kopiere det publiserte innholdet.
Det gjelder også personer utenfor gården. En hemmelig lenke, robots-direktiver
eller manglende treff i søkemotorer er ingen tilgangskontroll.

Den offentlige inngangen viser kart, GPS for kameraet, bilder, ortofoto og
målinger for én godkjent eiendom. Historiske visningskopier har egen tidslinje
i samme katalog. Kartet starter med OpenStreetMap, som mottar forespørsler
for det synlige området. «Kun egne ortofoto» slår av bakgrunnskartet.

## Skillet mellom leser og eier

- Nettbygget inneholder en separat leseklient under `app/reader/`. Offentlig
  `/app/` bruker denne klienten. Den leser bare den faste
  `/api/v1/published/library.json` og tilhørende bildefiler uten økt.
- Caddy tillater GET og HEAD til de oppførte ressursene og sender bare
  helsesjekken videre til en fast sti på lokal backend. Caddy avviser valg av
  bruker, år, gård eller fil via API-parametere. Ingen annen API-rute skal
  videresendes fra disse vertene.
- Appens interne pilot, eierverktøy, originaler, profil, endringshistorikk, manuelle
  funn og private bibliotekkatalog ligger utenfor leserens røtter. MCP har
  ingen rute på webserveren. Den ordinære klienten bygges fortsatt separat.
  Ikke videresend en åpen eierpilot til internett.

## Godkjenning og bygging

Bekreft gårdens valg av innhold før hver utgave. Kontroller også motivene for
gjenkjennelige personer, bilskilt og tekst. Fjerning av EXIF fjerner ikke
opplysninger som er synlige i selve bildet. Del aldri den lokale godkjenningen,
rådata, stier til mediefiler, stedsverdier eller private kontrollutskrifter i Git.

Bygg fra en kontrollert revisjon med prosjektets backendmiljø.
Katalogdatabasen åpnes skrivebeskyttet. Ingen migrering, ny analyse eller
automatisk aktivering skjer i eksporten.

```sh
cd apps/backend-api
.venv/bin/python -B export_public_library.py \
  --approval "$APPROVAL" --catalogue "$DATABASE_FILE" \
  --reports "$APPROVED_REPORTS" --storage "$PHOTO_STORAGE" \
  --media "$ORTHOPHOTO_STORAGE" --output "$NEW_RELEASE"
```

`APPROVAL` er et lokalt JSON-dokument med feltene i `Approval` i
`app/services/published_library.py`. Lag det ut fra en kontrollert oversikt
over de valgte kildene. Ikke bruk en nettforespørsel eller alle tilgjengelige
filer som grunnlag for automatisk godkjenning.

| Felt | Betydning |
| --- | --- |
| `year`, `property_id`, `property_key` | Ett år, én eiendom og nøkkelen fra den private rapporten. Aktivt eiermedlemskap kontrolleres på nytt. |
| `revision`, `catalog` | SHA-256 for valgt rapport og den tilhørende katalogfilen. |
| `photo_locks` | En verdi fra `photo_lock` per godkjent kilde i rapportrekkefølge. Binder original, nettbilde og publisert GPS. |
| `tiles` | Oppslag fra lagnummer (fra null), zoom, kolonne og rad i formatet `lag/z/x/y.webp` til SHA-256 per kontrollert flis. |

Bruk en ny mappe utenfor webroten. Eksporten lager nye metadatafrie WebP-filer
fra piksler, nye miniatyrer og en egen katalog med målinger og GPS. En avbrutt
utgave skal aldri aktiveres. Sjekk år, motiv, datopar, kartplassering, innhold
og filantall. Kontroller også at alle filene er forventet, at det ikke finnes
symbolske lenker inne i utgaven og at ingen fil har EXIF, XMP eller ICC-data.

## Drift og tilbakeføring

1. Følg prosjektets krav til gjennomgang, CI, utrulling og driftsgodkjenning.
   Tørrkjør skriptene og behold versjon, en lokal kopi av forrige bygg, gjeldende
   vertsrute og forrige publiseringspeker. Ikke legg sikkerhetskopier i webroten.
2. Test konfigurasjonen i `scripts/caddy/flyvendebonder.Caddyfile.snippet`
   isolert på loopback. Behold hele listen med faktiske vertsnavn. Kontroller
   også eldre navn, hurtigbufring, direkte filadresser og ruter for andre tjenester.
3. Aktivert datautgave velges atomisk med `published/current` under appens
   installasjonsrot, adskilt fra godkjenning og kilder. Bare den godkjente
   utgaven skal være lesbar der. Bytt aldri til en mappe som fortsatt bygges.
4. Kontroller at den validerte leseklienten, aktiv datautgave og tilgangsreglene
   finnes samtidig ved bytte. Bekreft at backend bare lytter på loopback.
   Klient og datagrunnlag må samsvare før vanlige kodeutrullinger gjenopptas.
5. Kjør `python3 scripts/smoke-published-library.py "$ORIGIN" "$SHA"` uten
   innlogging for hvert vertsnavn. Den tester skriveavvisning bare mot det
   statiske dokumentet. Prøv mobil og desktop, kartpunkter, lag og zoom.
   Kontroller privat bibliotek og kart separat. Vurder tidligere bufrede filer
   i CDN og klienter. En gammel nedlasting kan ikke trekkes tilbake.

Ved feil, bytt tilbake til forrige verifiserte leseutgave og bygg under samme
restriktive regler. Ved første utrulling uten en tidligere sikker leseutgave
skal berørte data stenges inntil de er kontrollert. Ikke gjenåpne en generell
API-proxy eller eldre eierklient på offentlig nett som del av tilbakeføring.
En innholdsoppdatering trenger ingen endring i innlogging eller offentlig kode.

## Historiske fotodatoer

Kjør `scripts/publish-history.py DATABASE STORAGE BASE OUTPUT` med Pillow
i et isolert miljø. BASE er den godkjente ettårsutgaven. Kontroller utvalget
og gi deretter samme kommando kontrollsummen som femte argument for å skrive
en ny pakke utenfor webroten. Kun eldre opptak legges til. Kontroller at
eiendom og antall stemmer med godkjenningen før bytte. Historiske foto
har egen GPS og RGB-visning. Analysegrunnlaget for basisåret endres ikke.
