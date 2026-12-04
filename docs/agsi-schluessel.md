# AGSI-Schlüssel einrichten (einmalig, ca. 5 Minuten)

Der Daten-Job braucht einen kostenlosen, persönlichen Schlüssel von GIE AGSI+.
Der Schlüssel liegt nur verschlüsselt als GitHub Secret vor. Er ist auch in
diesem öffentlichen Repo für niemanden sichtbar und kommt nie in die App.

## 1. Schlüssel beantragen

1. <https://agsi.gie.eu/account> öffnen und auf **Register** klicken.
2. Name, E-Mail und Passwort eintragen, Bedingungen bestätigen, absenden.
3. E-Mail-Adresse über den Link in der Bestätigungs-Mail freischalten.
4. Wieder auf <https://agsi.gie.eu/account> anmelden und den **API Key** kopieren.

## 2. Schlüssel bei GitHub hinterlegen

1. <https://github.com/Xtremorps/energielage-daten/settings/secrets/actions/new> öffnen.
2. **Name:** `AGSI_API_KEY` (genau so).
3. **Secret:** den kopierten Schlüssel einfügen.
4. **Add secret** klicken.

## 3. Testen

1. <https://github.com/Xtremorps/energielage-daten/actions> öffnen.
2. Links **Daten – Gasspeicher** wählen, rechts **Run workflow** → **Run workflow**.
3. Nach etwa einer Minute erscheint ein grüner Haken. Die Datei liegt dann im
   Branch `data` unter `v1/gas-storage.json`.

Danach läuft der Job alle 30 Minuten von selbst. Neue Daten veröffentlicht GIE
täglich um 19:30 und 23:00 Uhr.

Wichtig: Den Schlüssel nirgends sonst einfügen, nicht in Chats, Code oder E-Mails.
