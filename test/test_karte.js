// Simulierter Ablauf der Karte mit Attrappen für Browser und Home Assistant
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const kartenPfad = process.argv[2];

// --- Attrappen -------------------------------------------------------------
const timer = { intervalle: new Map(), timeouts: new Map(), naechsteId: 1 };
global.setInterval = (fn, ms) => { const id = timer.naechsteId++; timer.intervalle.set(id, { fn, ms }); return id; };
global.clearInterval = (id) => timer.intervalle.delete(id);
global.setTimeout = (fn, ms) => { const id = timer.naechsteId++; timer.timeouts.set(id, { fn, ms }); return id; };
global.clearTimeout = (id) => timer.timeouts.delete(id);

const lauscher = { window: {}, document: {} };
function machLauscher(ziel) {
  return {
    addEventListener: (typ, fn) => { (lauscher[ziel][typ] ||= new Set()).add(fn); },
    removeEventListener: (typ, fn) => { lauscher[ziel][typ]?.delete(fn); },
  };
}
global.window = global;
Object.assign(global, machLauscher("window"));
global.innerHeight = 900;
global.scrollY = 0;
global.requestAnimationFrame = (fn) => fn();

const cookies = [];
global.document = {
  visibilityState: "visible",
  set cookie(wert) { cookies.push(wert); },
  get cookie() { return cookies.join("; "); },
  ...machLauscher("document"),
};
global.location = { protocol: "https:" };

function machSchatten() {
  const schatten = {
    _html: "",
    iframe: null,
    hinweis: null,
    set innerHTML(html) {
      this._html = html;
      this.iframe = html.includes("<iframe")
        ? { title: "", src: "", lauscher: {}, addEventListener(t, f) { this.lauscher[t] = f; } }
        : null;
      this.hinweis = html.includes('class="hinweis"') ? { textContent: "" } : null;
    },
    get innerHTML() { return this._html; },
    querySelector(sel) { return sel === "iframe" ? this.iframe : sel === ".hinweis" ? this.hinweis : null; },
  };
  return schatten;
}

global.HTMLElement = class {
  constructor() {
    this.isConnected = false;
    this.style = { werte: {}, setProperty(k, v) { this.werte[k] = v; } };
  }
  attachShadow() { this.shadowRoot = machSchatten(); return this.shadowRoot; }
  getBoundingClientRect() { return { width: 800, top: 56 }; }
};
const definiert = {};
global.customElements = { get: (n) => definiert[n], define: (n, k) => { definiert[n] = k; } };

// --- Karte laden -----------------------------------------------------------
vm.runInThisContext(fs.readFileSync(kartenPfad, "utf8"), { filename: kartenPfad });
const Karte = customElements.get("pebs-app-seite-card");
assert.ok(Karte, "Karte nicht registriert");
assert.ok(window.customCards.some((k) => k.type === "pebs-app-seite-card" && k.name === "peBs App-Seite"));

const warte = () => new Promise((r) => setImmediate(r));

function machHass(optionen = {}) {
  const aufrufe = [];
  let nr = 0;
  const gueltig = new Set();
  return {
    aufrufe,
    gueltig,
    callWS: async (msg) => {
      aufrufe.push(JSON.parse(JSON.stringify(msg)));
      if (optionen.gesperrt) throw { code: "unauthorized", message: "Unauthorized" };
      if (msg.type === "supervisor/ingress/info") {
        assert.deepStrictEqual(Object.keys(msg), ["type", "slug"]);
        assert.strictEqual(msg.slug, "49686a9f_evcc");
        return {
          name: "evcc",
          slug: "49686a9f_evcc",
          version: "1.0.0",
          ingress_url: optionen.ohneSeite ? null : "/api/hassio_ingress/TOKEN/",
          state: optionen.zustand || "started",
        };
      }
      if (msg.type === "supervisor/ingress/session") {
        assert.deepStrictEqual(msg, { type: "supervisor/ingress/session", slug: "49686a9f_evcc" });
        const s = `sitzung${++nr}`;
        gueltig.add(s);
        return { session: s };
      }
      if (msg.type === "supervisor/ingress/validate_session") {
        if (!gueltig.has(msg.session)) throw { code: "unknown_error", message: "Ingress session is not valid" };
        return null;
      }
      throw new Error(`unerwartet: ${msg.type}`);
    },
  };
}

