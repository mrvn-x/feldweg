'use strict';
// ---------- Welt & Spieldaten ----------
// Maßstab: 5 Welt-Pixel = 1 Meter.

const APP_VERSION = 'v8.1';
const M_PER_PX = 0.2;
const WORLD_W = 3000;
const WORLD_H = 2700;
const BORDER = 90;           // Waldgürtel rundherum
const WOOD_X0 = 1410, WOOD_X1 = 1690;   // Waldstreifen zwischen altem und neuem Land

const ROAD_X = 750;          // Mitte des Feldwegs (senkrecht, 6 m breit)
const ROAD_HALF = 15;
const LANE_O = 8;            // Rechtsverkehr: Abstand der Fahrspur zur Wegmitte
const VERGE = 50;            // Grünstreifen zwischen Weg und Feldern
const L_EDGE = ROAD_X - ROAD_HALF - VERGE;   // Ostkante der linken Felder
const R_EDGE = ROAD_X + ROAD_HALF + VERGE;   // Westkante der rechten Felder
// Waldweg vom Feldweg nach Osten und die Waldstraße (senkrecht) im neuen Land
const FOREST_Y = 1660;
const EAST_X = 2250;
const EAST_Y0 = 230, EAST_Y1 = 2420;          // Anfang und Ende der Waldstraße
const EL_EDGE = EAST_X - ROAD_HALF - VERGE;   // Ostkante der Felder links der Waldstraße
const ER_EDGE = EAST_X + ROAD_HALF + VERGE;   // Westkante der Felder rechts davon

// Hof: oben Gebäude, darunter Stellplätze der Fahrzeuge (Front nach Norden), die Hofgasse,
// die Durchfahr-Reihe der Geräte (Deichsel nach Süden) und der Hinterweg. Links verbindet
// eine Gasse Hofgasse und Hinterweg. Beide Wege münden in den Feldweg.
const YARD = { x: 165, y: 130, w: 520, h: 475 };
const YARD_Y = 400;                          // Hofgasse (waagerecht) zum Feldweg
const BACK_Y = 582;                          // Hinterweg
const AISLE_X = 182;                         // Verbindungsgasse
const PARK_Y = 348;                          // Mitte der Fahrzeuge auf den Stellplätzen
const STALL_X0 = 220, STALL_X1 = 580;        // Bereich der Stellplätze
const SLOT_X0 = 222, SLOT_X1 = 682;          // Bereich der Geräte-Reihe
const SLOT_HITCH_Y = 528;                    // Deichsel/Anbaupunkt abgestellter Geräte
const SILO_POS = { x: 610, y: YARD_Y - LANE_O };
const STALL_W = { tractor: 30, combine: 60 };
const CHAPEL = { x: 1010, y: 130, w: 150, h: 120 };
const CHAPEL_Y = 176;
const POND = { x: 330, y: 2470, rx: 74, ry: 42 };
// Bach (Weltkoordinaten), quert den Feldweg mit einer Brücke
const CREEK = [[-30, 912], [120, 922], [260, 910], [400, 925], [540, 916], [660, 926], [720, 934], [750, 946],
  [784, 958], [830, 988], [950, 1000], [1100, 990], [1250, 1004], [1400, 994], [1520, 1004], [1580, 1060], [1560, 1180], [1590, 1300], [1565, 1400]];

