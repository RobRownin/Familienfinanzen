# Family Finances

Private Web-App (PWA, Oberfläche auf Deutsch) für die Familienfinanzen. Läuft auf GitHub Pages, am PC und am Handy.

## Wichtig: Datenschutz
- Dieses Repo ist **öffentlich**. Hier stehen nur Code und die öffentlichen Verbindungsdaten.
- **Keine** echten Umsätze, Kontonummern, Keys oder Passwörter committen.
- Projekt-URL und Publishable-Key stehen in `js/config.js`. Sie sind für öffentliche Apps gedacht. Geheime Keys (`sb_secret_…`) gehören nie hierher.
- Finanzdaten werden im Browser verschlüsselt, Supabase speichert nur verschlüsselte Daten.

## Stand (v0.50.0)
- Übersicht, Umsätze (Suche, Bargeld erfassen, Einträge bearbeiten und löschen), Prüfen (Regel per Klick), Regeln bearbeiten und löschen, Auswertung je Kategorie/Händler, CSV-Export
- Übersicht: Klick auf „Einnahmen“ oder „Ausgaben“ oben zeigt nur deren Kategorien und Umsätze des Monats
- Übersicht: mit den Pfeilen oder durch Wischen über der Karte mit dem Saldo zwischen den Monaten blättern, ein gewählter Filter bleibt dabei
- Übersicht: „Monatsbilanz“, „Konten“ und „Depots“ sind beim Start zugeklappt und zeigen nur Saldo oder Summe, Antippen klappt sie auf. Unter „Monatsbilanz“ steht das Datum des letzten Imports. „Konten“ und „Depots“ stehen nur im neuesten Monat
- Übersicht vergleicht Einnahmen und Ausgaben mit dem Vormonat, im laufenden Monat nur bis zum gleichen Tag
- Auswertung „Entwicklung“: Zeitraum 3, 6, 12 Monate oder ein Jahr, Verlauf von Einnahmen und Ausgaben (beide fix/flexibel) und Saldo, darunter Durchschnitt pro Monat und Gesamt nebeneinander, dazu Kategorien und Händler mit Summe, Durchschnitt und Veränderung. Antippen zeigt die einzelnen Monate, ein Monat darin führt zu den passenden Umsätzen unter „Umsätze“. Angebrochene Monate zählen nicht in Durchschnitt und Vergleich, aber in „Gesamt“
- Auswertung „Entwicklung“: mit den Pfeilen oder durch Wischen über den Diagrammen oder den Ausgaben nach Kategorie und Händler zum Abschnitt davor oder danach blättern (3, 6 oder 12 Monate ohne Überschneidung, bei einem Jahr das Jahr davor)
- Auswertung „Entwicklung“: oben eine Leiste mit Konto, Länge des Zeitraums und Pfeilen zum Blättern. Dort „Alle Konten“ oder ein einzelnes Konto wählen, alles darunter (Verlauf, Kontostand, Kategorien, Händler) gilt dafür. „Alle Konten“ zeigt den Kontostand als Summe und darunter jedes Konto mit seinen Zahlen. Bei einem einzelnen Konto stehen Umbuchungen in einer eigenen Zeile
- Auswertung „Entwicklung“: „Tabelle nach Monaten“ zum Aufklappen mit ganzen Euro und kleinen Balken je Monat für jede Kategorie oder jeden Händler. Die Balken vergleichen die Monate innerhalb einer Zeile. Jede Zahl führt zu den Umsätzen, aus denen sie besteht, auch die Summen. Bei der Rückkehr ist die Tabelle wieder offen
- Auswertung „Kredit“: Hauskredit mit Summe, Auszahlung, Sollzins und Anfangstilgung. Zeigt die Restschuld für jeden Tag, den Tilgungsplan und das Ende, mit eingetragenen Sondertilgungen. „Durchspielen“ vergleicht einmalige oder jährliche Sondertilgungen und eine andere Rate mit dem Plan, ohne etwas zu speichern. Mit einer Restschuld vom Kontoauszug rechnet der Plan ab diesem Tag genau weiter. Der Beginn der Regelaltersrente je Person (Datum laut Rentenbescheid) steht als Linie im Verlauf, darunter, was dann noch offen ist. Zinsen mit 30 Tagen je Monat, die Rate bleibt nach einer Sondertilgung gleich
- Auswertung „Verbrauch“: Zähler für Strom, Gas, Wasser und Gartenwasser mit Ständen und Preisen („gilt ab“). Daraus rechnet die App Verbrauch und Kosten je Tag, zeigt sie je Monat und Jahr mit Vorjahr, die Kosten getrennt nach Grundgebühr und Verbrauch (einen Monat im Diagramm antippen zeigt ihn darunter für alle Jahre), und vergleicht sie mit den Abschlägen aus den Umsätzen (für den angetippten Zähler, ohne Auswahl für alle; erneutes Antippen hebt die Auswahl auf). Ohne Auswahl zeigt das Diagramm die Gesamtkosten aller Zähler je Monat und Jahr neben dem Vorjahr. Fehlen Preise oder Stände, sind die Balken gestreift, und solche Zähler zählen beim Jahresvergleich nicht mit. Gas: m³ × Brennwert × Zustandszahl = kWh. Die berechneten Kosten zählen nicht als Ausgabe. Netto-Preise von der Strom- oder Gasrechnung (Verbrauchspreis, Umlagen, Steuer) zählt eine Rechenhilfe im Preisformular zusammen und rechnet die Umsatzsteuer dazu. Zählertausch: beide Stände vom selben Tag eingeben und den Haken setzen, oder den Anfangsstand am letzten Stand eintragen. Neue Stände lassen sich für alle Zähler zusammen oder direkt in der Kachel eines Zählers erfassen, seine Preise stehen in einer eigenen Kachel. Viele Stände auf einmal lassen sich als Liste einfügen (auch aus Excel), mit Vorschau und Prüfung vor dem Speichern. Über den Ständen zeigt eine Grafik, wann im Jahr abgelesen wurde, Lücken über 45 Tage sind gestrichelt und hinterlegt
- Kontostand: Die App liest beim ING-Import die Spalte „Saldo“ (sonst von Hand in den Einstellungen) und rechnet daraus mit den Umsätzen den Verlauf. Er steht in der Übersicht und als Kurve in der Auswertung. Beginnt ein Konto später als die anderen, gilt davor der Stand vor seiner ersten Buchung (gestrichelt). Passen Stand und Umsätze nicht zusammen, kommt ein Hinweis
- Übersicht und Umsätze: Umsatzliste nach Datum (neueste zuerst) oder Betrag (größter zuerst, Einnahmen und Ausgaben gemischt) sortieren
- Übersicht: Klick auf eine Kategorie zeigt darunter nur deren Umsätze des Monats
- Knopf oben links zurück zum Family Dashboard (`dashboardUrl` in `js/config.js`)
- Kategorien in den Einstellungen anlegen, umbenennen und löschen. Regeln und Umsätze ziehen mit um
- Kategorie „Umbuchung“ (z. B. Überträge, Geldautomat) zählt nicht als Einnahme oder Ausgabe
- Rückerstattungen (Geldeingang in einer Ausgaben-Kategorie) mindern die Ausgaben. Einnahme-Kategorien beginnen mit „Einnahme“
- Backup als JSON (Export/Import)
- Login, gemeinsames Finanz-Passwort, Notfall-Code, automatische Sperre nach 15 Minuten ohne Eingabe (Neuladen geht ohne Passwort), verschlüsseltes Backup
- Einrichtung: [docs/einrichtung.md](docs/einrichtung.md)
- CSV-Import für das ING-Girokonto („Umsatzanzeige“): Vorschau, erkennt schon importierte Umsätze, liest bei PayPal den Händler aus dem Verwendungszweck
- CSV-Import für Amazon-Bestellungen (Datenauskunft, „Retail.OrderHistory….csv“): sucht zu jedem Amazon-Umsatz die Artikel, über die Bestellnummer im Buchungstext, sonst über Betrag und Datum. Zugeordnete Umsätze stehen mit Kategorie-Auswahl zum Bestätigen da, mit dem Weg (Bestellnummer oder nur Betrag und Datum) und einem Filter danach. Unter „Offen“ stehen sich Umsätze ohne Bestellung und Bestellungen ohne Umsatz gegenüber und lassen sich von Hand verbinden. Gespeichert werden nur Artikel und eine Kennung aus Bestellnummer und Produktnummer. Spalten findet die App über den Namen, alte und neue Bezeichnungen (seit Februar 2026) gehen
- „Depot“: Import des „Transaktionsexports“ von Trade Republic (CSV, oder xlsx, wie es manche Handys speichern). Käufe, Verkäufe, Dividenden, Zinsen, Überweisungen und Kartenzahlungen stehen als Konto „Trade Republic“ unter „Umsätze“, die Wertpapiere mit Stückzahl, Einstand, Gewinnen (FIFO, mit Gebühren, vor Steuern) und Dividenden unter „Depot“. Käufe zählen als „Investing / Crypto“, Ein- und Auszahlungen als „Umbuchung“. Zählt die Überweisung auf dem Girokonto noch als Ausgabe, kommt ein Hinweis. Oben steht der Einstand im Verlauf als Grafik mit Regler, für alle Depots übereinander oder für ein angetipptes, darunter je Depot die Käufe und Verkäufe des gewählten Monats. Kurse fehlen noch, deshalb zeigt sie nicht den heutigen Wert
- Scalable Capital: Import des CSV-Exports der Transaktionen, sonst wie Trade Republic. Nicht ausgeführte Aufträge werden ausgelassen. Ob Aktie oder ETF, steht nicht in der Datei, das Import-Fenster schlägt es vor
- „Depot“: Bekommt eine Aktie eine neue ISIN, wandert ihr Einstand mit. Nach einer Abspaltung trägt man den Einstand der neuen Stücke von Hand ein („Einstand eintragen“), er wird beim alten Wertpapier abgezogen
- „Depot“, „Kurse eintragen“: letzter Kurs je Wertpapier von Hand, daraus heutiger Wert und Gewinn. Gespeichert als verschlüsselte Eintragsart „kurse“
- „Depot“, „Ø pro Jahr“: interner Zinsfuß (wie XINTZINSFUSS) je Wertpapier und fürs ganze Depot für die vorhandenen Stücke (gleiche Grundlage wie der Gewinn gegenüber dem Einstand), in Klammern mit allen Verkäufen und Dividenden, vor Steuern. Er steht erst da, wenn das Geld im Schnitt ein Jahr angelegt ist, und fehlt, wenn Käufe oder Kurse fehlen. Nach neuer ISIN oder Abspaltung zählen altes und neues Wertpapier in der Klammer zusammen
- „Depot“, automatische Kurse (freiwillig, eigener EODHD-Schlüssel): einmal am Tag Schlusskurse über die Supabase-Funktion `supabase/functions/kurse`, weil EODHD keinen Abruf aus dem Browser erlaubt. Kurse in fremder Währung rechnet die App mit dem Referenzkurs der EZB um. Sie ist nur für Mitglieder nutzbar und speichert nichts. ISINs und Schlüssel gehen dabei unverschlüsselt durch Supabase, Stückzahlen und Beträge nie
- „Depot“, „Krypto“: Bestand von Wallets über die öffentliche Adresse (Solana, Ethereum, Polygon und andere Netzwerke, die Zerion kennt) mit Wert in Euro, dazu Börsenbestände von Hand. Der Abruf braucht einen eigenen Zerion-Schlüssel und läuft über die Supabase-Funktion `supabase/functions/wallets`, beim Öffnen höchstens einmal in der Stunde. Sie ist nur für Mitglieder nutzbar und speichert nichts. Adressen, Bestand und Schlüssel gehen dabei unverschlüsselt durch Supabase. Staking und DeFi fehlen. Eintragsart „wallet“
- „Depot“, „Freibetrag“: Freistellungsauftrag und Verbrauch je Bank und Jahr, eingetragen von Hand (Eintragsart „freibetrag“)
- „Depot“, „Was kann ich dafür verkaufen?“: rechnet aus dem freien Rest des Freistellungsauftrags, dem Kurs (von Hand) und den echten Käufen (FIFO), wie viele Stücke einer Aktie oder eines Fonds sich ohne Steuern verkaufen lassen. Teilfreistellung nach § 20 InvStG. Nichts davon wird gespeichert
- „Umsätze“ lassen sich auch danach filtern, ob ein Artikel eingetragen ist und ob die Kategorie per Regel oder von Hand festgelegt ist. So findet man Amazon-Käufe, die nur per Regel in einer Sammelkategorie stehen. „Gleiche Amazon-Bestellung mehrfach“ zeigt Umsätze, an denen derselbe Artikel derselben Bestellung hängt (nur da, wenn es welche gibt)
- Umsätze haben ein freiwilliges Feld „Artikel“. Es steht als Überschrift in der Liste, wenn kein eigener Text da ist, und lässt sich suchen. In der Auswertung zählt weiter der Händler
- „Prüfen“: je Umsatz erst wählen, ob einzeln zuordnen oder Regel anlegen, dann öffnet sich das passende Formular. PayPal-Buchungen ohne Händlername heißen „Händler unbekannt“
- „Prüfen“: Der zuletzt zugeordnete Eintrag bleibt mit „Ändern“ und „Rückgängig“ stehen, bis der nächste zugeordnet oder die App gesperrt wird
- PayPal-Umsätze tragen in allen Umsatzlisten ein kleines blaues „PP“ vor dem Namen, Amazon-Umsätze ein braunes „A“. Die Suche nach „PayPal“ oder „Amazon“ findet sie alle
- „Prüfen“ und „Umsätze“: mit „PayPal“ oder „Amazon“ stehen nur diese Umsätze da. Der Filter bleibt beim Zuordnen aktiv
- Bankumsätze haben ein freiwilliges Feld „Händler / Auftraggeber / Beschreibung“ („Geschenk für Oma“). Der Text steht als Überschrift in der Liste. In der Auswertung zählt der Händler der Regel, ohne passende Regel der eigene Text. Bis v0.40 waren es zwei Felder: Alte Einträge bleiben gespeichert, waren beide gefüllt, stehen beide im Feld
- Regeln, Suche und „Prüfen“ stören sich nicht an Leerzeichen mitten im Wort, wie sie die Bank manchmal liefert („DOMI NOS“)
- Regeln können einen zweiten Text verlangen, z. B. Versicherung und Kennzeichen. Beide müssen vorkommen, egal ob im Titel oder im Verwendungszweck. Solche Regeln haben Vorrang vor Regeln mit nur einem Text
- Regeln können nur für einen genauen Betrag gelten, z. B. ein Abo für 9,99 €, das die Bank nicht von anderen Käufen unterscheidet. Das Vorzeichen ist egal. Solche Regeln haben Vorrang vor Regeln ohne Betrag
- Gibt es schon eine Regel mit dem gleichen Text und Betrag, sagt die App das beim Eintippen. Vorhandene doppelte Regeln sind in den Einstellungen markiert
- Regeln haben ein Feld „Regelmäßig wiederkehrend“ (monatlich, alle 2 Monate, vierteljährlich, alle 4 Monate, halbjährlich, jährlich) für Abos und Verträge. Nur die Regel entscheidet, am einzelnen Umsatz lässt es sich nicht ändern. Was früher einzeln markiert war, steht unter „Fixkosten“ in „Früher einzeln markiert“, bis eine Regel passt oder es erledigt ist. Ein Symbol in der Umsatzliste zeigt, was fix ist
- Übersicht teilt Einnahmen und Ausgaben in „Fix“ und „Flexibel“. Bei Ausgaben entscheidet die Regel, bei Einnahmen die Kategorie: mit „fix“ im Namen fix, sonst flexibel. „Auswertung“ hat unter „Fixkosten“ eine Tabelle nach Kategorie mit Rhythmus, Betrag, Ø pro Monat, pro Jahr und den Abbuchungsmonaten. Kategorien lassen sich auf- und zuklappen. Ein Monat lässt sich antippen, dann stehen nur dessen Abbuchungen da. Bleibt eine Abbuchung aus, steht am Eintrag „vermutlich beendet“ und er zählt nicht mit
- Regeln stehen in den Einstellungen in aufklappbaren Gruppen nach Kategorie oder Rhythmus, wahlweise als Liste von A bis Z. Suche (Text, Händler, Kategorie) und Filter nach einzelnem Rhythmus gelten zusammen. Antippen öffnet eine Regel zum Bearbeiten oder Löschen
- Neue Regeln entstehen unter „Prüfen“ oder in den Einstellungen mit „Neue Regel“, z. B. für Umsätze, die schon zu einer anderen Regel gehören. Passen mehrere Regeln gleich gut, gilt die neueste
- Regeln archivieren statt löschen: Sie gelten nur noch für Umsätze bis zu einem Datum, deren Zuordnung bleibt, auch wenn später eine neue Regel passt. Archivierte Regeln stehen in der Regelliste unter „Archiv“ und lassen sich zurückholen. Ihre Fixkosten zählen nicht mehr mit und stehen unter der Tabelle im „Archiv“