(async () => {
  // 1) Fehlende App im Config -> Fehler
  assert.throws(() => new Karte().setConfig({}), /Slug der App/);

  // 2) Normaler Ablauf: Config, eingehängt, dann hass
  const karte = new Karte();
  karte.setConfig({ app: "49686a9f_evcc" });
  karte.isConnected = true;
  karte.connectedCallback();
  assert.strictEqual(karte.shadowRoot.innerHTML, "", "ohne hass darf nichts starten");
  const hass = machHass();
  karte.hass = hass;
  await warte(); await warte();
  assert.strictEqual(karte.shadowRoot.iframe.src, "/api/hassio_ingress/TOKEN/");
  assert.strictEqual(karte.shadowRoot.iframe.title, "evcc");
  assert.strictEqual(cookies.at(-1), "ingress_session=sitzung1;path=/api/hassio_ingress/;SameSite=Strict;Secure");
  assert.strictEqual(timer.intervalle.size, 1, "Halte-Intervall fehlt");
  assert.strictEqual(karte.style.werte["--pebs-app-seite-hoehe"], "844px");

  // 3) Weitere hass-Updates starten nichts neu
  karte.hass = hass; karte.hass = hass;
  await warte();
  assert.strictEqual(hass.aufrufe.filter((a) => a.type === "supervisor/ingress/session").length, 1);

  // 4) Intervall bestätigt die Sitzung
  const [halteId, halte] = [...timer.intervalle.entries()][0];
  assert.strictEqual(halte.ms, 60000);
  halte.fn(); await warte(); await warte();
  assert.deepStrictEqual(hass.aufrufe.at(-1), { type: "supervisor/ingress/validate_session", session: "sitzung1" });

  // 5) Abgelaufene Sitzung -> neue Sitzung + neues Cookie
  hass.gueltig.clear();
  halte.fn(); await warte(); await warte(); await warte();
  assert.strictEqual(cookies.at(-1), "ingress_session=sitzung2;path=/api/hassio_ingress/;SameSite=Strict;Secure");

  // 6) Zurück in den Vordergrund -> sofort prüfen
  const vorher = hass.aufrufe.length;
  for (const fn of lauscher.document.visibilitychange) fn();
  await warte(); await warte();
  assert.ok(hass.aufrufe.length > vorher, "Sichtbarkeit löst keine Prüfung aus");

  // 7) Aushängen räumt auf
  karte.isConnected = false;
  karte.disconnectedCallback();
  assert.strictEqual(timer.intervalle.has(halteId), false, "Intervall läuft weiter");
  assert.strictEqual(karte.shadowRoot.innerHTML, "");
  assert.strictEqual(lauscher.document.visibilitychange.size, 0);
  // Ein späterer Sichtbarkeitswechsel macht nichts mehr
  const anzahl = hass.aufrufe.length;
  await karte._halteSitzung();
  assert.strictEqual(hass.aufrufe.length, anzahl);

  // 8) Wieder einhängen -> neue Sitzung, Seite wieder da
  karte.isConnected = true;
  karte.connectedCallback();
  await warte(); await warte();
  assert.strictEqual(karte.shadowRoot.iframe.src, "/api/hassio_ingress/TOKEN/");

  // 9) App gestoppt -> Hinweis und neuer Versuch geplant
  const k2 = new Karte();
  k2.setConfig({ app: "/49686a9f_evcc/", pfad: "/unterseite" });
  k2.isConnected = true;
  timer.timeouts.clear();
  k2.hass = machHass({ zustand: "stopped" });
  k2.connectedCallback();
  await warte(); await warte();
  assert.match(k2.shadowRoot.hinweis.textContent, /evcc läuft gerade nicht/);
  assert.strictEqual(timer.timeouts.size, 1, "kein neuer Versuch geplant");

  // 10) Pfad wird angehängt, Slug bereinigt
  const k3 = new Karte();
  k3.setConfig({ app: "/49686a9f_evcc/", pfad: "/unterseite" });
  k3.isConnected = true;
  k3.hass = machHass();
  await warte(); await warte();
  assert.strictEqual(k3.shadowRoot.iframe.src, "/api/hassio_ingress/TOKEN/unterseite");

  // 11) Nur für Administratoren freigegeben -> klarer Hinweis, kein neuer Versuch
  const k4 = new Karte();
  k4.setConfig({ app: "49686a9f_evcc" });
  k4.isConnected = true;
  timer.timeouts.clear();
  k4.hass = machHass({ gesperrt: true });
  await warte(); await warte();
  assert.match(k4.shadowRoot.hinweis.textContent, /nur für Administratoren/);
  assert.strictEqual(timer.timeouts.size, 0, "versucht es trotz fehlender Rechte erneut");

  // 12) App ohne Weboberfläche -> Hinweis
  const k5 = new Karte();
  k5.setConfig({ app: "49686a9f_evcc" });
  k5.isConnected = true;
  k5.hass = machHass({ ohneSeite: true });
  await warte(); await warte();
  assert.match(k5.shadowRoot.hinweis.textContent, /keine Weboberfläche/);

  console.log("Alle Prüfungen bestanden");
})().catch((e) => { console.error("FEHLER:", e); process.exit(1); });
