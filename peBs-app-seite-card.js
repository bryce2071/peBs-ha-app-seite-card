/*
 * peBs App-Seite (pebs-app-seite-card) – Version 1.1.0
 *
 * Zeigt die Weboberfläche einer Home-Assistant-App (z. B. evcc) als Karte,
 * am besten in einer Panel-Ansicht (ein Tab, der die ganze Fläche nutzt).
 *
 * Warum eine eigene Karte? Eine normale Webseiten-Karte mit der Ingress-Adresse
 * einer App zeigt "401: Unauthorized", solange keine Ingress-Sitzung offen ist.
 * Die öffnet Home Assistant sonst nur, wenn man die App über ihren
 * Seitenleisten-Eintrag aufruft. Diese Karte öffnet die Sitzung selbst und hält
 * sie offen – genau so, wie Home Assistant es in der Seitenleiste macht.
 * Das geht auch ohne Administratorrechte, wenn die App dafür freigegeben ist
 * (Befehle supervisor/ingress/…, ab Home Assistant 2026.12).
 *
 * Beispiel:
 *   type: custom:pebs-app-seite-card
 *   app: 49686a9f_evcc   # Slug der App (steht in der Adresse der App-Seite)
 *   pfad: ""             # optional: Unterseite innerhalb der App
 */

const VERSION = "1.1.0";
const KARTEN_TYP = "pebs-app-seite-card";
const HALTEN_ALLE_MS = 60 * 1000; // Home Assistant bestätigt die Sitzung ebenfalls jede Minute
const NEUER_VERSUCH_MS = 10 * 1000;

const STIL = `
  :host { display: block; height: 100%; }
  ha-card {
    height: 100%;
    min-height: calc(var(--pebs-app-seite-hoehe, 70vh) - var(--safe-area-inset-bottom, 0px));
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  iframe { flex: 1 1 auto; width: 100%; min-height: 0; border: 0; display: block; }
  .hinweis { margin: auto; padding: 24px; text-align: center; color: var(--secondary-text-color); }
`;

// ------------------------------------------------------------------ Felder im Karten-Editor (gleich in allen peBs-Karten)
// Macht alle Einstellungen einer Karte im Editor von Home Assistant als Felder änderbar, ohne Code. Karten geben
// PebsFelder.form([...]) in getConfigForm() zurück, Zeilen einer Entitäten-Karte PebsFelder.element([...]) in getConfigElement()
// (dort kennt Home Assistant getConfigForm nicht). Lange Listen immer ans Ende, Überschriften und Farben nach oben.
// Keine Listen in Listen: Home Assistant öffnet je Eintrag ein Fenster, ein zweites darin geht nicht zuverlässig.
class PebsFelder {
  static feld(name, label, selector, hilfe = "", mehr = {}) { return { name, label, selector, hilfe, ...mehr }; }
  static text(name, label, hilfe, mehr) { return PebsFelder.feld(name, label, { text: {} }, hilfe, mehr); }
  static langtext(name, label, hilfe) { return PebsFelder.feld(name, label, { text: { multiline: true } }, hilfe); }
  static texte(name, label, hilfe) { return PebsFelder.feld(name, label, { text: { multiple: true } }, hilfe); }
  static zahl(name, label, min, max, einheit, hilfe, step = 1) {
    return PebsFelder.feld(name, label, { number: { min, max, step, mode: "box", ...(einheit ? { unit_of_measurement: einheit } : {}) } }, hilfe);
  }
  static schalter(name, label, hilfe) { return PebsFelder.feld(name, label, { boolean: {} }, hilfe); }
  static symbol(name, label) { return PebsFelder.feld(name, label, { icon: {} }); }
  static entitaet(name, label, domain, hilfe, mehr) {
    return PebsFelder.feld(name, label, { entity: domain ? { filter: { domain } } : {} }, hilfe, mehr);
  }
  static wahl(name, label, werte, hilfe, mehr = {}) {
    return PebsFelder.feld(name, label, { select: { mode: "dropdown", options: werte.map(([value, text]) => ({ value: String(value), label: text })), ...mehr } }, hilfe);
  }
  static liste(name, label, titel, zweite, felder, hilfe) {
    const fields = Object.fromEntries(felder.map((f) => [f.name, { label: f.label, selector: f.selector, ...(f.required ? { required: true } : {}) }]));
    return PebsFelder.feld(name, label, { object: { multiple: true, label_field: titel, ...(zweite ? { description_field: zweite } : {}), fields } }, hilfe);
  }
  // Aufklappbare Gruppe; mit name liegen die Werte darin unter diesem Namen, sonst direkt in der Karte
  static gruppe(name, title, icon, schema, offen = false) {
    return { name: name || title, type: "expandable", title, icon, expanded: offen, schema, ...(name ? {} : { flatten: true }) };
  }
  static form(schema) {
    return { schema, computeLabel: (s) => s.label || s.title || s.name, computeHelper: (s) => s.hilfe || "" };
  }
  // Geleerte Felder kommen als undefined – sie sollen den Standard der Karte nicht überschreiben
  static sauber(c) { return Object.fromEntries(Object.entries(c || {}).filter(([, w]) => w !== undefined && w !== null)); }
  static element(schema) {
    if (!customElements.get("pebs-felder-editor")) customElements.define("pebs-felder-editor", class extends HTMLElement {
      set hass(h) { this._h = h; if (this._f) this._f.hass = h; }
      setConfig(c) {
        this._c = c;
        if (!this._f) {
          const f = (this._f = document.createElement("ha-form"));
          Object.assign(f, this.felder);
          f.addEventListener("value-changed", (ev) => {
            ev.stopPropagation();
            this._c = { ...this._c, ...ev.detail.value };
            for (const k of Object.keys(this._c)) if (this._c[k] === undefined) delete this._c[k];
            f.data = this._c;
            this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this._c }, bubbles: true, composed: true }));
          });
          this.appendChild(f);
        }
        this._f.hass = this._h;
        this._f.data = c;
      }
    });
    const e = document.createElement("pebs-felder-editor");
    e.felder = PebsFelder.form(schema);
    return e;
  }
}
// ------------------------------------------------------------------ Ende „Felder im Karten-Editor“

