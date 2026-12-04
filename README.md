# Energielage – Daten

Öffentliche Datendateien für die App **Energielage**. Ein GitHub-Actions-Job
holt die Daten aus amtlichen bzw. wissenschaftlichen Quellen, prüft sie auf
Plausibilität und legt sie im Branch `data` ab. GitHub Pages stellt sie bereit:

| Datei | Inhalt | Aktualisierung |
| --- | --- | --- |
| [`v1/gas-storage.json`](https://xtremorps.github.io/energielage-daten/v1/gas-storage.json) | Gasspeicher Deutschland (400 Tage) und EU | Job alle 30 Min., neue Werte täglich 19:30 / 23:00 |

Hier liegt nur der Daten-Job, nicht der Code der App. API-Schlüssel sind
ausschließlich GitHub Secrets ([Einrichtung](docs/agsi-schluessel.md)).

## Quellen und Lizenzen

- Gasspeicher: **GIE AGSI+** (<https://agsi.gie.eu>). Quellenangabe „GIE AGSI+“ ist Pflicht.

Angaben ohne Gewähr.

## Entwicklung

```bash
npm test                          # Tests (Node 22, keine Zusatzpakete)
AGSI_API_KEY=... npm run gas      # Job lokal ausführen, schreibt public-data/v1/
```