## Aufbau
```
index.html            App-Seite
css/app.css           Layout (hell/dunkel, Handy zuerst)
js/config.js          Projekt-URL und Publishable-Key, nie geheime Keys
js/kategorien.js      Kategorienliste und Umstellung früherer Namen
js/rules.js           Händler vereinheitlichen, Kategorien zuordnen
js/fixkosten.js       Wiederkehrende Umsätze zusammenfassen
js/zeitraum.js        Zeiträume, volle Monate und Vergleiche der Auswertung
js/kontostand.js      Verlauf des Kontostands aus bekannten Ständen und Umsätzen
js/verbrauch.js       Verbrauch und Kosten aus Zählerständen und Preisen, Abgleich mit Abschlägen
js/verbrauch-ansicht.js  Ansicht und Formulare dazu
js/kredit.js          Tilgungsplan und Restschuld eines Kredits, Sondertilgungen
js/kredit-ansicht.js  Ansicht und Formulare dazu
js/bank-csv.js        Bank-CSVs lesen, doppelte Umsätze erkennen
js/amazon-csv.js      Amazon-Bestellungen lesen und Umsätzen zuordnen
js/amazon-ansicht.js  Fenster dazu
js/xlsx.js            Excel-Dateien als CSV-Text lesen
js/trade-republic.js  Transaktionsexport von Trade Republic lesen
js/scalable.js        Transaktionen von Scalable Capital lesen
js/depot.js           Bestand, Einstand und Gewinne aus den Depot-Buchungen, doppelt gezählte Überweisungen
js/depot-ansicht.js   Seite „Depot“ und Import-Fenster dazu
js/krypto.js          Wallets und Börsenbestände: Adressen prüfen, Werte
js/krypto-ansicht.js  Abschnitt „Krypto“ und Formulare dazu
js/tresor.js          Verschlüsselung im Browser
js/offenhalten.js     Tresor beim Neuladen offen halten (bis zur automatischen Sperre)
js/supabase.js        Login und Tabellenzugriff per fetch
js/store.js           Datenschicht
js/app.js             Ansichten und Navigation
sw.js                 Offline-Cache nur für den App-Code
sql/                  Nummerierte Migrations-Skripte, von Hand ausführen
manifest.webmanifest  Installierbar als App
```

## Lokal testen
```
python3 -m http.server 8000
```
Dann http://localhost:8000 öffnen. Achtung: Nach dem Anmelden sind das die echten Daten, es gibt keinen Demo-Modus mehr.

## Neue Version
Bei jeder Änderung `CACHE` in `sw.js`, `version` in `js/config.js` und das `?v=` in `index.html` hochzählen, damit Browser und Handys das Update laden.
