'use strict';
// ---------- Welt & Spieldaten ----------
// 1 Welt-Pixel = 1,5 m.

const WORLD_W = 560;
const WORLD_H = 1100;
const BORDER = 34;           // Waldgürtel rundherum
const M_PER_PX = 1.5;

const ROAD_X = 280;          // Mitte des Feldwegs (senkrecht)
const ROAD_HALF = 6;
const YARD_Y = 186;          // Hofzufahrt (waagerecht) vom Hof zum Feldweg
const YARD = { x: 44, y: 44, w: 216, h: 168 };
const SILO_POS = { x: 226, y: YARD_Y };
const PARK_SPOTS = [
  { x: 70, y: 166 }, { x: 104, y: 166 }, { x: 138, y: 166 }, { x: 172, y: 166 },
  { x: 70, y: 204 }, { x: 104, y: 204 }, { x: 138, y: 204 }, { x: 172, y: 204 },
];
const CHAPEL = { x: 424, y: 40, w: 60, h: 56 };
const POND = { x: 96, y: 1040, rx: 38, ry: 20 };

const L_X = 44, R_X = 300, F_W = 216;
const FIELDS = [
  { id: 0, name: 'Hausacker',     x: L_X, y: 236, w: F_W, h: 128, price: 0 },
  { id: 1, name: 'Kirchweg',      x: R_X, y: 112, w: F_W, h: 140, price: 0 },
  { id: 2, name: 'Eichenschlag',  x: R_X, y: 276, w: F_W, h: 164, price: 25000 },
  { id: 3, name: 'Bachacker',     x: L_X, y: 408, w: F_W, h: 140, price: 40000 },
  { id: 4, name: 'Langer Schlag', x: R_X, y: 484, w: F_W, h: 220, price: 65000 },
  { id: 5, name: 'Sandgrube',     x: L_X, y: 572, w: F_W, h: 168, price: 90000 },
  { id: 6, name: 'Talgrund',      x: R_X, y: 728, w: F_W, h: 148, price: 120000 },
  { id: 7, name: 'Heidefeld',     x: L_X, y: 764, w: F_W, h: 228, price: 160000 },
  { id: 8, name: 'Mühlenacker',   x: R_X, y: 900, w: F_W, h: 164, price: 210000 },
];
for (const f of FIELDS) {
  f.left = f.x + f.w < ROAD_X;                       // liegt links des Weges
  f.ex = f.left ? f.x + f.w : f.x;                   // Zufahrt am Feldrand zum Weg
  f.ey = Math.round(f.y + f.h / 2);
  f.ha = (f.w * f.h * M_PER_PX * M_PER_PX) / 10000;
}

const CROPS = {
  weizen: { name: 'Weizen', grow: 360, yield: 8.0, price: 125, seed: 70, unlock: 0,     ripe: 'wheat' },
  gerste: { name: 'Gerste', grow: 280, yield: 7.0, price: 110, seed: 60, unlock: 0,     ripe: 'barley' },
  raps:   { name: 'Raps',   grow: 420, yield: 4.0, price: 300, seed: 50, unlock: 15000, ripe: 'rape' },
};
const CROP_ORDER = ['weizen', 'gerste', 'raps'];

const FERT_COST = 90;      // €/ha
const FERT_BONUS = 1.3;
const BALE_VALUE = 110;    // €/ha Stroh
const BALE_SPACING = 44;   // px Strecke je Ballen

// Werkzeuge mit Ausbaustufen: w = Arbeitsbreite (Welt-px), v = Arbeitstempo (px/s)
const TOOLS = {
  grubber: { name: 'Grubber', job: 'grubbern', levels: [
    { w: 12, v: 22, price: 0 }, { w: 20, v: 24, price: 9000 }, { w: 28, v: 28, price: 24000 }] },
  seeder: { name: 'Sämaschine', job: 'saeen', levels: [
    { w: 12, v: 22, price: 0 }, { w: 20, v: 24, price: 11000 }, { w: 28, v: 28, price: 28000 }] },
  spreader: { name: 'Düngerstreuer', job: 'duengen', levels: [
    { w: 24, v: 28, price: 6000 }, { w: 36, v: 32, price: 16000 }, { w: 48, v: 36, price: 35000 }] },
  baler: { name: 'Ballenpresse', job: 'pressen', levels: [
    { v: 24, price: 8000 }, { v: 34, price: 21000 }] },
  trailer: { name: 'Anhänger', job: null, levels: [
    { cap: 10, price: 0 }, { cap: 18, price: 9000 }, { cap: 28, price: 22000 }] },
  combine: { name: 'Mähdrescher', job: 'ernten', levels: [
    { w: 16, v: 14, tank: 6, price: 0 }, { w: 24, v: 16, tank: 9, price: 45000 }, { w: 32, v: 18, tank: 12, price: 110000 }] },
};
const TOOL_ORDER = ['grubber', 'seeder', 'spreader', 'combine', 'baler', 'trailer'];

const JOBS = {
  grubbern: { name: 'Grubbern', verb: 'wird gegrubbert', tool: 'grubber' },
  saeen:    { name: 'Säen',     verb: 'wird gesät',      tool: 'seeder' },
  duengen:  { name: 'Düngen',   verb: 'wird gedüngt',    tool: 'spreader' },
  ernten:   { name: 'Ernten',   verb: 'wird geerntet',   tool: 'combine' },
  pressen:  { name: 'Pressen',  verb: 'wird gepresst',   tool: 'baler' },
};

const ROAD_SPEED = 56;
const COMBINE_ROAD_SPEED = 38;
const DAY_LEN = 120;              // Sekunden Echtzeit pro Spieltag
const OFFLINE_CAP = 8 * 3600;
const START_MONEY = 4000;

const tractorPrice = (n) => Math.round(15000 * Math.pow(1.8, n - 1));   // n = Anzahl bereits besessen
const driverPrice = (n) => Math.round(3000 * Math.pow(2.2, n - 2));

const WEATHER = {
  sonne:  { name: 'Sonnig',  grow: 1.0, work: 1.0 },
  wolken: { name: 'Bewölkt', grow: 1.15, work: 1.0 },
  regen:  { name: 'Regen',   grow: 1.7, work: 0.6 },
};