class PebsAppSeiteCard extends HTMLElement {
  static getConfigForm() {
    const F = PebsFelder;
    return F.form([
      F.text("app", "Kennung der App", "Steht in der Adresse der App-Seite (Einstellungen → Apps → App öffnen), z. B. 49686a9f_evcc.", { required: true }),
      F.text("pfad", "Unterseite in der App", "Leer = Startseite der App."),
    ]);
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._hass = null;
    this._config = null;
    this._sitzung = null;
    this._haltenTimer = null;
    this._versuchTimer = null;
    this._aktiv = false;
    this._lauf = 0;
    this._beiSichtbarkeit = () => {
      if (document.visibilityState === "visible") this._halteSitzung();
    };
    this._beiGroesse = () => this._messeHoehe();
  }

  setConfig(config) {
    const app =
      config && typeof config.app === "string" ? config.app.trim().replace(/^\/+|\/+$/g, "") : "";
    if (!app) {
      throw new Error("Bitte unter 'app' den Slug der App angeben, z. B. 49686a9f_evcc");
    }
    const pfad = config.pfad ? String(config.pfad).replace(/^\/+/, "") : "";
    const geaendert = !this._config || this._config.app !== app || this._config.pfad !== pfad;
    this._config = { app, pfad };
    if (geaendert && this.isConnected && this._hass) {
      this._stoppen();
      this._starten();
    }
  }

  set hass(hass) {
    const zumErstenMal = !this._hass;
    this._hass = hass;
    if (zumErstenMal && this.isConnected && this._config) this._starten();
  }

  get hass() {
    return this._hass;
  }

  connectedCallback() {
    window.addEventListener("resize", this._beiGroesse);
    document.addEventListener("visibilitychange", this._beiSichtbarkeit);
    if (this._hass && this._config) this._starten();
    requestAnimationFrame(() => this._messeHoehe());
  }

  disconnectedCallback() {
    window.removeEventListener("resize", this._beiGroesse);
    document.removeEventListener("visibilitychange", this._beiSichtbarkeit);
    this._stoppen();
  }

  getCardSize() {
    return 10;
  }

  getGridOptions() {
    return { columns: "full", rows: 10, min_rows: 4 };
  }

  async _starten() {
    if (this._aktiv) return;
    this._aktiv = true;
    const lauf = ++this._lauf;
    this._zeigeHinweis("Wird geladen …");
    try {
      const info = await this._ingress("info", { slug: this._config.app });
      if (lauf !== this._lauf) return;
      if (!info || !info.ingress_url) {
        this._zeigeHinweis(`Die App „${this._config.app}“ hat keine Weboberfläche über Ingress.`);
        return;
      }
      if (info.state !== "started") {
        throw new Error(`${info.name || this._config.app} läuft gerade nicht`);
      }
      await this._neueSitzung();
      if (lauf !== this._lauf) return;
      this._zeigeSeite(info);
      this._haltenTimer = window.setInterval(() => this._halteSitzung(), HALTEN_ALLE_MS);
    } catch (fehler) {
      if (lauf !== this._lauf) return;
      if (fehler && fehler.code === "unauthorized") {
        // Bleibt so, bis sich die Rechte ändern – deshalb kein neuer Versuch
        this._zeigeHinweis(`Die App „${this._config.app}“ ist nur für Administratoren freigegeben.`);
        return;
      }
      const text = fehler && fehler.message ? fehler.message : String(fehler);
      this._zeigeHinweis(
        `Die App-Seite konnte nicht geöffnet werden (${text}). Neuer Versuch in wenigen Sekunden …`
      );
      this._aktiv = false;
      this._versuchTimer = window.setTimeout(() => {
        this._versuchTimer = null;
        if (this.isConnected && this._hass) this._starten();
      }, NEUER_VERSUCH_MS);
    }
  }

