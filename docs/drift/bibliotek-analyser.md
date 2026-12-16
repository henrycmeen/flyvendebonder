# Private analyser i Bibliotek

Dette gjelder eierens interne katalog. [Offentlig lesevisning](publisert-bibliotek.md)
bruker en separat, manuelt godkjent kopi uten tilgang til disse API-rutene.

Fanen **Analyser** viser et kontrollert ortofotopar og målinger fra enkeltbilder.
Åpne et ortofoto for å velge et punkt og bytt dato for å beholde samme utsnitt.
Bare hele meterruter med gyldige piksler i begge originalene gir punktverdier.
Et grått område uten bildedekning gir ingen konklusjon om jordet.

## Tilgang og lagring

Begge leserutene krever en innlogget eier med aktivt medlemskap i riktig gård.
Åpen pilotmodus gir ingen tilgang til disse rutene. Den gir heller ingen privat
katalog til kartet, skogvisningen eller gårdsmodellen. Vurder dette før utrulling.
Privat innhold skal aldri ligge i nettbygget, testdataene eller Git.

- `GET /api/v1/library/analysis` bruker profilens aktive hovedeiendom.
  Backend kontrollerer eier, gård, eiendom, opptaksdato, klokkeslett, kildeavtrykk
  og originalreferanse for hvert foto. Manuelle funn forblir i bildekatalogen.
- `GET /api/v1/library/catalog` leser godkjente referanser for eierens aktive
  eiendommer. Modellen gjelder bare hovedeiendommen.
- Begge rutene avviser valg via URL-parametere. Svar har `private, no-store`. Det finnes ingen
  generell nedlastingsrute for analysefiler. Katalogkontroll beskytter ikke i
  seg selv tidligere publiserte statiske filer. Kontroller disse separat.

## Kontroller en lokal leveranse

1. Kontroller originalenes sjekksummer, dato, koordinatsystem og pikseltransformasjon
   før beregning. Lag felles utsnitt fra originalene. Bevar maskene for manglende
   data. Bruk ulike referanser for en rekonstruksjon og en eldre original.
2. Bruk privat lagring under `APP_DATA_ROOT/library-analysis/<eiendomsnøkkel>/`.
   Funksjonen `property_key` i `app/services/library_analysis.py` beregner nøkkelen.
   Nøkkelen er en kobling til eiendommen. Tilgangskontrollen må alltid utføres separat.
3. Sjekk formatet mot `Manifest` og det syntetiske eksempelet i
   `tests/test_library_analysis.py`. En revisjon består av `<sha256>.json` og
   metadatafrie `<sha256>.webp`. Forhåndsvisningene og kartlagene skal ha
   nøyaktig samme utsnitt og orientering. Bruk `catalog.json` med formatet
   `Catalog` bare for verifiserte eksisterende lokale mediereferanser.
4. Sammenlign stikkprøver med kildene og kontroller maskene i et lukket testmiljø.
   Vurder om kameraets posisjon kan knyttes til motivet. Vis usikkerhet og behold
   værstasjon, tidsrom, kartleggingsår og manglende målinger.
5. Etter godkjenning legges filene på plass før `current` erstattes atomisk med
   SHA-256 for manifestet. Behold forrige peker og katalog for tilbakeføring.
   Rull tilbake ved å gjenopprette disse. Bekreft tilgang med og uten gyldig
   sesjon og med feil gård. En manglende rapport gir 404. Inkonsekvente kilder
   gir 409. Unngå personopplysninger, bilder og identifikatorer i logger.

## Tolkning

RGB måler synlig farge. Kartverkets [DTM1](https://www.kartverket.no/api-og-data/terrengdata)
gir høyde og beregnet helning. Skyggerelieffet bruker beregnet lys fra nordvest.
[NIBIO](https://www.nibio.no/tema/jord/jordkartlegging/jordsmonnkart/naturlige-dreneringsforhold)
beskriver naturlige dreneringsforhold. Kartet dokumenterer ikke grøftenes tilstand.
[MET Frost](https://frost.met.no/) og [NIBIO LMT](https://lmt.nibio.no/) viser
stasjonsmålinger. Vann på jordet, årsak og behov for tiltak krever feltkontroll.
