# Einrichtung: Datenbank und Login

Dauert einmalig etwa 15 Minuten, am besten am PC. Keys, Passwörter und E-Mail-Adressen gehören nicht in dieses Repo und nicht in Chats.

## 1. Konten anlegen (Supabase)
1. **Authentication → Users → Add user → Create new user**
2. Je ein Konto für Robert und Nadja mit E-Mail und eigenem Login-Passwort anlegen, dabei **Auto Confirm User** anhaken.
3. **Authentication → Sign In / Providers**: **Allow new users to sign up** ausschalten und speichern.

## 2. Tabellen anlegen (SQL Editor)
1. Inhalt von [`sql/001_grundtabellen.sql`](../sql/001_grundtabellen.sql) einfügen und **Run** klicken.
2. Inhalt von [`sql/mitglieder_eintragen.sql`](../sql/mitglieder_eintragen.sql) einfügen, die beiden Beispiel-Adressen durch eure echten ersetzen (Roberts Adresse kommt zweimal vor, Nadjas einmal), **Run** klicken.
3. Das Ergebnis muss genau zwei Zeilen zeigen: Nadja und Robert.

## 3. App verbinden (auf jedem Gerät)
1. In Supabase oben auf **Connect**: Projekt-URL und Publishable-Key (`sb_publishable_…`) kopieren. Alle Keys stehen auch unter **Settings → API Keys**. Den geheimen Key (`sb_secret_…`) nie verwenden.
2. In der App unter **Einstellungen** den Modus **Echt** wählen, beides eintragen, **Speichern**.
3. Auf **Übersicht** wechseln und anmelden.

## 4. Finanz-Passwort festlegen (nur einmal, auf einem Gerät)
1. Gemeinsames Finanz-Passwort wählen, am besten vier oder mehr zufällige Wörter.
2. Notfall-Code ausdrucken oder abschreiben, zur Kontrolle eintippen und sicher weglegen.
3. Auf allen anderen Geräten reicht danach das Finanz-Passwort.

**Sind Finanz-Passwort und Notfall-Code weg, sind die Daten verloren.**

## Wenn etwas nicht klappt
| Meldung | Lösung |
|---|---|
| Die Tabellen fehlen noch | Skript 001 ausführen |
| Noch nicht freigeschaltet | `mitglieder_eintragen.sql` mit den richtigen Adressen ausführen |
| Konto noch nicht bestätigt | Konto löschen und mit **Auto Confirm User** neu anlegen |
| Keine Verbindung | Im Supabase-Dashboard nachsehen, ob das Projekt pausiert ist |
