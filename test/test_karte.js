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
      assert.strictEqual(msg.type, "supervisor/api");
      if (msg.endpoint === "/addons/49686a9f_evcc/info" && msg.method === "get") {
        return {
          name: "evcc",
          ingress: true,
          ingress_url: "/api/hassio_ingress/TOKEN/",
          state: optionen.zustand || "started",
        };
      }
      if (msg.endpoint === "/ingress/session" && msg.method === "post") {
        if (optionen.sitzungKaputt) throw new Error("Verbindung weg");
        const s = `sitzung${++nr}`;
        gueltig.add(s);
        return { session: s };
      }
      if (msg.endpoint === "/ingress/validate_session" && msg.method === "post") {
        if (!gueltig.has(msg.data.session)) throw new Error("401");
        return null;
      }
      throw new Error(`unerwartet: ${msg.method} ${msg.endpoint}`);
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
  assert.strictEqual(hass.aufrufe.filter((a) => a.endpoint === "/ingress/session").length, 1);

  // 4) Intervall bestätigt die Sitzung
  const [halteId, halte] = [...timer.intervalle.entries()][0];
  assert.strictEqual(halte.ms, 60000);
  halte.fn(); await warte(); await warte();
  assert.deepStrictEqual(hass.aufrufe.at(-1), { type: "supervisor/api", endpoint: "/ingress/validate_session", method: "post", data: { session: "sitzung1" } });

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

  console.log("Alle Prüfungen bestanden");
})().catch((e) => { console.error("FEHLER:", e); process.exit(1); });
