# ESV Handball – Projektanleitung für Claude

Web-App (PWA) für die Handball-Teams der **Eickener SpVg (ESV)** und der **JSG Eicken-Buer-Oldendorf**.
Live: https://edgar-p-1983.github.io/handball-eicken/ · Besitzer: Edgar (spricht Deutsch, nutzt meist das Handy).
Antworten auf Deutsch, kurz und ohne Fachjargon.

## Sparsam arbeiten (wichtig)

- Kleine Änderungen (Texte, Farben, Abstände): nur Build, JavaScript-Syntax prüfen, veröffentlichen, Live-`version.json` prüfen. **Keine** großen Testläufe.
- Ausführliche Tests (Playwright, `entwicklung/tests/`) nur bei Push, Installation, Service Worker, Worker, Datenabruf – oder wenn Edgar darum bittet. Simulierte Tests als simuliert kennzeichnen.
- Nicht unnötig Dateien ganz lesen; `src.html` ist groß – gezielt mit grep/Zeilenbereichen arbeiten.
- Bei großen Aufgaben (Umbau Datenquelle, Push, Worker) vor dem Festlegen des Vorgehens den Advisor fragen, falls er aktiv ist.

## Aufbau

| Teil | Wo | Hinweis |
|---|---|---|
| App-Vorlage | `entwicklung/src.html` | **Hier ändern**, nie direkt in `index.html` |
| Build | `python3 entwicklung/build_pages.py` | schreibt `index.html` (BUILD = Zeitstempel), `version.json`, Icons, Manifest; braucht Pillow (`pip install pillow`) |
| Veröffentlicht | `index.html`, `sw.js`, `manifest.webmanifest`, `version.json`, Icons, `badge-96.png`, `fonts/`, `data/` | Pages wird von `.github/workflows/update.yml` zusammengestellt |
| Daten | `scripts/update.py` → `data/*.json` | liest bisher die öffentlichen nuLiga-Seiten |
| Automatik | `.github/workflows/update.yml` | Daten alle 15 min/täglich; jeder Push auf `main` = kompletter Lauf mit Veröffentlichung |
| Cloudflare Worker | `worker/` (`index.js`, `nuliga.js` = Live-Stand aus der offiziellen Schnittstelle, `live.js` = Reserve aus dem Spielplan, `push.js`, `versand.js` = Warteschlange für Mitteilungen: verlegt, Erinnerung, Anpfiff, Halbzeit, Endstand; `texte.js`), Deploy über `.github/workflows/dienst.yml` | Fahrzeit, Adresssuche, `/live`, Web Push, Anstoß der Daten-Automatik (Cron */5) |
| Tests | `entwicklung/tests/` | aus dem Repo-Hauptordner starten; Mitteilungen: `node entwicklung/tests/versand_test.mjs`; `live_ep_test.mjs`/`live_zeit_test.mjs` brauchen eine lokale Kopie der nuLiga-Spielplanseite (`NULIGA_DUMP`), die bewusst nicht im Repo liegt |

**Ablauf einer App-Änderung:** `entwicklung/src.html` ändern → Build → JS-Syntax prüfen (Skripte aus `index.html` mit `node --check`) → `git diff` kurz ansehen (Design nur ändern, wenn gewünscht) → Commit auf `main` → Workflow „Daten aktualisieren und Seite veröffentlichen“ abwarten → Live-`version.json` muss die neue BUILD-Nummer zeigen. Bei Cloud-Sitzungen ggf. Branch + Pull Request, Edgar gibt frei.

Manuelle Datenaktualisierung: leerer Commit `Manuelle Aktualisierung` auf `main`.

## Feste Regeln