const FIELDS = [
  { id: 0, name: 'Hausacker',     side: 'L', w: 420, h: 268, y: 626,  price: 0 },
  { id: 1, name: 'Kirchweg',      side: 'R', w: 400, h: 320, y: 290,  price: 0 },
  { id: 2, name: 'Eichenschlag',  side: 'R', w: 480, h: 300, y: 660,  price: 3000 },
  { id: 3, name: 'Bachacker',     side: 'L', w: 500, h: 340, y: 960,  price: 4500 },
  { id: 4, name: 'Langer Schlag', side: 'R', w: 400, h: 540, y: 1080, price: 7000 },
  { id: 5, name: 'Sandgrube',     side: 'L', w: 560, h: 400, y: 1380, price: 9500 },
  { id: 6, name: 'Talgrund',      side: 'R', w: 560, h: 360, y: 1700, price: 12500 },
  { id: 7, name: 'Heidefeld',     side: 'L', w: 560, h: 460, y: 1860, price: 16000 },
  { id: 8, name: 'Mühlenacker',   side: 'R', w: 560, h: 420, y: 2140, price: 20000 },
  // hinter dem Wald: Vielecke an der Waldstraße (eine Kante liegt am Grünstreifen der Straße)
  { id: 9,  name: 'Waldwiese',  price: 24000, poly: [[1760, 300], [EL_EDGE, 300], [EL_EDGE, 620], [1830, 580]] },
  { id: 10, name: 'Hohlweg',    price: 28000, poly: [[1760, 760], [EL_EDGE, 760], [EL_EDGE, 1220], [1980, 1220], [1980, 1080], [1760, 1080]] },
  { id: 11, name: 'Rodeland',   price: 33000, poly: [[1770, 1760], [EL_EDGE, 1730], [EL_EDGE, 2120], [1990, 2200], [1790, 2110]] },
  { id: 12, name: 'Fuchsbau',   price: 38000, poly: [[ER_EDGE, 320], [2780, 360], [2840, 620], [ER_EDGE, 660]] },
  { id: 13, name: 'Lange Rodung', price: 45000, poly: [[ER_EDGE, 820], [2700, 780], [2860, 840], [2860, 1500], [ER_EDGE, 1500]] },
  { id: 14, name: 'Moorgrund',  price: 52000, poly: [[ER_EDGE, 1760], [2820, 1720], [2860, 2200], [2560, 2300], [ER_EDGE, 2300]] },
];
for (const f of FIELDS) {
  if (f.poly) { setupPolyField(f); continue; }
  f.rx = ROAD_X;
  f.left = f.side === 'L';
  f.x = f.left ? L_EDGE - f.w : R_EDGE;
  f.ex = f.left ? f.x + f.w : f.x;                    // Zufahrt am Feldrand zum Weg
  f.ey = Math.round(f.y + f.h / 2);
  f.dA = f.left ? 1 : -1;                             // Richtung vom Feld zum Weg (x)
  f.xv = f.left ? f.ex + VERGE / 2 : f.ex - VERGE / 2; // Mitte des Grünstreifens
  f.ha = (f.w * f.h * M_PER_PX * M_PER_PX) / 10000;
  f.horiz = f.w > f.h;                                // Bahnen parallel zur langen Kante
  f.cx = f.x + f.w / 2; f.cy = f.y + f.h / 2;
}

// Vieleck-Feld: Feldkoordinaten (u quer, v längs der Bahnen) entlang der längsten Kante
function setupPolyField(f) {
  const P = f.poly, m = P.length;
  f.east = true;
  f.rx = EAST_X;
  const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
  f.x = Math.floor(Math.min(...xs)); f.y = Math.floor(Math.min(...ys));
  f.w = Math.ceil(Math.max(...xs)) - f.x; f.h = Math.ceil(Math.max(...ys)) - f.y;
  f.left = Math.max(...xs) <= EAST_X;                 // links der Waldstraße
  f.ex = f.left ? EL_EDGE : ER_EDGE;
  const gate = P.map((p, i) => [p, P[(i + 1) % m]]).find(([a, b]) => a[0] === f.ex && b[0] === f.ex);
  f.ey = Math.round((gate[0][1] + gate[1][1]) / 2);
  f.dA = f.left ? 1 : -1;
  f.xv = f.left ? f.ex + VERGE / 2 : f.ex - VERGE / 2;
  // Fläche und Schwerpunkt
  let A = 0, cx = 0, cy = 0, best = 0, bi = 0;
  for (let i = 0; i < m; i++) {
    const [x0, y0] = P[i], [x1, y1] = P[(i + 1) % m];
    const c = x0 * y1 - x1 * y0;
    A += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
    const L = Math.hypot(x1 - x0, y1 - y0);
    if (L > best) { best = L; bi = i; }
  }
  A /= 2; f.cx = cx / (6 * A); f.cy = cy / (6 * A);
  f.ha = (Math.abs(A) * M_PER_PX * M_PER_PX) / 10000;
  // Achsen: v entlang der längsten Kante, u quer dazu
  const [ax, ay] = P[bi], [bx, by] = P[(bi + 1) % m];
  const L = Math.hypot(bx - ax, by - ay);
  const t = [(bx - ax) / L, (by - ay) / L], n = [-t[1], t[0]];
  f.ft = t; f.fn = n;
  const us = P.map((p) => p[0] * n[0] + p[1] * n[1]), vs = P.map((p) => p[0] * t[0] + p[1] * t[1]);
  f.fo = [Math.min(...us), Math.min(...vs)];
  f.cpoly = P.map((p, i) => [us[i] - f.fo[0], vs[i] - f.fo[1]]);
  f.cw = Math.max(...us) - f.fo[0]; f.ch = Math.max(...vs) - f.fo[1];
  // gegen den Uhrzeigersinn (positive Fläche) in Feldkoordinaten
  let ca = 0;
  for (let i = 0; i < m; i++) { const [x0, y0] = f.cpoly[i], [x1, y1] = f.cpoly[(i + 1) % m]; ca += x0 * y1 - x1 * y0; }
  if (ca < 0) { f.cpoly.reverse(); f.poly = [...P].reverse(); }
  f.horiz = false;
}

