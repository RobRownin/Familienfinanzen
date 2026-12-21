# Family Finances

Private Web-App (PWA, Oberfläche auf Deutsch) für die Familienfinanzen. Läuft auf GitHub Pages, am PC und am Handy.

## Wichtig: Datenschutz
- Dieses Repo ist **öffentlich**. Hier stehen nur Code und Platzhalter.
- **Keine** echten Umsätze, Kontonummern, Keys oder Passwörter committen.
- Supabase-URL und Key werden in der App unter **Settings** eingegeben und nur im Browser gespeichert.
- Später: Finanzdaten werden im Browser verschlüsselt, Supabase speichert nur verschlüsselte Daten.

## Stand (v0.2.0)
- Demo-Modus mit erfundenen Beispieldaten (nur im Browser gespeichert)
- Übersicht, Umsätze (Suche, Bargeld erfassen), Prüfen (Regel per Klick), Auswertung je Kategorie/Händler, CSV-Export
- Backup als JSON (Export/Import)
- Noch **keine** Datenbank-Tabellen, kein Login, kein CSV-Import

## Aufbau
```
index.html            App-Seite
css/app.css           Layout (hell/dunkel, Handy zuerst)
js/config.js          Platzhalter, keine echten Keys
js/demo-data.js       Erfundene Demo-Daten
js/rules.js           Händler vereinheitlichen, Kategorien zuordnen
js/store.js           Datenschicht (Demo jetzt, Supabase später)
js/app.js             Ansichten und Navigation
sw.js                 Offline-Cache nur für den App-Code
manifest.webmanifest  Installierbar als App
```

## Lokal testen
```
python3 -m http.server 8000
```
Dann http://localhost:8000 öffnen.

## Neue Version
Bei jeder Änderung `CACHE` in `sw.js`, `version` in `js/config.js` und das `?v=` in `index.html` hochzählen, damit Browser und Handys das Update laden.
