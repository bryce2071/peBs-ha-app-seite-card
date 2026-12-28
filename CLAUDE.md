# Hinweise für Claude

## Versionsnummern und Releases

- Umbenannt am 28.12.2026: Das Repo hieß bis dahin `peBs-app-seite-card`. GitHub leitet alte Adressen weiter; der Marketplace
  behält in Home Assistant Ordner, Domain und Karten-Adresse unverändert – dort heißt also nichts neu.
- Jede Änderung an `peBs-app-seite-card.js` bekommt eine neue Versionsnummer `x.y.z`: Fehlerbehebung → z, neue Funktion → y, große Umstellung → x.
- Die Nummer steht hier:
  - `peBs-app-seite-card.js` (`VERSION`)
- Nach dem Push auf `main` legt die Action „Release“ (`.github/workflows/release.yml`) Tag und GitHub-Release mit dieser Nummer an (ohne „v“, z. B. `1.4.0`). Die Commit-Texte seit dem letzten Release werden zu den Release-Notes, die Home Assistant im Update-Dialog zeigt – deshalb als Betreff „x.y.z: Was ist neu“ und darunter kurz auf Deutsch, was sich ändert.
- Ohne neue Nummer gibt es kein Release, und der Marketplace in Home Assistant bietet kein Update an; die Action schlägt dann fehl. Tags und Releases nicht von Hand anlegen oder verschieben.
- In Home Assistant installieren: warten, bis GitHub das Release in der Liste zeigt (`gh api repos/bryce2071/peBs-ha-app-seite-card/releases --jq '.[0].tag_name'` ergibt `x.y.z`; das dauert manchmal einige Minuten, vorher sieht es der Marketplace nicht), dann im Marketplace `update_information` und `download` für dieses Repo, danach die App bzw. den Browser neu laden.

## Wie die Karte arbeitet

- Sie nutzt dieselben Aufrufe wie die Ingress-Seite von Home Assistant, alle über `hass.callWS` mit `type: "supervisor/api"`:
  - `GET /addons/<slug>/info` → `ingress_url`, `state`, `name`
  - `POST /ingress/session` → Sitzung; die Karte setzt sie als Cookie `ingress_session` (Pfad `/api/hassio_ingress/`, `SameSite=Strict`, bei https `Secure`)
  - `POST /ingress/validate_session` mit `{session}` jede Minute, solange die Karte eingehängt ist; schlägt das fehl, wird eine neue Sitzung geöffnet
- Beim Aushängen (anderer Tab) stoppt sie Timer und entfernt den iframe; beim Einhängen startet sie neu.
- `test/test_karte.js` spielt diese Abläufe mit Attrappen durch: `node test/test_karte.js peBs-app-seite-card.js` (läuft auch in der Action „Prüfen“).

## Veröffentlichung: Lizenz, Haftungsausschluss, keine echten Daten

Das Repo ist öffentlich. Seit 6.12.2026 gilt (so für alle peBs-Repos festgelegt):

- Lizenz MIT (Datei `LICENSE`). Die README endet mit dem Abschnitt „Haftungsausschluss“ (privates Hobbyprojekt,
  kostenlos und ohne Gewähr, Nutzung auf eigene Gefahr, darunter eine englische Zeile) – beim Überarbeiten der
  README stehen lassen.
- Tests, Beispiele und Kommentare nur mit erfundenen Namen und Orten (z. B. „Musterstadt“): keine echten Namen,
  Adressen, Koordinaten, Kennzeichen, Vertrags- oder Versichertennummern, Zugangsdaten oder Messwerte.
