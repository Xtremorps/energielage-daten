# Energielage – Daten

Öffentliche Datendateien für die App **Energielage**. GitHub-Actions-Jobs holen
die Daten aus amtlichen bzw. wissenschaftlichen Quellen, prüfen sie auf
Plausibilität und legen sie im Branch `data` ab. GitHub Pages stellt sie bereit:

| Datei | Inhalt | Job |
| --- | --- | --- |
| [`v1/gas-storage.json`](https://xtremorps.github.io/energielage-daten/v1/gas-storage.json) | Gasspeicher Deutschland (ca. 2 Jahre) und EU | „Daten – Gas“, alle 30 Min. |
| [`v1/gas-supply.json`](https://xtremorps.github.io/energielage-daten/v1/gas-supply.json) | Gasverbrauch je Tag (ca. 3 Jahre), Vergleich zum Vorjahr, Reichweite der Speicher in 4 Szenarien | „Daten – Gas“, alle 30 Min. |
| [`v1/power.json`](https://xtremorps.github.io/energielage-daten/v1/power.json) | Day-Ahead-Preis (15 Min., gestern bis morgen), Strommix, Last, Import/Export je Nachbarland, Ökostrom-Ampel, CO₂-Intensität | „Daten – Strom“, alle 30 Min. |
| [`v1/power-history.json`](https://xtremorps.github.io/energielage-daten/v1/power-history.json) | Tagesmittel Strompreis (400 Tage), Ökostromanteil je Tag, installierte Leistung seit 2010 | „Daten – Strom-Verlauf“, täglich |

Den 30-Minuten-Takt gibt der Workflow „Takt“ vor, weil GitHub Zeitpläne oft Stunden zu spät ausführt. Er braucht
die Umgebung `takt-30-min` mit einem Wait timer von 30 Minuten (Settings → Environments).

Der Branch `data` enthält immer nur einen Commit (wird bei jeder Änderung ersetzt),
damit das Repository nicht wächst. Hier liegt nur der Daten-Job, nicht der Code der
App. API-Schlüssel sind ausschließlich GitHub Secrets ([Einrichtung](docs/agsi-schluessel.md)).

## Quellen und Lizenzen

- Gasspeicher: **GIE AGSI+** (<https://agsi.gie.eu>). Quellenangabe „GIE AGSI+“ ist Pflicht.
- Gasverbrauch: **Trading Hub Europe**, aggregierte Verbrauchsdaten (SLP + RLM) über die offizielle XML-Schnittstelle (<https://api.tradinghub.eu>, ohne Schlüssel, mit User-Agent, schonend: nur die letzten 45 Tage je Lauf).
- Inlandsförderung Gas: **BVEG-Jahresbericht 2025** (4,25 Mrd. m³ ≈ 41 TWh/Jahr, als feste Annahme).
- Strom: **Energy-Charts** (Fraunhofer ISE, <https://energy-charts.info>), CC BY 4.0. Day-Ahead-Preise laut Energy-Charts: CC BY 4.0 von **Bundesnetzagentur | SMARD.de**.
- Strom, Ersatzquelle: Fällt Energy-Charts aus, kommen Preise und Strommix direkt von **SMARD.de** (Bundesnetzagentur). Import/Export, Ampel und CO₂ fehlen dann. Ist der Strommix nirgends vollständig, bleibt der letzte vollständige Stand stehen.

## Reichweite der Gasspeicher – Methode

Reichweite (Tage) = Gas im Speicher (AGSI+) ÷ tägliche Entnahme aus dem Speicher.

| Szenario | Tägliche Entnahme |
| --- | --- |
| Weiter wie bisher | Ø Ausspeicherung minus Einspeicherung der letzten 7 Tage |
| Kältewelle, Importe wie bisher | wie oben plus Mehrverbrauch: Ø der 30 verbrauchsstärksten Tage der letzten 3 Jahre minus Ø Verbrauch der letzten 7 Tage |
| Ohne Importe | Ø Verbrauch der letzten 7 vollständigen Tage minus Inlandsförderung |
| Kältewelle ohne Importe | Ø der 30 verbrauchsstärksten Tage minus Inlandsförderung |

Grobe Modellrechnung, keine Prognose: Speicher lassen sich nicht bis 0 % leeren
(die Entnahmeleistung sinkt mit dem Füllstand); Gas in Leitungen, Sparmaßnahmen
und Notfallplan sind nicht berücksichtigt.

Angaben ohne Gewähr.

## Entwicklung

```bash
npm test                          # Tests (Node 22, keine Zusatzpakete)
AGSI_API_KEY=... npm run gas      # Gasspeicher lokal abrufen, schreibt public-data/v1/
npm run power                     # Stromdaten abrufen
```
