'use strict';
// ---------- Welt & Spieldaten ----------
// 1 Welt-Pixel = 3 m.

const WORLD_W = 260;
const WORLD_H = 400;
const M_PER_PX = 3;

const ROAD_X = 122;          // Mitte der Hauptstraße (senkrecht)
const ROAD_HALF = 3;
const YARD_Y = 58;           // Hofweg (waagerecht) vom Hof zur Hauptstraße
const SILO_POS = { x: 98, y: YARD_Y };
const PARK_SPOTS = [
  { x: 22, y: 50 }, { x: 36, y: 50 }, { x: 50, y: 50 }, { x: 64, y: 50 },
  { x: 22, y: 66 }, { x: 36, y: 66 }, { x: 50, y: 66 }, { x: 64, y: 66 },
];

const FIELDS = [
  { id: 0, name: 'Hausacker',    x: 8,   y: 78,  w: 104, h: 64,  price: 0 },
  { id: 1, name: 'Kirchweg',     x: 134, y: 10,  w: 116, h: 70,  price: 0 },
  { id: 2, name: 'Eichenschlag', x: 134, y: 96,  w: 116, h: 84,  price: 25000 },
  { id: 3, name: 'Bachacker',    x: 8,   y: 170, w: 104, h: 70,  price: 40000 },
  { id: 4, name: 'Langer Schlag',x: 134, y: 198, w: 116, h: 110, price: 65000 },
  { id: 5, name: 'Sandgrube',    x: 8,   y: 256, w: 104, h: 84,  price: 90000 },
  { id: 6, name: 'Talgrund',     x: 134, y: 324, w: 116, h: 68,  price: 120000 },
];
for (const f of FIELDS) {
  f.left = f.x + f.w < ROAD_X;                       // liegt links der Straße
  f.ex = f.left ? f.x + f.w : f.x;                   // Zufahrt am Feldrand zur Straße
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

// Werkzeuge mit Ausbaustufen: w = Arbeitsbreite (Welt-px), v = Arbeitstempo (px/s)
const TOOLS = {
  grubber: { name: 'Grubber', job: 'grubbern', levels: [
    { w: 6, v: 11, price: 0 }, { w: 10, v: 12, price: 9000 }, { w: 14, v: 14, price: 24000 }] },
  seeder: { name: 'Sämaschine', job: 'saeen', levels: [
    { w: 6, v: 11, price: 0 }, { w: 10, v: 12, price: 11000 }, { w: 14, v: 14, price: 28000 }] },
  spreader: { name: 'Düngerstreuer', job: 'duengen', levels: [
    { w: 12, v: 14, price: 6000 }, { w: 18, v: 16, price: 16000 }, { w: 24, v: 18, price: 35000 }] },
  baler: { name: 'Ballenpresse', job: 'pressen', levels: [
    { v: 12, price: 8000 }, { v: 17, price: 21000 }] },
  trailer: { name: 'Anhänger', job: null, levels: [
    { cap: 10, price: 0 }, { cap: 18, price: 9000 }, { cap: 28, price: 22000 }] },
  combine: { name: 'Mähdrescher', job: 'ernten', levels: [
    { w: 8, v: 7, tank: 6, price: 0 }, { w: 12, v: 8, tank: 9, price: 45000 }, { w: 16, v: 9, tank: 12, price: 110000 }] },
};
const TOOL_ORDER = ['grubber', 'seeder', 'spreader', 'combine', 'baler', 'trailer'];

const JOBS = {
  grubbern: { name: 'Grubbern', verb: 'wird gegrubbert', tool: 'grubber' },
  saeen:    { name: 'Säen',     verb: 'wird gesät',      tool: 'seeder' },
  duengen:  { name: 'Düngen',   verb: 'wird gedüngt',    tool: 'spreader' },
  ernten:   { name: 'Ernten',   verb: 'wird geerntet',   tool: 'combine' },
  pressen:  { name: 'Pressen',  verb: 'wird gepresst',   tool: 'baler' },
};

const ROAD_SPEED = 26;
const COMBINE_ROAD_SPEED = 18;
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
