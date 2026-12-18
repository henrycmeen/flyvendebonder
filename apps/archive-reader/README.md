# Frivillig lesetilgang til ett bildearkiv

Kart, Bibliotek og Analyser leser fortsatt den godkjente, åpne publikasjonen. Denne tjenesten gir to bestemte lesere tilgang til et separat sett med nedskalerte bilder fra én gård. Den kjører uavhengig av eierappen og har ingen rute til databasen, driftsverktøy, originaler eller skriving. Den åpne pilotøkten har ingen myndighet her.

## Slik prøves løsningen lokalt

Bruk en egen Python 3.13-installering med avhengighetene i `requirements.txt` og `pytest` til testene. Den skal være adskilt fra miljøet til eierappen. Kontroller prosjektlagring og symlinker før bygg. Kjør fra prosjektroten med `ARCHIVE_PYTHON` satt til denne tolken, `PUBLISHED` til mappen med godkjent offentlig `library.json` og `OUT` til en ny privat byggmappe utenfor webroten.

```sh
umask 077
mkdir -m 700 "$OUT"
(
  cd apps/web-app
  VITE_ARCHIVE_READER=1 VITE_LOCAL_MAPS_ONLY=1 \
    node_modules/.bin/vite build --mode reader --outDir "$OUT/reader"
)
(
  cd apps/archive-reader
  "$ARCHIVE_PYTHON" -B -m pytest -q -p no:cacheprovider tests
  PYTHONPATH="$PWD:$PWD/tests" "$ARCHIVE_PYTHON" -B -s tests/preview.py \
    --build-preview "$OUT/preview.pyz"
)
"$ARCHIVE_PYTHON" -IB "$OUT/preview.pyz" "$OUT/reader" "$PUBLISHED"
```

Prøven bruker Caddy fra Homebrew på Mac mini. Åpne `http://localhost:41739/app/` i en egen nettleserprofil. Bruk akkurat dette vertsnavnet. Det lokale testprogrammet lytter bare på 127.0.0.1. Port 41739 er leseren, 41740 er den interne arkivtjenesten og 41741 er en syntetisk identitetsleverandør. Testtjenesten oppretter fire prøvebilder, engangsnøkler og en midlertidig testdatabase ved oppstart. Den har ingen vei til et ekte arkiv. Stopp med Ctrl+C. Distribuer aldri testprogrammet, testleverandøren eller testidentitetene.

### Kontroll i nettleseren

1. Åpne Kart uten innlogging. Kontroller menyene, tidslinjen, ortofoto og at «Vis kamera i kart» lar det valgte bildet åpnes fra eget GPS-punkt.
2. Åpne et enkeltbilde fra Analyser, velg Grønnandel, merk et punkt og logg inn. Velg Testbruker 1. Bildet og punktet skal stå. Trykk «Åpne hele arkivet». Det skal finnes fire bilder fra 2022–2025. Prøv sortering og bla med Neste.
3. Logg ut med bildet åpent, også fra en annen fane. Gå tilbake og last på nytt. Se etter gamle datoer, bilder og gamle økthåndtak i siden, nettleserlagring og hurtigbuffer. Gjenta med Testbruker 2. En tidligere bildelenke skal ikke fungere i den nye økten.
4. Velg «Test uten tilgang». Arkivet skal være låst og hele den offentlige visningen tilgjengelig. Gjenta ved bortfall av arkivtjenesten. Hvis utloggingen ikke blir bekreftet, prøv igjen. Økten kan fortsatt være gyldig på serveren frem til den utløper.
5. Kjør prosjektets ordinære validering og isolert stack-smoke i tillegg. Arkivtestene dekker egne datagrenser, blant annet en annen gård med samme eier, feil signatur, gjenbruk av svar og avviste skriveforsøk.

## For reell aktivering

Det kreves en separat driftsbeslutning. Standardbygget har ingen aktiv arkivinngang. Testprogrammet skal aldri kobles til ekte data.

### 1. Bekreft omfanget utenfor appen

Bruk et konsistent, skrivebeskyttet SQLite-uttrekk og det tilhørende lageret med webversjoner. `prepare.py` er et frakoblet klargjøringsverktøy. Hold det og datakildene utilgjengelige for den kjørende leseren. Bruk en privat JSON-fil med heltallene `farm_id` og `owner_id` og listen `property_ids`. Alle eiendommene må stemme med aktivt eierskap. Uplasserte foto, andre eiere og andre gårder faller utenfor. Avstem antall og avvik mot det tiltenkte gårdsarkivet før godkjenning.