const CROPS = {
  weizen: { name: 'Weizen', grow: 360, yield: 8.0, price: 210, seed: 90, unlock: 0,    ripe: 'wheat' },
  gerste: { name: 'Gerste', grow: 280, yield: 7.0, price: 190, seed: 80, unlock: 0,    ripe: 'barley' },
  raps:   { name: 'Raps',   grow: 420, yield: 4.0, price: 480, seed: 70, unlock: 3000, ripe: 'rape' },
};
const CROP_ORDER = ['weizen', 'gerste', 'raps'];

const FERT_COST = 110;     // €/ha
const FERT_BONUS = 1.3;
const BALE_VALUE = 160;    // €/ha Stroh
const BALE_SPACING = 70;   // px Fahrstrecke je Ballen
const HEADLAND_MIN = 46;   // Mindestbreite Vorgewende (px) ≈ 9 m

// Maschinen gibt es in Modellen (klein/mittel/groß). Man kann beliebig viele kaufen und wieder verkaufen.
// w = Arbeitsbreite (Welt-px), v = Arbeitstempo (px/s)
const TOOLS = {
  grubber: { name: 'Grubber', job: 'grubbern', levels: [
    { w: 20, v: 48, price: 700 }, { w: 30, v: 52, price: 1700 }, { w: 40, v: 58, price: 3600 }] },
  seeder: { name: 'Sämaschine', job: 'saeen', levels: [
    { w: 20, v: 48, price: 800 }, { w: 30, v: 52, price: 1900 }, { w: 40, v: 58, price: 4000 }] },
  spreader: { name: 'Düngerstreuer', job: 'duengen', levels: [
    { w: 60, v: 44, price: 800 }, { w: 90, v: 48, price: 2000 }, { w: 120, v: 52, price: 4500 }] },
  baler: { name: 'Ballenpresse', job: 'pressen', levels: [
    { v: 36, price: 1000 }, { v: 48, price: 2600 }] },
  trailer: { name: 'Anhänger', job: null, levels: [
    { cap: 6, price: 600 }, { cap: 10, price: 1500 }, { cap: 16, price: 3200 }] },
  combine: { name: 'Mähdrescher', job: 'ernten', levels: [
    { w: 25, v: 32, tank: 1.6, price: 4500 }, { w: 35, v: 36, tank: 2.6, price: 9500 }, { w: 45, v: 40, tank: 4, price: 18000 }] },
};
const IMPLEMENTS = ['grubber', 'seeder', 'spreader', 'baler', 'trailer'];
const SELL_SHARE = 0.6;                     // Wiederverkauf: 60 % des Kaufpreises
const TRACTOR_PRICE = 2500;
// Platz eines abgestellten Geräts in der Reihe (px)
const slotWidth = (kind, m) => (kind === 'grubber' || kind === 'seeder') ? TOOLS[kind].levels[m].w + 10 : 26;
// Modellname für die Anzeige
function modelName(kind, m) {
  const L = TOOLS[kind].levels[m];
  if (kind === 'trailer') return `${L.cap} t`;
  if (kind === 'baler') return m ? 'schnell' : 'klein';
  if (L.w) return `${Math.round(L.w * M_PER_PX)} m`;
  return '';
}
const TOOL_ORDER = ['grubber', 'seeder', 'spreader', 'combine', 'baler', 'trailer'];
const TRAILED = { baler: true, trailer: true };

const JOBS = {
  grubbern: { name: 'Grubbern', verb: 'wird gegrubbert', tool: 'grubber' },
  saeen:    { name: 'Säen',     verb: 'wird gesät',      tool: 'seeder' },
  duengen:  { name: 'Düngen',   verb: 'wird gedüngt',    tool: 'spreader' },
  ernten:   { name: 'Ernten',   verb: 'wird geerntet',   tool: 'combine' },
  pressen:  { name: 'Pressen',  verb: 'wird gepresst',   tool: 'baler' },
};

const ROAD_SPEED = 80;
const COMBINE_ROAD_SPEED = 52;
const REVERSE_SPEED = 22;
const DAY_LEN = 1440;             // Sekunden Echtzeit pro Spieltag (1 Spielstunde = 1 Minute)
const OFFLINE_CAP = 8 * 3600;
const START_MONEY = 500;

const driverPrice = (n) => Math.round(400 * Math.pow(2.2, n - 2));

const WEATHER = {
  sonne:  { name: 'Sonnig',  grow: 1.0, work: 1.0 },
  wolken: { name: 'Bewölkt', grow: 1.15, work: 1.0 },
  regen:  { name: 'Regen',   grow: 1.7, work: 0.6 },
};
