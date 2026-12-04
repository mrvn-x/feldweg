'use strict';
// ---------- Welt & Spieldaten ----------
// Maßstab: 5 Welt-Pixel = 1 Meter.

const APP_VERSION = 'v7';
const M_PER_PX = 0.2;
const WORLD_W = 1500;
const WORLD_H = 2700;
const BORDER = 90;           // Waldgürtel rundherum

const ROAD_X = 750;          // Mitte des Feldwegs (senkrecht, 6 m breit)
const ROAD_HALF = 15;
const LANE_O = 8;            // Rechtsverkehr: Abstand der Fahrspur zur Wegmitte
const VERGE = 50;            // Grünstreifen zwischen Weg und Feldern
const L_EDGE = ROAD_X - ROAD_HALF - VERGE;   // Ostkante der linken Felder
const R_EDGE = ROAD_X + ROAD_HALF + VERGE;   // Westkante der rechten Felder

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
  [784, 958], [830, 988], [950, 1000], [1100, 990], [1250, 1004], [1400, 994], [1540, 1000]];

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
];
for (const f of FIELDS) {
  f.left = f.side === 'L';
  f.x = f.left ? L_EDGE - f.w : R_EDGE;
  f.ex = f.left ? f.x + f.w : f.x;                    // Zufahrt am Feldrand zum Weg
  f.ey = Math.round(f.y + f.h / 2);
  f.dA = f.left ? 1 : -1;                             // Richtung vom Feld zum Weg (x)
  f.xv = f.left ? f.ex + VERGE / 2 : f.ex - VERGE / 2; // Mitte des Grünstreifens
  f.ha = (f.w * f.h * M_PER_PX * M_PER_PX) / 10000;
  f.horiz = f.w > f.h;                                // Bahnen parallel zur langen Kante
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
