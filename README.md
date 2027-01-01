# App-Seite

Zeigt die Weboberfläche einer Home-Assistant-App (früher „Add-on“), z. B. evcc, Node-RED oder
Zigbee2MQTT, als Karte im Dashboard – am besten als eigener Tab in einer Panel-Ansicht. Dann kann der
Seitenleisten-Eintrag der App verschwinden.

Eine normale Webseiten-Karte mit der Ingress-Adresse einer App zeigt „401: Unauthorized“, solange keine
Ingress-Sitzung offen ist. Die öffnet Home Assistant sonst nur über den Seitenleisten-Eintrag der App.
Diese Karte öffnet die Sitzung selbst und hält sie offen, genau so, wie Home Assistant es in der
Seitenleiste macht. Das klappt im Heimnetz, über VPN und über Nabu Casa, auch in der Handy-App.

*English: Shows an app's (add-on's) ingress web UI as a dashboard card, e.g. as a full-screen tab in a
panel view. The card opens and keeps alive its own ingress session, so there is no "401: Unauthorized"
and no need for the app's sidebar entry. German user interface.*

Alle Einstellungen der Karte lassen sich ab 1.1.0 im Karten-Editor von Home Assistant in Feldern ändern.

## Installation

1. **Einstellungen → Marketplace → Über Link hinzufügen** und
   `https://github.com/bryce2071/peBs-ha-app-seite-card` eintragen (Typ *Dashboard*), dann **peBs App-Seite**
   herunterladen. Die Ressource trägt der Marketplace selbst ein.
2. Browser bzw. App einmal neu laden. Danach steht „peBs App-Seite“ in der Kartenauswahl.

## Einrichten

1. Slug der App herausfinden: **Einstellungen → Apps →** die App öffnen. Der Slug steht in der
   Adresszeile, z. B. `49686a9f_evcc`.
2. Im Dashboard einen neuen Tab (Ansicht) mit dem Ansichtstyp **Panel** anlegen und darin die Karte mit
   diesem Slug einfügen (Code-Editor, siehe Beispiel).
3. Wenn die App im Tab läuft, kann der Seitenleisten-Eintrag weg: **Einstellungen → Apps →** die App →
   **In der Seitenleiste anzeigen** ausschalten.

## Beispiel

Ein Tab „evcc“ in der Raw-Konfiguration des Dashboards:

```yaml
title: evcc
path: evcc
type: panel
cards:
  - type: custom:pebs-app-seite-card
    app: 49686a9f_evcc
```

## YAML-Felder

| Feld | Bedeutung |
|---|---|
| `app` | Slug der App, z. B. `49686a9f_evcc` |
| `pfad` | optional, Unterseite innerhalb der App, z. B. `ui/` |

## Hinweise

- Braucht Home Assistant 2026.12 oder neuer.
- Funktioniert auch für Benutzer ohne Administratorrechte, wenn die App selbst dafür freigegeben ist
  (`panel_admin: false` in der App, z. B. bei evcc). Sonst zeigt die Karte „nur für Administratoren freigegeben“.
- In einer Panel-Ansicht füllt die Karte die ganze Fläche unter der Kopfzeile, in anderen Ansichten den
  Platz bis zum unteren Bildschirmrand.
- Solange die Karte zu sehen ist, bestätigt sie die Ingress-Sitzung jede Minute; kommt die Handy-App aus
  dem Hintergrund zurück, prüft sie die Sitzung sofort und öffnet bei Bedarf eine neue.
- Läuft die App gerade nicht, zeigt die Karte einen Hinweis und versucht es nach ein paar Sekunden erneut.
- Wer die Datei vorher von Hand eingebunden hatte (`/local/peBs-app-seite-card/peBs-app-seite-card.js`),
  entfernt diese Ressource (**Einstellungen → Dashboards → ⋮ → Ressourcen**), sonst lädt der Browser die
  ältere Fassung.

## Lizenz

MIT

## Haftungsausschluss

Privates Hobbyprojekt – kostenlos und ohne Gewähr. Die Nutzung erfolgt auf eigene Gefahr; prüfe Ergebnisse und
Einstellungen selbst, bevor du dich darauf verlässt.

*Private hobby project, provided free of charge and without any warranty – use at your own risk.*