  _stoppen() {
    this._lauf++;
    this._aktiv = false;
    if (this._haltenTimer) {
      clearInterval(this._haltenTimer);
      this._haltenTimer = null;
    }
    if (this._versuchTimer) {
      clearTimeout(this._versuchTimer);
      this._versuchTimer = null;
    }
    this.shadowRoot.innerHTML = "";
  }

  async _neueSitzung() {
    const antwort = await this._ingress("session", { slug: this._config.app });
    const sitzung = antwort && antwort.session;
    if (!sitzung) throw new Error("keine Ingress-Sitzung erhalten");
    document.cookie =
      `ingress_session=${sitzung};path=/api/hassio_ingress/;SameSite=Strict` +
      (location.protocol === "https:" ? ";Secure" : "");
    this._sitzung = sitzung;
  }

  async _halteSitzung() {
    // Nur solange die App-Seite angezeigt wird
    if (!this._haltenTimer || !this._hass) return;
    if (this._sitzung) {
      try {
        await this._ingress("validate_session", { session: this._sitzung });
        return;
      } catch (fehler) {
        // Sitzung abgelaufen – unten wird eine neue geöffnet
      }
    }
    try {
      await this._neueSitzung();
    } catch (fehler) {
      // Verbindung zu Home Assistant gerade weg (z. B. Handy-App im Hintergrund) – gleich noch einmal
      if (this._versuchTimer) clearTimeout(this._versuchTimer);
      this._versuchTimer = window.setTimeout(() => {
        this._versuchTimer = null;
        this._halteSitzung();
      }, NEUER_VERSUCH_MS);
    }
  }

  _ingress(befehl, daten) {
    return this._hass.callWS({ type: `supervisor/ingress/${befehl}`, ...daten });
  }

  _zeigeSeite(info) {
    const basis = info.ingress_url.endsWith("/") ? info.ingress_url : `${info.ingress_url}/`;
    this.shadowRoot.innerHTML = `<style>${STIL}</style><ha-card><iframe allow="fullscreen"></iframe></ha-card>`;
    const rahmen = this.shadowRoot.querySelector("iframe");
    rahmen.title = info.name || this._config.app;
    rahmen.addEventListener("load", () => this._messeHoehe());
    rahmen.src = basis + this._config.pfad;
    this._messeHoehe();
  }

  _zeigeHinweis(text) {
    this.shadowRoot.innerHTML = `<style>${STIL}</style><ha-card><div class="hinweis"></div></ha-card>`;
    this.shadowRoot.querySelector(".hinweis").textContent = text;
    this._messeHoehe();
  }

  // Füllt den Platz vom oberen Rand der Karte bis zum unteren Bildschirmrand
  _messeHoehe() {
    const rect = this.getBoundingClientRect();
    if (!rect.width) return; // gerade nicht sichtbar
    const oben = Math.max(0, rect.top + (window.scrollY || 0));
    const hoehe = Math.max(300, Math.round(window.innerHeight - oben));
    this.style.setProperty("--pebs-app-seite-hoehe", `${hoehe}px`);
  }
}

if (!customElements.get(KARTEN_TYP)) {
  customElements.define(KARTEN_TYP, PebsAppSeiteCard);
  console.info(
    `%c peBs App-Seite %c ${VERSION} `,
    "color:#fff;background:#2f6db5;font-weight:bold;border-radius:3px 0 0 3px",
    "color:#2f6db5;background:#e8f0fb;border-radius:0 3px 3px 0"
  );
}

window.customCards = window.customCards || [];
if (!window.customCards.some((karte) => karte.type === KARTEN_TYP)) {
  window.customCards.push({
    type: KARTEN_TYP,
    name: "peBs App-Seite",
    description:
      "Weboberfläche einer Home-Assistant-App (z. B. evcc) über Ingress – ohne „401: Unauthorized“.",
    preview: false,
  });
}
