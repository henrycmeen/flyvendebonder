# Flyvendebønder

Flyvendebønder utvikles på Meen gård. Vi tar utgangspunkt i oppgaver bonden
møter i hverdagen. Hvordan så jordet ut i vår? Hvor ble det grøftet sist?
Er det et sted vi bør undersøke etter regn?

Vi samler kart, dronebilder og feltobservasjoner. I [neste brukstest](https://github.com/henrycmeen/flyvendebonder/issues/337)
skal bonden sammenligne samme sted på to datoer og finne tilbake til det
på mobilen uten hjelp. [V3-planen](https://github.com/henrycmeen/flyvendebonder/issues/339)
viser hva vi har prøvd og hva som gjenstår.

Vi deler koden slik at andre bønder, utviklere og fagmiljøer kan bruke og
forbedre verktøyene med egne data. Bonden bestemmer hvem som får bruke
gårdens opplysninger. Prosjektets egen kode er [MIT-lisensiert](LICENSE).
Bilder, gårdsdata, kart og annet tredjepartsinnhold følger
[egne rettighetsregler](DATA_RIGHTS.md).

Vi arbeider med en [demo med syntetiske data](https://github.com/henrycmeen/flyvendebonder/issues/290)
og [kontroll av publisert materiale](https://github.com/henrycmeen/flyvendebonder/issues/292).
Bruk syntetiske data i eksempler og feilrapporter. Videoprosesseringen gir
foreløpig eksempelresultater.

Se [bidragsveiledningen](CONTRIBUTING.md), [sikkerhet](SECURITY.md) og
[styring og retning](GOVERNANCE.md).

## Struktur
- `apps/root-redirect/`: statisk redirect fra hovedsiden (`/`) til appen (`/app/`)
- `apps/info-site/`: produksjonskilde for infosiden (`/info/`)
- `apps/web-app/`: React + TypeScript + shadcn/ui kartapp (`/app/`, med `/` som inngang)
- `apps/demo-fotokart/`: legacy demo (beholdt som referanse)
- `apps/backend-api/`: FastAPI + SQLAlchemy + Alembic + SQLite
- `apps/shared-assets/`: felles assets (logo/video)
- `docs/`: innsikt, brand og driftsdokumentasjon
- `docs/status/`: samlet status på siste funksjoner/arbeid
- `GitHub Issues`: backlog, prioritering og prosjektstatus (`https://github.com/henrycmeen/flyvendebonder/issues`)
- `GitHub Milestones`: rekkefolge og prioritering for arbeid
- `Codex worktrees`: isolert agentarbeid, diff-review og PR-klargjoring
- `archive/`: historiske versjoner av tidligere sideoppsett
- `scripts/`: staging og deploy scripts

## Agentflyt
Flyvendebonder bruker `GitHub Issues` og `GitHub Milestones` for planlegging,
prioritering og status. Parallelt Codex-arbeid kjores i egne worktrees og
leveres gjennom pull requests.

- Se operativ flyt i `docs/drift/agentarbeid-flyt.md`

## Lokal kjøring

API-et ligger under `/api/v1/`. Ved første oppstart kan tjenesten opprette
startdata. Bruk en separat testdatabase og kontroller oppsettet før du
starter. [Arbeidet med syntetiske standardverdier](https://github.com/henrycmeen/flyvendebonder/issues/300)
pågår. Hold gårdens database og innstillinger utenfor utviklingsmiljøet.

Sjekk verktøy, GitHub-innlogging, arbeidskopi og diskplass først:

```bash
./scripts/doctor.sh
```

Repoet bruker Node-versjonen i `.nvmrc` og Python-versjonen i `.python-version`
som anbefalte utviklingsversjoner. Backendens minimum er Python 3.9, definert i
`apps/backend-api/pyproject.toml`; både PR-validering og produksjonsdeploy kjører
backendtestene på dette minimumet. Doctor-kommandoen varsler om lokale avvik
uten å blokkere arbeid.

Enklest:
```bash
./scripts/run-web-app-dev.sh
```

Dette starter backend + frontend og åpner appen på `http://127.0.0.1:5173/app/`.

Manuelt:
1. Start backend:
   ```bash
   cd apps/backend-api
   python3 -m pip install -r requirements.txt
   python3 server.py
   ```
2. Start frontend:
   ```bash
   cd apps/web-app
   npm install
   npm run dev
   ```
3. Åpne:
  - `http://localhost:5173/app/` (frontend via Vite)
  - API proxied til `http://127.0.0.1:8787`

## Smoke-check før deploy
1. Backend API:
```bash
cd apps/backend-api
python3 -m pytest -q tests/test_smoke.py
```
2. API + frontend-endepunkter:
```bash
./scripts/smoke-flyvendebonder.sh
```

## Standard validering for PR-er
Kjør samme løype lokalt som GitHub Actions bruker:

```bash
./scripts/validate-agent-worktree.sh
```

Kjør full stack-smoke når endringen påvirker frontend, routing eller API-overflate:

```bash
./scripts/run-stack-smoke.sh
```

## Staging/deploy
1. Bygg staging webroot:
   ```bash
   ./scripts/prepare-webroot.sh
   ```
2. Valider lokalt:
   ```bash
   cd .staging/webroot
   python3 -m http.server 8000
   ```
3. Åpne:
   - `http://localhost:8000/` (redirect til `/app/`)
   - `http://localhost:8000/info/`
   - `http://localhost:8000/app/`

## Deploy til Mac mini
- Dry-run:
  ```bash
  ./scripts/deploy-flyvendebonder.sh --dry-run
  ```
- Faktisk deploy til macmini:
  ```bash
  ./scripts/deploy-flyvendebonder.sh
  ```

## Videojobb-kontrakt v1
- Backend eksponerer nå en minimal `video-jobs`-kontrakt for frontendens videoflyt.
- Jobbstatus og review lagres i databasen, mens placeholder-artefakter lagres på disk under app-data.
- Endepunkter:
  - `GET /api/v1/video-jobs`
  - `POST /api/v1/video-jobs`
  - `GET /api/v1/video-jobs/{job_id}`
  - `PUT /api/v1/video-jobs/{job_id}/review`
  - `GET /api/v1/video-jobs/{job_id}/preview.jpg`
  - `GET /api/v1/video-jobs/{job_id}/geodata.geojson`
  - `GET /api/v1/video-jobs/{job_id}/metadata.json`
- Første versjon returnerer et bevisst placeholder-resultat for `frames`-modus, slik at UI, review og kartplassering kan fungere før ekte videoprosessering er koblet på.
- Se også: `docs/drift/video-job-contract-v1.md`

## GeoJSON-kontrakt v1
- Backend eksponerer nå første versjonerte GeoJSON-eksport for vektordata.
- Endepunkter:
  - `GET /api/v1/fields/export.geojson`
  - `GET /api/v1/flight-missions/{mission_id}/route.geojson`
- Kontrakten bruker GeoJSON `FeatureCollection` med utenlandske toppfelter for `flyvendebonder_contract`.
- Koordinater følger `OGC:CRS84` / GeoJSON-konvensjon med `longitude, latitude`.
- Se også: `docs/drift/geojson-contract-v1.md`

## Bildedata og analyse

Legg syntetiske testbilder i en egen mappe utenfor repoet. Kjør fra reporoten
med backendens Python-miljø aktivert. Første steg lager en metadatarapport
som også fungerer for bilder uten GPS. Rapportene kan inneholde filstier,
posisjoner og tidspunkt. Her bruker vi en ny, midlertidig mappe.

```bash
BILDER="$HOME/flyvendebonder-eksempel/bilder"
RAPPORTER="$(mktemp -d)"
python3 scripts/extract_photo_metadata.py \
  --source "${BILDER:?}" \
  --output "${RAPPORTER:?}/metadata.json"
```

**Sjekk GPS-feltene før du fortsetter.** Kvalitetskontrollen kan stoppe
hvis et bilde mangler posisjon. Bruk en mappe der alle testbildene har
syntetisk breddegrad og lengdegrad. Kjør i samme terminal.

```bash
python3 scripts/photo_qc_report.py \
  --source "${BILDER:?}" \
  --output "${RAPPORTER:?}/kvalitet.json" \
  --pretty
```

For en samlet kontroll av metadata og bildekvalitet kan du i stedet kjøre
hele kjeden. Det samme GPS-kravet gjelder. Siste argument, `0`, tar med
alle bildene.

```bash
./scripts/cycle-metadata-qc.sh "${BILDER:?}" "${RAPPORTER:?}" 0
```

Se `docs/drift/cli-open-source.md` for rapportformatene. Bruk alltid
egne kilde- og målstier. [Arbeidet med standardverdier i verktøyene](https://github.com/henrycmeen/flyvendebonder/issues/315)
pågår. Den eldre demoimporten kan skrive både posisjoner og kildeinformasjon
til filer for nettpublisering. Hold reelle opptak utenfor demoen.

For å oppdatere AR5- og jordsmonnanalysen for alle bilder i en **isolert
testinstans** med syntetiske data kan du bruke følgende kall.

```bash
curl -X POST "http://127.0.0.1:8787/api/v1/analysis/refresh?force=true"
```

## Ortofoto fra manuell flyging

OpenDroneMap trenger Docker og overlappende bilder. Velg et nytt
prosjektnavn for hvert forsøk. Skriptet erstatter bildene i den valgte
prosjektmappen under `.processing/odm/`.

```bash
./scripts/run-odm-jorde.sh "$HOME/flyvendebonder-eksempel/flyging" demo-jorde
```

Når ortofotoet er ferdig, kan du lage en lokal forhåndsvisning. Angi både
målmappe og manifest slik at ingen filer havner i webappen. Bruk samme
prosjektnavn som i forrige steg.

```bash
UT="$(mktemp -d)"
./scripts/sync-orthophoto-overlays.py \
  --processing-root "$PWD/.processing/odm" \
  --project demo-jorde \
  --property-reference demo \
  --output-dir "${UT:?}/forhandsvisning" \
  --manifest-ts "${UT:?}/ortofoto.ts"
```

Se `docs/drift/odm-jordeloype-v1.md` for krav og innstillinger.

## Processing-pipeline
Backenden har nå et første generelt processing-spor som binder sammen bilder, oppdrag og fremtidige tunge motorer som ODM/WebODM.

- `FlightCapture`: grupperer mange `Photo`-objekter til én prosesserbar flyvning/dataset
- `ProcessingRun`: beskriver én asynkron jobb mot en motor som `webodm` eller senere `odm`
- `ProcessingArtifact`: lagrer output som ortho, DSM, point-cloud, thumbs og rapporter

Anbefalt første motor:
- `webodm` som første API-lag for jobbopprettelse, polling og resultatsporing
- `odm_cli` beholdes som et senere, mer direkte spor for tuning og verts-nær kontroll

Første API-spor:
- `POST /api/v1/flight-captures`
- `GET /api/v1/flight-captures`
- `POST /api/v1/processing-runs`
- `PATCH /api/v1/processing-runs/{id}`
- `POST /api/v1/processing-runs/{id}/artifacts`

Se også: `docs/backend-processing-v0.md`
Se også: `docs/backend-processing-provider-v1.md`

## Planlegging workspace v1
Flyvendebønder har nå en egen arbeidsflate `Planlegging` for oppdragsforberedelse før flyging.

- bekreftede jorder synkes inn som `PlanningUnit` for aktiv eiendom
- store jorder kan deles manuelt i to deljorder direkte i kartet
- droneprofiler gir estimert flytid og status (`ok`, `warning`, `over_limit`)
- planer kan forhåndsberegnes via preview og lagres som vanlige `FlightMission`

Nye API-er:
- `POST /api/v1/planning/properties/{property_id}/sync`
- `GET /api/v1/planning/properties/{property_id}/units`
- `POST /api/v1/planning/units/{unit_id}/split`
- `GET /api/v1/drone-profiles`
- `POST /api/v1/flight-missions/preview`

Se også: `docs/drift/planlegging-workspace-v1.md`

## STAC v1
Flyvendebønder har nå et første STAC-spor for raster- og flight-artefakter.

- `Collection` = én `FlightCapture`
- `Item` = én `ProcessingRun` med `ortho` som hovedasset
- `GeoJSON` beholdes som eksportformat for felt, polygoner og ruter

Endepunkter:
- `GET /api/v1/stac/collections`
- `GET /api/v1/stac/collections/{collection_id}`
- `GET /api/v1/stac/collections/{collection_id}/items`
- `GET /api/v1/stac/collections/{collection_id}/items/{item_id}`

Se også: `docs/drift/stac-contract-v1.md`