1. **Keine Geheimnisse** im Code, in Commits oder im Chat. Zugangsdaten nur als GitHub Secrets (Edgar trägt sie selbst ein): `NULIGA_CLIENT_ID`/`NULIGA_CLIENT_SECRET` (ESV), `NULIGA_JSG_CLIENT_ID`/`NULIGA_JSG_CLIENT_SECRET` (JSG), `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `ORS_API_KEY`, `GH_DISPATCH_TOKEN`.
2. **Keine Spielernamen** speichern oder anzeigen (Minderjährige). Keine Namen/Telefonnummern von Ansprechpartnern übernehmen.
3. **Keine undokumentierten nuLiga-/nuScoreLive-Schnittstellen** ausprobieren. Erlaubt: öffentliche Seiten (siehe unten) und die offizielle nuPortalRS-Schnittstelle.
4. Die HSG Grönegau-Melle A-Jugend wird **nicht** aufgenommen.
5. Schriften nur lokal (`fonts/`), keine Google-Fonts-Verbindung.
6. Der eingebettete nuLiga-Ticker (iframe) ist fremd und kann Namen enthalten; die App-Texte sagen das.
7. Commits enden mit den Zeilen `Co-Authored-By:` und `Claude-Session:` laut Sitzungsvorgabe.

## nuLiga – Stand 17.12.2026

- **Offizielle Schnittstelle nuPortalRS** (`https://hbde-portal.liga.nu/rs`), Doku `/rs/documentation/`. Token: `POST /rs/auth/token`, Form `grant_type=client_credentials`, `client_id`, `client_secret`, `scope=nuPortalRS_club`, gilt 300 s.
- **Nur mit `curl` aufrufen** – ein Schutzdienst sperrt Pythons `urllib` (HTTP 403).
- Verbände/Vereine: Verband `HVNB`; ESV = Vereinsnummer **462** (Website-ID 32392); JSG = **680** (Website-ID 32655).
- Funktioniert (Vereinszugang): `/2014/federations/HVNB/clubs/{nr}`, `.../teams`, `.../meetings?fromDate&toDate&maxResults`, `.../teams/{teamId}/table`, `.../teams/{teamId}/groupmeetings`, `/2018/federations/HVNB/clubs/{nr}/meetings?liveMeetings=true` bzw. `?currentMeetings=true`. Antworten ohne Zwischenspeicher (`max-age=0`).
- Teams können mehrere Gruppen haben (Vorrunde + Hauptrunde) – die aktuelle Gruppe wählen.
- **Gesperrt** („no scope for request“): Gruppen- und Spieldetails, `meetingEvents` (Tore, Strafen, Verlauf). Laut HVNB (Sven Petters, 16.12.) eine bewusste Entscheidung der Landesverbände, ändert sich auch mit Handball360 nicht. Kein eigener Live-Ticker.
- Die HVNB-nuLiga-Startseite untersagt automatisiertes Auslesen und Weiterverarbeitung (außer für Partner mit Vereinbarung). Deshalb geplant: Spielplan, Ergebnisse, Tabellen von `scripts/update.py` auf nuPortalRS umstellen. Spielberichts-Auswertung nicht ausbauen, bis der HVNB Edgars Fragen (Spielberichte, Gegnerlogos, Handball360) beantwortet hat.
- Testdaten aus der Schnittstelle datensparsam behandeln: direkt auf benötigte Felder reduzieren, keine vollständigen Antworten speichern oder ins Protokoll schreiben (öffentliches Repo!).

## Live-Test am 20.12.2026

- Workflow `.github/workflows/live-test.yml` startet per Zeitplan um 14:25 MEZ (oder per Hand: `gh api -X POST repos/Edgar-P-1983/handball-eicken/actions/workflows/live-test.yml/dispatches -f ref=main -f 'inputs[mode]=live'`). Skript `scripts/live_test.py`: JSG mB (Spiel 39, 15 Uhr, Fenster 14:45–16:50) und 2. Herren (Spiel 45, 17 Uhr, Fenster 16:45–19:00); alle 20 s Schnittstelle (`live` = liveMeetings, `tag` = Spieltagsliste), jede Minute der App-Dienst (`app`).
- **Auswertung:** Job-Log holen (`gh api repos/Edgar-P-1983/handball-eicken/actions/runs/<RID>/jobs` → `.../actions/jobs/<JID>/logs > livetest.txt`), dann `python3 entwicklung/live_auswertung.py livetest.txt`. Fragen: Zählt der Stand während des Spiels mit (Takt, Schritte)? Ab wann `live=true`, wann `finished`? Vorsprung gegenüber `app`? Neue Live-Felder? Danach Empfehlung, ob `/live` künftig die Schnittstelle nutzt. App-Code erst nach Edgars Zustimmung ändern.
- Danach können `live-test.yml`, `nuliga-test.yml`, `scripts/nuliga_test.py`, `scripts/live_test.py` und `.github/nuliga-test.pub.pem` entfernt werden.

## Offene Punkte

- Umstellung der Datenquelle auf nuPortalRS (ESV + JSG), danach Spielberichte nur nach HVNB-Antwort.
- Android: doppeltes Push-Popup (Chrome-Hinweis) – Abhilfe in `sw.js` eingebaut, auf echtem Gerät unbestätigt.
- Impressum und vollständige Datenschutzerklärung (braucht Name/Anschrift des Betreibers und Zustimmung des Vereins für Name/Wappen).
- Optional: Google Play über ein Vereinskonto, OSM-Quellenangabe, Kalender-Erinnerungen.