```sh
"$ARCHIVE_PYTHON" prepare.py "$SNAPSHOT" "$SCOPE"
# Etter kontroll legges det godkjente kildeavtrykket i approved_digest i den private omfangsfilen.
"$ARCHIVE_PYTHON" prepare.py "$SNAPSHOT" "$SCOPE" --storage "$STORAGE" --output "$NEW_PACKAGE"
```

Eksporten krever en ny katalog. Den kontrollerer kildesum og webfil for hvert bilde. Kun dato, klokkeslett og nye WebP-bilder med lengste side opptil 384 og 1600 piksler inngår. Kontroller også selve motivene for personer og annen sensitiv informasjon. Fjerning av metadata endrer ikke det som er synlig i pikslene. Ved manglende, feilplasserte eller uavklarte bilder må grunnlaget avklares før aktivering. Nye bilder krever ny kontrollert pakke. Gi tjenesten kun lesetilgang til den godkjente pakken, utenfor alle web- og publiseringsrøtter.

### 2. Konfigurer to separate identiteter

Registrer en konfidensiell OpenID Connect-klient hos en godkjent leverandør. Krev ny autentisering og bruk gjerne flerfaktor. Registrer kun den eksakte returadressen `https://<kanonisk-vert>/archive/callback`. Verifiser de to stabile `sub`-verdiene hos samme utsteder og for samme klient. E-post, visningsnavn og pilotkode gir ingen tilgang.

Sett `FB_ARCHIVE_POLICY` til absolutt sti til en privat JSON-fil med modus 0600 og `FB_ARCHIVE_PACKAGE` til absolutt sti til en ferdig pakke med modus 0700. Begge må ligge utenfor distribuert kode og være uten symbolske lenker. Hold feltene på serveren.

| Felt | Innhold |
| --- | --- |
| `origin` | Kanonisk HTTPS-opprinnelse uten sti eller avsluttende skråstrek |
| `issuer`, `authorize_url`, `token_url`, `jwks_uri` | Verifiserte HTTPS-adresser på samme leverandørvert |
| `client_id`, `client_secret` | Serverklient med `client_secret_basic`, PKCE S256 og RS256 |
| `subjects` | Liste med nøyaktig to ulike, verifiserte subjekt-ID-er |
| `scope_digest` | Godkjent kildeavtrykk for gård og bilder |
| `catalog_digest` | Kontrollsum fra fullført eksport av den godkjente pakken |

Bruk én prosess for økter i minnet. Start tjenesten fra denne mappen via etablert drift med `python -m uvicorn archive:create_app --factory --host 127.0.0.1 --port 41740 --workers 1 --no-access-log --no-proxy-headers --ws none`. Tjenesten trenger kun utgående trafikk til verifiserte identitetsendepunkter. Ingen bilder sendes dit. Innloggingen bruker OpenID Connect-kodeflyt, PKCE, engangstilstand og nonce. Se [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation) og [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html).

### 3. Kontroller nettgrensen og prøv før åpning

Bruk egen HTTPS-vert for leseren uten eierapp eller uvedkommende skript på samme opprinnelse. Integrer kun rutene i `archive.caddy` i leserens eksisterende `route`, på kanonisk vert før `@write`. De øvrige vertsnavnene må ikke videresende arkivkall. Bevar avvisning av alle andre endepunkter og skriving. Unngå mellomlagring og logging av informasjonskapsler, bildehåndtak, kode og tilstand i alle ledd, også eventuell CDN og ytre proxy. Den eneste POST-ruten avslutter egen økt.

Bygg bare leseren med `VITE_ARCHIVE_READER=1`. Sett også `VITE_LOCAL_MAPS_ONLY=1` for den samme lokale kartavgrensningen som i prøven. Ikke distribuer eierbygget. Kontroller med anonym bruker, begge tillatte identiteter og en uten tilgang på den faktiske HTTPS-opprinnelsen før åpning. Kontroller utløp, tilbakeknapp, to faner og tømming ved utlogging. Kontroller at den eksterne leverandøren faktisk krever ny autentisering etter utlogging.

Økten varer høyst 15 minutter, bundet til nettleseren med en `Secure`, `HttpOnly`, `SameSite=Strict`-informasjonskapsel. Ved fornyet innlogging får bildene nye håndtak. Medlemmet kan likevel lagre det som allerede er vist på egen skjerm. Se [OWASP om økter](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

Ved tilbaketrekking fjernes arkivrutene og lesetjenesten stoppes. Da bortfaller alle økter og håndtak. Bruk godkjent leserbygg uten arkivflagg. Den åpne publikasjonen og eierappen trenger ingen dataendring. Endring i eierskap eller leserliste krever slik sperring og ny godkjenning. Tilgangen synkroniseres ikke automatisk fra eierappen.
