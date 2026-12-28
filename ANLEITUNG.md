# Trnava gemeinsam: Einrichtung

Adresse der App: <https://lieselei.github.io/trnava/>

Reiseführer, Lokale und Shops gehen sofort. Damit alle denselben Kalender, dieselben Treffpunkte und denselben Chat sehen, braucht die App einmalig eine kostenlose Datenbank bei Google Firebase. Das dauert etwa zehn Minuten.

## 1. Datenbank anlegen

1. Auf <https://console.firebase.google.com> anmelden und ein Projekt erstellen. Google Analytics ausschalten. Der kostenlose Tarif „Spark“ reicht.
2. **Realtime Database** öffnen (nicht Firestore), **Datenbank erstellen**, Standort **Belgien (europe-west1)**, **im gesperrten Modus starten**.
3. Reiter **Regeln**: den ganzen Inhalt durch den Text aus [`firebase-regeln.json`](firebase-regeln.json) ersetzen und **veröffentlichen**. Ohne diesen Schritt ist die Gruppe nicht nutzbar.

## 2. Gruppencode und Anmeldung

1. **Authentication** öffnen, **Anmeldemethode**, **Anonym** einschalten. So braucht niemand ein Konto.
2. Einen Gruppencode ausdenken: Großbuchstaben, Ziffern und Bindestrich, schwer zu erraten, zum Beispiel nach dem Muster `TRNAVA-` plus acht zufällige Zeichen.
3. In der Realtime Database unter **Daten** eintragen: Schlüssel `codes`, darunter den Code als Schlüssel mit dem Wert `true` (Typ Boolean, nicht Text).

   ```
   codes
     └─ DEIN-CODE: true
   ```

Der Code ist der Schlüssel zur Gruppe. Dieses Repository ist öffentlich, also den Code **nie** hier eintragen.

## 3. App verbinden

1. In Firebase: **Projekteinstellungen**, **Meine Apps**, Web-App (`</>`) hinzufügen. Hosting wird nicht gebraucht.
2. Die angezeigten Werte in [`config.js`](config.js) anstelle von `null` einsetzen. Wichtig ist, dass `databaseURL` dabei ist (steht auch oben in der Realtime Database). Diese Werte sind keine Geheimnisse.

## 4. Gruppe einladen

App öffnen, Namen und Code eingeben, dann oben auf den eigenen Namen tippen: **Einladungslink kopieren** und an die Gruppe schicken. Am Handy über „Zum Startbildschirm“ wie eine App ablegen.

## Gut zu wissen

- Alle mit dem Code sehen alles und können Termine und Treffpunkte ändern oder löschen. Nachrichten löscht nur, wer sie geschrieben hat.
- Farben im Kalender: Uni ist gelb. Freizeit ist grün, sobald man zugesagt hat, sonst grau. Kulturtipps sind ausgegraut und werden grün, wenn man selbst teilnimmt.
- Es gibt keine Push-Nachrichten. Neue Nachrichten zeigt die Zahl beim Chat, solange die App offen ist. Für Dringendes besser anrufen.
- Der Chat zeigt die letzten 300 Nachrichten.
- Die Anmeldung hängt am Gerät und Browser. Wer den Browserspeicher löscht, meldet sich mit dem Code neu an und kann alte eigene Nachrichten nicht mehr löschen.
- Code zu weit verbreitet? In Firebase unter `codes` löschen und einen neuen anlegen. Die alten Einträge bleiben unter dem alten Code.
- Gespeichert werden Namen, Nachrichten und Einträge. Sagt der Gruppe Bescheid und löscht das Firebase-Projekt nach der Reise.

## Inhalte ändern

Uni-Termine (`uni`), Lokale, Tipps und Veranstaltungen stehen in [`data.js`](data.js), ein Eintrag pro Zeile. Sie stammen aus einer Online-Recherche vom 28. Dezember 2026 und sind nicht vor Ort geprüft.

Mitgeliefert: Firebase JS SDK 11.10.0 (Apache-2.0), Schriften Gabarito und Figtree (SIL Open Font License).
