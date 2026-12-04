'use strict';
// ---------- Spielzustand & Simulation ----------

const SAVE_KEY = 'feldweg-save-v3';
let S = null;
const events = [];          // Meldungen für die Oberfläche
let quiet = false;          // während Offline-Aufholen keine Einzelmeldungen

function emit(text, kind = 'info') { if (!quiet) events.push({ text, kind }); }

// Geometrie der Fahrzeuge (px)
const HITCH = 13;                                 // Zugmaul hinter der Traktormitte
const TRAIL_LB = { trailer: 34, baler: 26 };      // Zugmaul → Achse des Anhängers
const PAINT_OFF = { grubbern: -20, saeen: -22, duengen: -16, ernten: 28, pressen: -30 };

function freshField(f) {
  return {
    owned: f.price === 0, s: 'stubble', crop: null, growth: 0, fert: false, swath: 0,
    bales: [], job: null, plan: null, ripeNotified: false,
  };
}
function freshState() {
  const fields = FIELDS.map(freshField);
  fields[0].swath = 25;
  fields[1].s = 'sown'; fields[1].crop = 'weizen'; fields[1].growth = 0.86;
  return {
    v: 4,
    money: START_MONEY,
    earned: 0,
    time: DAY_LEN * (7 / 24),
    weather: 'sonne', wT: 600,
    prices: { weizen: 1, gerste: 1, raps: 1 },
    lastDay: 0,
    drivers: 2,
    crops: { weizen: true, gerste: true, raps: false },
    fields,
    vehicles: [],
    machines: [],
    stats: freshStats(),
    queue: [],
    nextId: 1,
    last: Date.now(),
  };
}

// Startausstattung: ein Traktor, ein kleiner Mähdrescher, Grubber, Sämaschine, Anhänger
function starterFleet() {
  addVehicle('tractor', 0);
  addVehicle('combine', 0);
  for (const k of ['grubber', 'seeder', 'trailer']) addMachine(k, 0);
}

function newVehicle(id, type, sx, m = 0) {
  return { id, type, m, sx, x: sx, y: PARK_Y, h: -Math.PI / 2, ax: sx, ay: PARK_Y + 40, loc: { k: 'spot' },
    tool: null, imp: null, load: 0, cargo: null, busy: false, tasks: [], job: null, odo: 0 };
}

// ---------- Hofplätze ----------
// freien Abschnitt der Breite w zwischen x0 und x1 suchen (belegt: Liste [a, b])
function allocX(used, w, x0, x1) {
  used.sort((p, q) => p[0] - q[0]);
  let x = x0;
  for (const [a, b] of used) {
    if (a - x >= w) break;
    x = Math.max(x, b);
  }
  return x + w <= x1 ? x + w / 2 : null;
}
const stallW = (v) => STALL_W[v.type];
function allocStall(type) {
  return allocX(S.vehicles.map((v) => [v.sx - stallW(v) / 2, v.sx + stallW(v) / 2]), STALL_W[type], STALL_X0, STALL_X1);
}
function allocSlot(kind, m) {
  return allocX(S.machines.map((o) => [o.x - slotWidth(o.kind, o.m) / 2, o.x + slotWidth(o.kind, o.m) / 2]),
    slotWidth(kind, m), SLOT_X0, SLOT_X1);
}
function addVehicle(type, m) {
  const sx = allocStall(type);
  if (sx == null) return null;
  const v = newVehicle(S.nextId++, type, sx, m);
  S.vehicles.push(v);
  return v;
}
function addMachine(kind, m) {
  const x = allocSlot(kind, m);
  if (x == null) return null;
  const o = { id: S.nextId++, kind, m, x };
  S.machines.push(o);
  return o;
}
// Pose des (gedachten) Traktors, der am Gerät hängt: Front nach Süden
const slotPose = (o) => ({ x: o.x, y: SLOT_HITCH_Y + HITCH, h: Math.PI / 2 });

function save() {
  S.last = Date.now();
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* ignorieren */ }
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (d.v !== 3 && d.v !== 4) return false;
    S = d;
    if (d.v === 3) migrate3();
    // neue Felder (größere Karte) ergänzen
    for (let i = S.fields.length; i < FIELDS.length; i++) S.fields.push(freshField(FIELDS[i]));
    S.stats = Object.assign(freshStats(), S.stats || {});
    return true;
  } catch (e) { return false; }
}

// Spielstand v3 (Werkzeuge mit Stufen) → v4 (einzelne Maschinen, neuer Hof)
function migrate3() {
  const t = S.tools || {};
  const old = S.vehicles || [];
  S.vehicles = []; S.machines = []; S.nextId = 1;
  for (const v of old) addVehicle(v.type, v.type === 'combine' ? Math.max(0, (t.combine || 1) - 1) : 0);
  if (!S.vehicles.some((v) => v.type === 'combine')) addVehicle('combine', 0);
  for (const k of IMPLEMENTS) if (t[k]) addMachine(k, t[k] - 1);
  delete S.tools;
  // laufende Arbeiten verfallen (der Hof wurde umgebaut); Feldpläne bleiben
  for (const fs of S.fields) { fs.job = null; fs._dirty = true; }
  S.fields[0].bales = [];
  for (const q of S.queue) q.wait = null;
  S.v = 4;
}

// ---------- Hilfen ----------
const fieldDef = (i) => FIELDS[i];
const growthStage = (g) => g < 0.12 ? 0 : g < 0.4 ? 1 : g < 0.72 ? 2 : g < 1 ? 3 : 4;
const dayOf = (t) => Math.floor(t / DAY_LEN) + 1;
const hourOf = (t) => ((t % DAY_LEN) / DAY_LEN) * 24;
const cropPrice = (c) => CROPS[c].price * S.prices[c];
const freeDrivers = () => S.drivers - S.vehicles.filter((v) => v.busy).length;
const tractorCount = () => S.vehicles.filter((v) => v.type === 'tractor').length;
const vehById = (id) => S.vehicles.find((v) => v.id === id);
const machineById = (id) => S.machines.find((o) => o.id === id);
const machineOf = (v) => (v && v.imp != null ? machineById(v.imp) : null);
const machineBusy = (o) => S.vehicles.some((v) => v.imp === o.id);
const machineHitched = (o) => S.vehicles.some((v) => v.imp === o.id && v.tool);
// besitzt man diese Maschinenart?
const hasKind = (k) => k === 'combine' ? S.vehicles.some((v) => v.type === 'combine') : k === 'tractor' ? tractorCount() > 0
  : S.machines.some((o) => o.kind === k);
const tankCap = (v) => TOOLS.combine.levels[(v && v.m) || 0].tank;
const trailerCap = (v) => { const o = machineOf(v); return o ? TOOLS.trailer.levels[o.m].cap : 0; };
// freie Maschine einer Art (größtes Modell zuerst)
function freeMachine(kind) {
  let best = null;
  for (const o of S.machines) if (o.kind === kind && !machineBusy(o) && (!best || o.m > best.m)) best = o;
  return best;
}
function freeCombine() {
  let best = null;
  for (const v of S.vehicles) if (v.type === 'combine' && !v.busy && (!best || v.m > best.m)) best = v;
  return best;
}

function fieldDesc(fs) {
  if (fs.s === 'sown') return { s: 'sown', crop: fs.crop, stage: growthStage(fs.growth), fert: fs.fert };
  return { s: fs.s, swath: fs.swath };
}

function jobTargetDesc(fs) {
  const j = fs.job;
  switch (j.kind) {
    case 'grubbern': return { s: 'cultivated' };
    case 'saeen': return { s: 'sown', crop: j.crop, stage: 0, fert: false };
    case 'duengen': return { ...fieldDesc(fs), fert: true, fertDots: true };
    case 'ernten': return { s: 'stubble', swath: j.w };
    case 'pressen': return { s: 'stubble', swath: 0 };
  }
}

// Modell (Stufe) der Maschine eines Auftrags: Mähdrescher = Fahrzeug, sonst Gerät
function jobModel(kind, veh, mach) {
  return TOOLS[JOBS[kind].tool].levels[kind === 'ernten' ? veh.m || 0 : mach.m];
}

// bearbeitete Fläche bis Strecke dp (Summe der Bahn-Rechtecke)
function workedArea(g, dp) {
  let a = 0;
  for (const s of g.segs) {
    if (dp <= s.d0) continue;
    const fr = Math.min(1, (dp - s.d0) / (s.d1 - s.d0 || 1));
    a += fr * s.area;
  }
  return a;
}
function segArea(g) {
  if (g.segArea == null) g.segArea = g.segs.reduce((a, s) => a + s.area, 0);
  return g.segArea;
}

// Mögliche Arbeiten für ein Feld
function fieldActions(fi, ignoreQueue) {
  const fs = S.fields[fi];
  if (!fs.owned || fs.job || (!ignoreQueue && S.queue.some((q) => q.f === fi))) return [];
  const a = [];
  if (fs.s === 'stubble') {
    if (fs.swath) a.push('pressen');
    a.push('grubbern');
  } else if (fs.s === 'cultivated') a.push('saeen');
  else if (fs.s === 'sown') {
    if (fs.growth >= 1) a.push('ernten');
    else if (!fs.fert && fs.growth < 0.6) a.push('duengen');
  }
  return a;
}

function jobCost(fi, kind, crop) {
  const ha = fieldDef(fi).ha;
  if (kind === 'saeen') return Math.round(CROPS[crop].seed * ha);
  if (kind === 'duengen') return Math.round(FERT_COST * ha);
  return 0;
}

function enqueue(fi, kind, crop) {
  if (S.queue.some((q) => q.f === fi) || S.fields[fi].job) return;
  S.queue.push({ f: fi, kind, crop: crop || null });
}

function cancelQueued(fi) {
  S.queue = S.queue.filter((q) => q.f !== fi);
}

// ---------- Verteilung der Aufträge ----------
function dispatch() {
  // Feldpläne erzeugen Aufträge
  S.fields.forEach((fs, fi) => {
    if (!fs.plan || !fs.owned || fs.job || S.queue.some((q) => q.f === fi)) return;
    const p = fs.plan;
    if (fs.s === 'stubble') {
      if (fs.swath && p.press && hasKind('baler')) enqueue(fi, 'pressen');
      else enqueue(fi, 'grubbern');
    } else if (fs.s === 'cultivated') {
      if (S.crops[p.crop]) enqueue(fi, 'saeen', p.crop);
    } else if (fs.s === 'sown') {
      if (fs.growth >= 1) enqueue(fi, 'ernten');
      else if (p.fert && !fs.fert && fs.growth < 0.6 && hasKind('spreader')) enqueue(fi, 'duengen');
    }
  });

  for (const q of [...S.queue]) {
    if (freeDrivers() <= 0 || S.time - departT < DEPART_GAP) break;
    const fs = S.fields[q.f];
    const valid = fieldActions(q.f, true).includes(q.kind) && (q.kind !== 'saeen' || S.crops[q.crop]);
    if (!valid) { if (!fs.job) cancelQueued(q.f); continue; }
    const tool = JOBS[q.kind].tool;
    let veh, mach = null;
    if (q.kind === 'ernten') {
      veh = freeCombine();
      if (!veh) { q.wait = hasKind('combine') ? 'Mähdrescher ist unterwegs' : 'Kein Mähdrescher'; continue; }
    } else {
      mach = freeMachine(tool);
      if (!mach) { q.wait = hasKind(tool) ? `${TOOLS[tool].name} ist unterwegs` : `Kein ${TOOLS[tool].name}`; continue; }
      veh = S.vehicles.find((v) => !v.busy && v.type === 'tractor');
      if (!veh) { q.wait = 'Kein Traktor frei'; continue; }
    }
    const cost = jobCost(q.f, q.kind, q.crop);
    if (S.money < cost) { q.wait = 'Nicht genug Geld'; continue; }
    spend(cost, 'jobs');
    S.queue.splice(S.queue.indexOf(q), 1);
    startJob(veh, q.f, q.kind, q.crop, mach);
  }

  // Abfahrer für laufende Ernten
  S.fields.forEach((fs, fi) => {
    const j = fs.job;
    if (!j || j.kind !== 'ernten' || j.hauler != null || j.workDone) return;
    if (freeDrivers() <= 0 || S.time - departT < DEPART_GAP) return;
    const tr = freeMachine('trailer');
    const veh = tr && S.vehicles.find((v) => !v.busy && v.type === 'tractor');
    if (!veh) return;
    veh.busy = true; veh.imp = tr.id; veh.load = 0; veh.cargo = fs.crop; veh.job = fi;
    departT = S.time;
    j.hauler = veh.id;
    veh.tasks = [...hitchTasks(veh), { t: 'goto', dest: { k: 'haul', f: fi } }, { t: 'haul', f: fi }];
  });
}

// Gerät holen und ankuppeln
function hitchTasks(v) {
  return [{ t: 'goto', dest: { k: 'slot', m: v.imp } }, { t: 'hitch', m: v.imp }];
}
// zurück zum Hof: Gerät abstellen, dann zum eigenen Stellplatz
function homeTasks(v) {
  const list = [];
  if (v.imp != null) list.push({ t: 'goto', dest: { k: 'slot', m: v.imp } }, { t: 'unhitch', m: v.imp });
  list.push({ t: 'goto', dest: { k: 'spot' } }, { t: 'finish' });
  return list;
}

function setTool(v, tool) {
  v.tool = tool;
  if (tool && TRAILED[tool]) {
    v.ax = v.x - Math.cos(v.h) * (HITCH + TRAIL_LB[tool]);
    v.ay = v.y - Math.sin(v.h) * (HITCH + TRAIL_LB[tool]);
  }
}

// Fahrzeuge verlassen den Hof nacheinander, damit sie sich beim Ausparken nicht in die Quere kommen
const DEPART_GAP = 4;
let departT = -1e9;
function startJob(veh, fi, kind, crop, mach) {
  departT = S.time;
  const fs = S.fields[fi];
  const f = fieldDef(fi);
  const md = jobModel(kind, veh, mach);
  const w = kind === 'pressen' ? fs.swath || 25 : md.w;
  const tr = kind === 'pressen';
  const g = jobGeom(fi, w, tr);
  fs.job = { kind, tr, crop: crop || fs.crop, w, sp: md.v, total: g.total, done: 0, resume: null, veh: veh.id, hauler: null, baleAcc: 0 };
  veh.busy = true;
  veh.job = fi;
  veh.imp = mach ? mach.id : null;
  if (kind === 'grubbern') fs.bales = [];
  if (kind === 'ernten') {
    const c = CROPS[fs.crop];
    fs.harvest = { total: f.ha * c.yield * (fs.fert ? FERT_BONUS : 1) * (0.92 + Math.random() * 0.16) };
    veh.load = 0; veh.cargo = fs.crop;
  }
  veh.tasks = [...(mach ? hitchTasks(veh) : []), { t: 'goto', dest: { k: 'field', f: fi, to: g.cp[0] } }, { t: 'work', f: fi }];
  emit(`${f.name}: ${JOBS[kind].name} beginnt`);
}

function finishWork(veh, fi) {
  const fs = S.fields[fi];
  const f = fieldDef(fi);
  const j = fs.job;
  switch (j.kind) {
    case 'grubbern': fs.s = 'cultivated'; fs.swath = 0; fs.bales = []; break;
    case 'saeen': fs.s = 'sown'; fs.crop = j.crop; fs.growth = 0; fs.fert = false; fs.ripeNotified = false; break;
    case 'duengen': fs.fert = true; break;
    case 'pressen': {
      fs.swath = 0;
      const v = Math.round(f.ha * BALE_VALUE);
      earn(v);
      S.stats.bales += fs.bales.length; S.stats.balesEur += v;
      emit(`${f.name}: ${fs.bales.length} Strohballen verkauft (+${fmtMoney(v)})`, 'money');
      break;
    }
    case 'ernten': fs.s = 'stubble'; fs.swath = j.w; fs.fert = false; fs.growth = 0; break;
  }
  fs._dirty = true;
  S.stats.ha[j.kind] = (S.stats.ha[j.kind] || 0) + f.ha;
  S.stats.jobs++;
  if (j.kind === 'ernten') {
    j.workDone = true;
    const h = j.hauler != null ? vehById(j.hauler) : null;
    if (h && veh.load > 0 && veh.load < 0.3 && h.load + veh.load <= trailerCap(h)) { h.load += veh.load; veh.load = 0; }
    if (veh.load > 0.01) {
      if (h) veh.tasks.push({ t: 'waitEscort', f: fi });
      else pushUnload(veh, fi, null);
    }
    veh.tasks.push({ t: 'endJob', f: fi });
  } else {
    fs.job = null;
    emit(`${f.name}: ${JOBS[j.kind].name} fertig`);
  }
  veh.tasks.push(...homeTasks(veh));
}

// Mähdrescher entleeren: zum Abfahrer an der Feldzufahrt oder selbst zum Silo.
// resumeCp = Feldpunkt, an dem danach weitergearbeitet wird (null = Ende)
function pushUnload(veh, fi, resumeCp, lead) {
  const j = S.fields[fi].job;
  const hauler = j && j.hauler != null ? vehById(j.hauler) : null;
  const list = hauler
    ? [{ t: 'waitHauler', f: fi }, { t: 'goto', dest: { k: 'ovl', f: fi } }, { t: 'overload', f: fi }]
    : [{ t: 'goto', dest: { k: 'silo' } }, { t: 'sell' }];
  if (resumeCp) list.push({ t: 'goto', dest: { k: 'field', f: fi, to: resumeCp, lead } });
  veh.tasks.splice(resumeCp ? 0 : veh.tasks.length, 0, ...list);
}

// Bahn, in der der Drescher gerade erntet (oder als nächstes, wenn er wendet); null = noch im Vorgewende
function combineLane(g, d) {
  if (d < g.lanes[0].d0 - 0.5) return null;
  for (let i = 0; i < g.lanes.length; i++) {
    const L = g.lanes[i];
    if (d <= L.d1 + 0.01) return { i, L, rem: L.d1 - Math.max(d, L.d0), into: d - L.d0 };
  }
  const i = g.lanes.length - 1;
  return { i, L: g.lanes[i], rem: 0, into: d - g.lanes[i].d0 };
}

// Abfahrer fährt aufs Feld: hinter dem Drescher in den schon geernteten Nachbarstreifen
const ESCORT_GAP = 18;     // Abstand Fahrspur des Abfahrers zur Bahnkante
const ESCORT_LEAD = 42;    // Traktor fährt so weit vor der Drescher-Mitte (Anhängerachse neben dem Tank)
function startEscort(h, fi, g, cl) {
  const j = S.fields[fi].job;
  const sgn = cl.L.down ? 1 : -1;
  const a = cl.L.ua - ESCORT_GAP;
  const bEdge = cl.L.bs;
  let lo = 12, hi = g.B - 12;
  if (g.poly) {
    // Fahrspur des Abfahrers bleibt im Feld (Abschnitt neben der Bahn)
    const vs = polyCutV(polyOff(fi, 10), a), mid = (cl.L.b0 + cl.L.b1) / 2;
    lo = cl.L.b0; hi = cl.L.b1;
    for (let i = 0; i + 1 < vs.length; i += 2) if (vs[i] <= mid && vs[i + 1] >= mid) { lo = vs[i]; hi = vs[i + 1]; }
  }
  j.escort = { h: h.id, i: cl.i, a, sgn, on: false, lo, hi };
  // etwas in den geernteten Streifen hinein, damit der Abfahrer gerade auf der Spur ankommt
  h.tasks.unshift({ t: 'goto', dest: { k: 'field', f: fi, to: g.L2c(a, bEdge + sgn * 24) } }, { t: 'escort', f: fi });
}

function earn(v) { S.money += v; S.earned += v; }
function spend(v, cat) { S.money -= v; S.stats.spent[cat] = (S.stats.spent[cat] || 0) + v; }

// ---------- Statistik ----------
function freshStats() {
  return { playSec: 0, sold: {}, soldEur: {}, bales: 0, balesEur: 0, ha: {}, jobs: 0, spent: {}, started: Date.now() };
}

function sellLoad(veh) {
  if (veh.load <= 0) return;
  const c = veh.cargo;
  const v = Math.round(veh.load * cropPrice(c));
  earn(v);
  S.stats.sold[c] = (S.stats.sold[c] || 0) + veh.load;
  S.stats.soldEur[c] = (S.stats.soldEur[c] || 0) + v;
  emit(`${fmtT(veh.load)} ${CROPS[c].name} verkauft: +${fmtMoney(v)}`, 'money');
  veh.load = 0;
}

// ---------- Wegeplanung ----------
// Vorgewende-Parameter für Fahrten im Feld (nur über schon bearbeitete Streifen)
function fieldRouteParams(fi) {
  const j = S.fields[fi].job;
  if (!j) return { hw: HEADLAND_MIN, q: HEADLAND_MIN / 2 };
  const g = jobGeom(fi, j.w, j.tr);
  const ringsDone = g.rings.filter((r) => r.d1 <= j.done + 0.5).length;
  const q = ringsDone >= g.n ? g.hw / 2 : g.rings[Math.max(0, ringsDone - 1)].c;
  return { hw: g.hw, q };
}

const roadEdge = (side) => ROAD_X + side * ROAD_HALF;   // side: -1 = westlich, +1 = östlich
const fRoadEdge = (f) => f.rx - f.dA * ROAD_HALF;         // Wegkante an der Feldseite
// Felder an der Waldstraße: vom Hauptweg über den Waldweg (Rechtsverkehr)
const eastLaneX = (f) => EAST_X + (f.ey > FOREST_Y ? -LANE_O : LANE_O);
function eastOut(f) {   // Punkte von der Waldstraße zurück zur Ostkante des Hauptwegs
  const lx = EAST_X + (f.ey > FOREST_Y ? LANE_O : -LANE_O), y = FOREST_Y - LANE_O;
  return [[lx, f.ey + LANE_O * f.dA], [lx, y], [ROAD_X + ROAD_HALF, y]];
}
function eastIn(f) {    // von der Ostkante des Hauptwegs bis vor die Zufahrt
  const lx = eastLaneX(f), y = FOREST_Y + LANE_O;
  return [[ROAD_X + ROAD_HALF, y], [lx, y], [lx, f.ey - LANE_O * f.dA]];
}
// Fahrspuren auf dem Hof (Rechtsverkehr)
const HOF_W = YARD_Y - LANE_O, HOF_E = YARD_Y + LANE_O;      // Hofgasse nach Westen / Osten
const BACK_W = BACK_Y - LANE_O, BACK_E = BACK_Y + LANE_O;    // Hinterweg nach Westen / Osten
const AISLE_S = AISLE_X - LANE_O, AISLE_N = AISLE_X + LANE_O; // Gasse nach Süden / Norden
const HITCH_GAP = 4;                                          // rückwärts bis kurz vors Gerät, Rest beim Ankuppeln

// Wege innerhalb des Hofs; null = über den Feldweg
function yardRoute(v, loc, dest) {
  const yk = (k) => k === 'spot' || k === 'silo' || k === 'slot';
  if (!yk(loc.k) || !yk(dest.k)) return null;
  if (loc.k === dest.k && (loc.k !== 'slot' || loc.m === dest.m)) return [];
  const fw = (pts, r = 22) => ({ pts: smooth([[v.x, v.y], ...pts], r), rev: false });
  if (loc.k === 'spot' && dest.k === 'slot') {
    // rückwärts raus (Front nach Westen), Runde über Gasse und Hinterweg, rückwärts ans Gerät
    const o = machineById(dest.m), sx = v.sx, py = SLOT_HITCH_Y + HITCH + HITCH_GAP;
    const a = { pts: smooth([[v.x, v.y], [sx, HOF_W], [sx + 34, HOF_W]], 22), rev: true };
    const b = { pts: smooth([[sx + 34, HOF_W], [AISLE_S, HOF_W], [AISLE_S, BACK_E], [o.x + 50, BACK_E]], 22), rev: false };
    const c = { pts: smooth([[o.x + 50, BACK_E], [o.x, BACK_E], [o.x, py]], 24), rev: true };
    return [a, b, c];
  }
  if (loc.k === 'slot' && dest.k === 'spot' && !v.tool) {
    // nach dem Abkuppeln: nach Süden, Hinterweg nach Westen, Gasse nach Norden, Hofgasse nach Osten, in den Stellplatz
    return [fw([[v.x, BACK_W], [AISLE_N, BACK_W], [AISLE_N, HOF_E], [v.sx, HOF_E], [v.sx, PARK_Y]], 20)];
  }
  if (loc.k === 'silo' && dest.k === 'spot') return [fw([[v.sx, HOF_W], [v.sx, PARK_Y]])];
  if (loc.k === 'silo' && dest.k === 'slot') {
    const o = machineById(dest.m);
    if (o.x <= SILO_POS.x - 34) return [fw([[o.x, HOF_W], [o.x, SLOT_HITCH_Y + HITCH]], 30)];
  }
  return null;
}

// Weg im Feld zum Ziel; mit dest.lead kommt das Fahrzeug in Arbeitsrichtung am Ziel an
function toField(fi, hw, q, from, dest) {
  const r = fieldRoute(fi, hw, q, from, dest.lead || dest.to);
  if (dest.lead) r.push(dest.to);
  return r;
}

function planRoute(v, dest) {
  const loc = v.loc || { k: 'spot' };
  const legs = [];
  const fwd = [[v.x, v.y]];
  const add = (pts) => { for (const p of pts) fwd.push(p); };

  // --- gleicher Ort ---
  if (loc.k === 'field' && dest.k === 'field' && loc.f === dest.f) {
    const f = FIELDS[loc.f], { hw, q } = fieldRouteParams(loc.f);
    add(toField(loc.f, hw, q, w2c(f, v.x, v.y), dest).map(([u, vv]) => c2w(f, u, vv)));
    return [{ pts: smooth(fwd, 14), rev: false }];
  }
  if (loc.k === 'field' && dest.k === 'ovl' && loc.f === dest.f) {
    const f = FIELDS[loc.f], { hw, q } = fieldRouteParams(loc.f);
    add(fieldRoute(loc.f, hw, q, w2c(f, v.x, v.y), gateC(f, Math.min(34, q))).map(([u, vv]) => c2w(f, u, vv)));
    add([[f.ex, f.ey], [f.xv, f.ey]]);
    return [{ pts: smooth(fwd, 14), rev: false }];
  }
  if (loc.k === 'ovl' && dest.k === 'field' && loc.f === dest.f) {
    const f = FIELDS[loc.f], { hw, q } = fieldRouteParams(loc.f);
    const tw = c2w(f, dest.to[0], dest.to[1]);
    const s = tw[1] < f.ey ? 1 : -1;
    const back = gateC(f, q, 34 * s);
    legs.push({ pts: smooth([[v.x, v.y], [f.ex - f.dA * q, f.ey], c2w(f, back[0], back[1])], 22), rev: true });
    const p = c2w(f, back[0], back[1]);
    const pts = [p, ...toField(loc.f, hw, q, back, dest).map(([u, vv]) => c2w(f, u, vv))];
    legs.push({ pts: smooth(pts, 14), rev: false });
    return legs;
  }
  const yard = yardRoute(v, loc, dest);
  if (yard) return yard;

  // --- Ausfahrt ---
  if (loc.k === 'spot') {
    // rückwärts aus dem Stellplatz, Front nach Osten, dann auf der Hofgasse zum Weg
    const sx = v.sx;
    legs.push({ pts: smooth([[v.x, v.y], [sx, HOF_E], [sx - 34, HOF_E]], 22), rev: true });
    fwd.length = 0;
    add([[sx - 34, HOF_E], [roadEdge(-1), HOF_E]]);
  } else if (loc.k === 'slot') {
    // mit Gerät nach Süden aus der Reihe, links auf den Hinterweg
    add(smooth([[v.x, v.y], [v.x, BACK_E], [roadEdge(-1), BACK_E]], 22).slice(1));
  } else if (loc.k === 'silo') {
    // Runde über die Gasse und den Hinterweg
    add(smooth([[v.x, v.y], [AISLE_S, HOF_W], [AISLE_S, BACK_E], [roadEdge(-1), BACK_E]], 22).slice(1));
  } else if (loc.k === 'field') {
    const f = FIELDS[loc.f], { hw, q } = fieldRouteParams(loc.f);
    add(fieldRoute(loc.f, hw, q, w2c(f, v.x, v.y), gateC(f, 0, LANE_O * f.dA)).map(([u, vv]) => c2w(f, u, vv)));
    add([[fRoadEdge(f), f.ey + LANE_O * f.dA]]);
  } else if (loc.k === 'ovl') {
    const f = FIELDS[loc.f];
    add([[f.xv + f.dA * 12, f.ey + LANE_O * f.dA], [fRoadEdge(f), f.ey + LANE_O * f.dA]]);
  } else if (loc.k === 'haul') {
    const f = FIELDS[loc.f];
    const y = f.ey + 116;
    const lx = f.east ? EAST_X + (f.ey > FOREST_Y ? LANE_O : -LANE_O) : ROAD_X + LANE_O;
    add(smooth([[v.x, v.y], [f.xv, y], [lx, y], [lx, y - 30]], 24).slice(1));
  }

  // --- Einfahrt (Punkte ab der Wegkante) ---
  let ent;
  if (dest.k === 'spot') {
    ent = smooth([[roadEdge(-1), HOF_W], [v.sx, HOF_W], [v.sx, PARK_Y]], 22);
  } else if (dest.k === 'silo') {
    ent = [[roadEdge(-1), HOF_W], [SILO_POS.x, HOF_W]];
  } else if (dest.k === 'slot') {
    const o = machineById(dest.m);
    ent = smooth([[roadEdge(-1), HOF_W], [o.x, HOF_W], [o.x, SLOT_HITCH_Y + HITCH]], 30);
  } else if (dest.k === 'field') {
    const f = FIELDS[dest.f], { hw, q } = fieldRouteParams(dest.f);
    ent = [[fRoadEdge(f), f.ey - LANE_O * f.dA],
      ...toField(dest.f, hw, q, gateC(f, 0, -LANE_O * f.dA), dest).map(([u, vv]) => c2w(f, u, vv))];
  } else if (dest.k === 'haul') {
    const f = FIELDS[dest.f];
    ent = smooth([[fRoadEdge(f), f.ey - LANE_O * f.dA], [f.xv, f.ey - LANE_O * f.dA], [f.xv, f.ey + 84]], 16);
  } else if (dest.k === 'ovl') {
    const f = FIELDS[dest.f];
    ent = [[fRoadEdge(f), f.ey - LANE_O * f.dA], [f.xv, f.ey - LANE_O * f.dA], [f.xv, f.ey]];
  }
  const fk = (o) => o.k === 'field' || o.k === 'haul' || o.k === 'ovl';
  const srcE = fk(loc) && FIELDS[loc.f].east, dstE = fk(dest) && FIELDS[dest.f].east;
  let rx = ROAD_X;
  if (srcE && dstE) rx = EAST_X;   // beide an der Waldstraße: direkt dort entlang
  else {
    if (srcE) { const o = eastOut(FIELDS[loc.f]); add(loc.k === 'haul' ? o.slice(1) : o); }
    if (dstE) ent = [...eastIn(FIELDS[dest.f]), ...ent];
  }

  // --- Feldweg ---
  const E = fwd[fwd.length - 1], I = ent[0];
  const dy = I[1] - E[1];
  if (Math.abs(dy) < 26) {
    const s = E[0] < rx ? 1 : -1;
    add([[rx + s * 10, E[1]], [rx + s * 10, I[1]]]);
  } else {
    const lx = rx - LANE_O * Math.sign(dy);
    add([[lx, E[1]], [lx, I[1]]]);
  }
  add(ent);
  legs.push({ pts: smooth(fwd, 14), rev: false });
  return legs;
}

// ---------- Fahrzeuge ----------
const pathCache = new WeakMap();
function legPath(leg) {
  let P = pathCache.get(leg);
  if (!P) { P = makePath(leg.pts); pathCache.set(leg, P); }
  return P;
}

function updateTrailer(v) {
  if (!v.tool || !TRAILED[v.tool]) return;
  const hx = v.x - Math.cos(v.h) * HITCH, hy = v.y - Math.sin(v.h) * HITCH;
  let dx = hx - v.ax, dy = hy - v.ay;
  const L = Math.hypot(dx, dy) || 1;
  const lb = TRAIL_LB[v.tool];
  v.ax = hx - (dx / L) * lb; v.ay = hy - (dy / L) * lb;
}
const trailerHeading = (v) => Math.atan2(v.y - Math.sin(v.h) * HITCH - v.ay, v.x - Math.cos(v.h) * HITCH - v.ax);

function setPose(v, x, y, h) {
  v.odo = (v.odo || 0) + Math.hypot(x - v.x, y - v.y);
  v.x = x; v.y = y; v.h = h;
  updateTrailer(v);
}

// Hindernispunkte eines Fahrzeugs
function bodyPts(o) {
  const pts = [[o.x, o.y, o.type === 'combine' ? 11 : 7]];
  if (o.type === 'combine') pts.push([o.x + Math.cos(o.h) * 20, o.y + Math.sin(o.h) * 20, 10]);
  if (o.tool && TRAILED[o.tool]) {
    pts.push([o.ax, o.ay, 7]);
    const th = trailerHeading(o);
    pts.push([o.ax + Math.cos(th) * 12, o.ay + Math.sin(th) * 12, 7]);
  }
  return pts;
}

function blockedBy(v, rev) {
  const a = rev ? v.h + Math.PI : v.h;
  const fx = Math.cos(a), fy = Math.sin(a);
  const reach = v.type === 'combine' ? (rev ? 26 : 34) : (rev ? 16 : 15);
  const half = v.type === 'combine' ? 9 : 7;
  for (const o of S.vehicles) {
    if (o === v) continue;
    for (const [px, py, r] of bodyPts(o)) {
      const dx = px - v.x, dy = py - v.y;
      const along = dx * fx + dy * fy;
      if (along <= 0 || along > reach + r + 8) continue;
      if (Math.abs(dx * fy - dy * fx) < half + r - 2) return o;
    }
  }
  return null;
}

// Abstand halten: true = dieses Fahrzeug wartet
function mustYield(v, rev, dt) {
  const o = v.ghost > 0 ? null : blockedBy(v, rev);
  if (v.ghost > 0) v.ghost -= dt;
  if (o && !(o.blocked === v.id && v.id < o.id)) {
    v.blocked = o.id;
    v.wait = (v.wait || 0) + dt;
    if (v.wait > 4) { v.ghost = 2; v.wait = 0; }
    return true;
  }
  v.blocked = null; v.wait = 0;
  return false;
}

// Lenkung wie ein echtes Fahrzeug: der Drehpunkt (Hinterachse beim Traktor, Vorderachse beim
// hinterradgelenkten Mähdrescher) folgt einem Zielpunkt auf dem Weg, mit begrenztem Wendekreis.
const DBG = { snaps: 0, last: null };
const TURN_R = { tractor: 19, combine: 21 };
const PIVOT = { tractor: -5, combine: 9 };
function angDiff(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }

function steerStep(v, P, task, rev, ds) {
  const po = PIVOT[v.type] || 0, R = (TURN_R[v.type] || 19) + (v.tool && TRAILED[v.tool] ? 4 : 0);
  // Fortschritt: nächster Wegpunkt zur Fahrzeugmitte (lokal gesucht)
  let best = task.d, bd = 1e9;
  const s0 = Math.max(0, task.d - 3), s1 = Math.min(P.len, task.d + ds + 12);
  for (let s = s0; s <= s1 + 1; s += 1) {
    const p = pathPoint(P, Math.min(s, s1));
    const dd = (p[0] - v.x) ** 2 + (p[1] - v.y) ** 2;
    if (dd < bd) { bd = dd; best = Math.min(s, s1); }
  }
  task.d = Math.max(task.d, best);
  const he = rev ? v.h + Math.PI : v.h;
  let px = v.x + Math.cos(v.h) * po, py = v.y + Math.sin(v.h) * po;
  const Ld = clamp(10 + Math.abs(ds) * 4, 12, 22);
  let st = task.d + Ld, tx, ty;
  if (st <= P.len) [tx, ty] = pathPoint(P, st);
  else {
    const e = pathPoint(P, P.len), q = pathPoint(P, Math.max(0, P.len - 2));
    const L = Math.hypot(e[0] - q[0], e[1] - q[1]) || 1;
    tx = e[0] + (e[0] - q[0]) / L * (st - P.len); ty = e[1] + (e[1] - q[1]) / L * (st - P.len);
  }
  const alpha = angDiff(Math.atan2(ty - py, tx - px) - he);
  const dist = Math.max(4, Math.hypot(tx - px, ty - py));
  let k;
  // Ziel liegt hinten: voll einschlagen und wenden (Richtung merken, damit es nicht hin- und herpendelt)
  if (Math.abs(alpha) > Math.PI / 2) {
    if (!task.us) task.us = Math.sign(alpha) || 1;
    k = task.us / R;
  } else { task.us = 0; k = clamp((2 * Math.sin(alpha)) / dist, -1 / R, 1 / R); }
  const dth = k * ds;
  px += Math.cos(he + dth / 2) * ds; py += Math.sin(he + dth / 2) * ds;
  const h = (rev ? he + dth - Math.PI : he + dth);
  setPose(v, px - Math.cos(h) * po, py - Math.sin(h) * po, angDiff(h));
  return Math.abs(k) * R;   // 0..1: wie stark eingeschlagen
}

// Liegt der Weg hinter dem Fahrzeug, setzt es erst im Bogen zurück (ohne Anhänger), statt eine weite Schleife zu fahren
function addReverseStart(v, legs, dest) {
  const L0 = legs[0];
  if (!L0 || L0.rev || (v.tool && TRAILED[v.tool])) return legs;
  const P = makePath(L0.pts);
  if (P.len < 8) return legs;
  const t = pathPoint(P, Math.min(P.len, 28));
  const th = angDiff(Math.atan2(t[1] - v.y, t[0] - v.x) - v.h);
  const R = (TURN_R[v.type] || 19) + 2, sg = Math.sign(th) || 1;
  // vorwärts erreichbar, wenn der Punkt außerhalb des Wendekreises auf seiner Seite liegt
  const cx = v.x - Math.sin(v.h) * R * sg, cy = v.y + Math.cos(v.h) * R * sg;
  if (Math.abs(th) < 1.9 && Math.hypot(t[0] - cx, t[1] - cy) > R * 1.1) return legs;
  let x = v.x, y = v.y, m = v.h + Math.PI;
  const pts = [[x, y]];
  // zurücksetzen, bis der Punkt vorwärts gut erreichbar ist (höchstens ~150°)
  for (let a = 0; a < 2.6; a += 0.1) {
    x += Math.cos(m) * R * 0.1; y += Math.sin(m) * R * 0.1; m += sg * 0.1;
    pts.push([x, y]);
    const h = m - Math.PI, rel = angDiff(Math.atan2(t[1] - y, t[0] - x) - h);
    const ccx = x - Math.sin(h) * R * Math.sign(rel || 1), ccy = y + Math.cos(h) * R * Math.sign(rel || 1);
    if (a > 0.5 && Math.abs(rel) < 1.2 && Math.hypot(t[0] - ccx, t[1] - ccy) > R * 1.15) break;
  }
  // vom Ende des Rückwärtsbogens neu planen
  const keep = { x: v.x, y: v.y, h: v.h };
  v.x = x; v.y = y; v.h = m - Math.PI;
  const rest = planRoute(v, dest);
  Object.assign(v, keep);
  return [{ pts, rev: true }, ...rest];
}

function driveStep(v, task, dt) {
  if (!task.legs) { task.legs = addReverseStart(v, planRoute(v, task.dest), task.dest); task.li = 0; task.d = 0; task.lag = 0; }
  if (task.li >= task.legs.length) return true;
  const leg = task.legs[task.li];
  const P = legPath(leg);
  let sp = leg.rev ? REVERSE_SPEED : v.type === 'combine' ? COMBINE_ROAD_SPEED : ROAD_SPEED;
  if (!leg.rev && inField(v.x, v.y, 2)) sp *= 0.55;
  if (v.tool && TRAILED[v.tool] && !leg.rev) sp *= 0.85;
  // in Kurven langsamer
  if (task.steer) sp *= 1 - 0.4 * task.steer;
  if (mustYield(v, leg.rev, dt)) return false;
  const prevD = task.d;
  task.steer = steerStep(v, P, task, leg.rev, sp * dt);
  // Ende des Abschnitts erreicht?
  const end = pathPoint(P, P.len);
  const toEnd = Math.hypot(end[0] - v.x, end[1] - v.y);
  const q = pathPoint(P, Math.max(0, P.len - 3));
  const qd = Math.hypot(end[0] - q[0], end[1] - q[1]) || 1;
  const past = ((v.x - end[0]) * (end[0] - q[0]) + (v.y - end[1]) * (end[1] - q[1])) / qd;   // > 0: über das Ende hinaus
  if (toEnd < 2.5 || (task.d >= P.len - 0.5 && toEnd < 6) || (task.d > P.len - 12 && past > -0.5 && toEnd < 12)) {
    let eh = Math.atan2(end[1] - q[1], end[0] - q[0]) + (leg.rev ? Math.PI : 0);
    const dh = angDiff(eh - v.h);
    setPose(v, end[0], end[1], Math.abs(dh) < 0.35 ? eh : v.h);
    task.li++; task.d = 0; task.lag = 0; task.steer = 0;
    return task.li >= task.legs.length;
  }
  // Sicherheitsnetz: kommt das Fahrzeug nicht voran (z. B. Ziel unerreichbar eng), wird es nachgeführt
  task.lag = task.d - prevD < sp * dt * 0.2 ? (task.lag || 0) + dt : 0;
  const onPath = pathPoint(P, task.d);
  if (task.lag > (task.us ? 8 : 3) || Math.hypot(onPath[0] - v.x, onPath[1] - v.y) > (task.us ? 75 : 48)) {
    task.lag = 0;
    DBG.snaps++; DBG.last = [v.type, task.dest.k, Math.round(v.x), Math.round(v.y), task.li, leg.rev, Math.round(task.d), Math.round(P.len), task.lag > 3 ? 'lag' : 'off'];
    if (DBG.log) DBG.log.push(DBG.last);
    task.d = Math.min(P.len, task.d + sp * dt);
    const p = pathPose(P, task.d);
    setPose(v, p.x, p.y, leg.rev ? p.h + Math.PI : p.h);
  }
  return false;
}

function updateVehicle(v, dt) {
  const task = v.tasks[0];
  if (!task) return;
  const wx = WEATHER[S.weather];
  switch (task.t) {
    case 'goto': {
      if (driveStep(v, task, dt)) {
        v.loc = { k: task.dest.k, f: task.dest.f, m: task.dest.m };
        v.tasks.shift();
      }
      break;
    }
    case 'work': {
      const fs = S.fields[task.f];
      const j = fs.job;
      const g = jobGeom(task.f, j.w, j.tr);
      if (j.resume != null) { j.done = j.resume; j.resume = null; }
      let speed = j.sp * (j.kind === 'ernten' ? wx.work : 1);
      if (inRev(g, j.done + 0.5)) speed = Math.min(speed, REVERSE_SPEED);
      else if (inTurn(g, j.done)) {
        speed *= 0.6;
        if (mustYield(v, false, dt)) break;
      }
      const prev = j.done;
      if (DBG.log) { const p0 = workPose(g, prev); const jd = Math.hypot(p0.x - v.x, p0.y - v.y); if (jd > (DBG.wj || 0)) DBG.wj = jd; }
      let nd = Math.min(g.total, prev + speed * dt);
      let unloadAt = null;
      v.waitTank = false;
      if (j.kind === 'ernten' && j.hauler != null && combineLane(g, prev)) {
        // Abfahrer kommt aufs Feld: bei vollem Tank warten, mit Abfahrer daneben nicht in die Wende
        const cl = combineLane(g, prev);
        if (v.load >= tankCap(v) - 0.005 && cl.into > 60) { nd = prev; v.waitTank = true; }
        const e = j.escort, last = g.lanes.length - 1;
        // mit Abfahrer daneben nicht in die Wende; in der letzten Bahn erst leer überladen.
        // Gewartet wird vor dem Vorgewende, damit der Abfahrer dort vorbeikommt.
        const li = e ? e.i : cl.i === last && v.load > 0.3 && cl.L.d1 - cl.L.d0 > 160 ? last : -1;
        if (li >= 0) {
          const lim = g.lanes[li].d1 - 30;
          if (nd > lim && prev < g.lanes[li].d1) { nd = Math.max(prev, lim); v.waitTank = true; }
        }
      }
      if (j.kind === 'ernten') {
        const m = g.marks.find((mk) => mk.d > prev && mk.d <= nd && !(mk.kind === 'lane' && j.hauler != null));
        if (m) {
          const next = fs.harvest.total * (m.area / segArea(g));
          const cap = tankCap(v);
          const projected = v.load + (fs.harvest.total * (workedArea(g, m.d + PAINT_OFF.ernten) - workedArea(g, prev + PAINT_OFF.ernten)) / segArea(g));
          if (projected > cap * 0.2 && projected + next > cap * 1.05) { nd = m.d; unloadAt = m; }
        }
        const off = PAINT_OFF.ernten;
        v.load += fs.harvest.total * (workedArea(g, nd + off) - workedArea(g, prev + off)) / segArea(g);
      }
      j.done = nd;
      const p = workPose(g, nd);
      setPose(v, p.x, p.y, p.h);
      if (j.kind === 'pressen' && !inTurn(g, nd)) {
        j.baleAcc += nd - prev;
        if (j.baleAcc >= BALE_SPACING) {
          j.baleAcc -= BALE_SPACING;
          const th = trailerHeading(v);
          fs.bales.push([Math.round(v.ax - Math.cos(th) * 9), Math.round(v.ay - Math.sin(th) * 9), Math.round(th * 100) / 100]);
        }
      }
      if (unloadAt) {
        j.resume = unloadAt.next;
        const rp = pathPoint(g.path, unloadAt.next);
        pushUnload(v, task.f, w2c(FIELDS[task.f], rp[0], rp[1]));
        break;
      }
      if (nd >= g.total - 1e-6) { v.tasks.shift(); finishWork(v, task.f); }
      break;
    }
    case 'waitHauler': {
      const j = S.fields[task.f].job;
      const h = j && j.hauler != null ? vehById(j.hauler) : null;
      if (!h) {
        v.tasks.shift();
        v.tasks.splice(0, 2, { t: 'goto', dest: { k: 'silo' } }, { t: 'sell' });
        break;
      }
      if (h.tasks[0] && h.tasks[0].t === 'haul' && h.load < trailerCap(h) - 0.3) v.tasks.shift();
      break;
    }
    case 'overload': {
      const fs = S.fields[task.f];
      const j = fs.job;
      const h = j && j.hauler != null ? vehById(j.hauler) : null;
      if (!h) { v.unloading = false; v.tasks.shift(); v.tasks.unshift({ t: 'goto', dest: { k: 'silo' } }, { t: 'sell' }); break; }
      const atSpot = h.tasks[0] && h.tasks[0].t === 'haul';
      const cap = trailerCap(h);
      if (atSpot && h.load < cap) {
        const amt = Math.min(0.45 * dt, v.load, cap - h.load);
        v.load -= amt; h.load += amt;
        v.unloading = true;
        if (v.load <= 0.001) { v.load = 0; v.unloading = false; v.tasks.shift(); }
      } else v.unloading = false;
      break;
    }
    case 'haul': {
      const fs = S.fields[task.f];
      const j = fs.job;
      const finished = !j || j.combineDone;
      if (finished) {
        // erst losfahren, wenn der Drescher Abstand hat (sonst fahren beide durcheinander)
        const cv = j && vehById(j.veh);
        if (cv && cv.blocked !== v.id && (task.hold || 0) < 25 && Math.hypot(cv.x - v.x, cv.y - v.y) < 120) { task.hold = (task.hold || 0) + dt; break; }
        v.tasks.shift();
        if (j) { if (j.escort) j.escort = null; fs.job = null; }
        if (v.load > 0.001) v.tasks.push({ t: 'goto', dest: { k: 'silo' } }, { t: 'sell' });
        v.tasks.push(...homeTasks(v));
        break;
      }
      const c = vehById(j.veh);
      const cap = trailerCap(v), tank = tankCap(c);
      if (c && j.escort == null && v.load < cap - 0.3) {
        const g = jobGeom(task.f, j.w, j.tr);
        const cl = combineLane(g, j.done);
        const ct = c.tasks[0];
        const ready = ct && (ct.t === 'work' || ct.t === 'waitEscort') && cl;
        const lastLane = cl && cl.i === g.lanes.length - 1;
        const want = ready && cl.into > 50 && (c.load >= 0.4 * tank || (j.workDone && c.load > 0.01) || (lastLane && cl.rem < 220 && c.load > 0.3));
        const longL = cl && cl.L.d1 - cl.L.d0 > 160;
        if (want && (cl.rem >= 140 || j.workDone || ((c.load >= tank * 0.9 || lastLane) && cl.rem > 20 && longL))) { startEscort(v, task.f, g, cl); break; }
      }
      // zum Silo, wenn voll – oder schon gut gefüllt, und der Rest der Ernte passt nicht mehr hinein
      const g = jobGeom(task.f, j.w, j.tr);
      const rest = fs.harvest.total * (1 - workedArea(g, j.done) / segArea(g)) + (c ? c.load : 0);
      if (j.escort == null && !(c && c.unloading) &&
          (v.load >= cap - 0.3 || (v.load >= cap * 0.6 && v.load + rest > cap && c && c.load < 0.25 * tank && !j.workDone))) {
        v.tasks.unshift({ t: 'goto', dest: { k: 'silo' } }, { t: 'sell' }, { t: 'goto', dest: { k: 'haul', f: task.f } });
      }
      break;
    }
    case 'escort': {
      const fs = S.fields[task.f];
      const j = fs.job;
      const e = j && j.escort;
      const c = j && vehById(j.veh);
      if (!e || !c) { if (j) j.escort = null; if (c) c.unloading = false; v.tasks.shift(); break; }
      const f = FIELDS[task.f], g = jobGeom(task.f, j.w, j.tr);
      if (!j.workDone && combineLane(g, j.done).i !== e.i) { c.unloading = false; j.escort = null; v.tasks.shift(); break; }
      const toB = (x, y) => { const [u, vv] = w2c(f, x, y); return g.hz ? u : vv; };
      const bc = toB(c.x, c.y), bh = toB(v.x, v.y);
      const bt = clamp(bc + e.sgn * ESCORT_LEAD, e.lo != null ? e.lo : 12, e.hi != null ? e.hi : g.B - 12);
      const diff = (bt - bh) * e.sgn;
      const nb = diff > 0 ? bh + e.sgn * Math.min(diff, 58 * dt) : bh;
      const [x, y] = c2w(f, ...g.L2c(e.a, nb));
      const [x2, y2] = c2w(f, ...g.L2c(e.a, nb + e.sgn));
      const th = Math.atan2(y2 - y, x2 - x);
      let dh = th - v.h;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      setPose(v, x, y, v.h + dh * Math.min(1, dt * 5));
      const cap = trailerCap(v);
      if (Math.abs(bt - nb) < 10 && c.load > 0.001 && v.load < cap) {
        const amt = Math.min(0.6 * dt, c.load, cap - v.load);
        c.load -= amt; v.load += amt;
        c.unloading = true; e.on = true;
      } else c.unloading = false;
      if (v.load >= cap - 0.02 || (e.on && c.load < 0.02)) {
        c.unloading = false; j.escort = null; v.tasks.shift();
      }
      break;
    }
    case 'waitEscort': {
      const j = S.fields[task.f].job;
      const h = j && j.hauler != null ? vehById(j.hauler) : null;
      if (v.load <= 0.02) { v.tasks.shift(); break; }
      if (!h) { v.tasks.shift(); v.tasks.unshift({ t: 'goto', dest: { k: 'silo' } }, { t: 'sell' }); }
      break;
    }
    case 'sell': {
      task.w = (task.w || 0) + dt;
      if (task.w >= 1.5) { sellLoad(v); v.tasks.shift(); }
      break;
    }
    case 'endJob': {
      const fs = S.fields[task.f];
      if (fs.job) {
        emit(`${fieldDef(task.f).name}: Ernte fertig (${fmtT(fs.harvest ? fs.harvest.total : 0)})`, 'good');
        if (fs.job.hauler != null) fs.job.combineDone = true;
        else fs.job = null;
      }
      v.tasks.shift();
      break;
    }
    case 'pause': {
      task.w = (task.w || 0) + dt;
      if (task.w >= task.s) v.tasks.shift();
      break;
    }
    case 'hitch': {
      // rückwärts die letzten Zentimeter heran, kurz ankuppeln, dann hängt das Gerät dran
      const o = machineById(task.m);
      if (!o) { v.imp = null; v.tasks.shift(); break; }
      const P = slotPose(o);
      task.w = (task.w || 0) + dt;
      if (!task.s) task.s = { x: v.x, y: v.y, h: v.h };
      const k = Math.min(1, task.w / 0.8), e = k * k * (3 - 2 * k);
      setPose(v, task.s.x + (P.x - task.s.x) * e, task.s.y + (P.y - task.s.y) * e, task.s.h + angDiff(P.h - task.s.h) * e);
      v.coupling = task.w < 1.3;
      if (task.w >= 1.3) { v.coupling = false; setTool(v, o.kind); v.loc = { k: 'slot', m: o.id }; v.tasks.shift(); }
      break;
    }
    case 'unhitch': {
      // Gerät gerade auf seinen Platz stellen, abkuppeln
      const o = machineById(task.m);
      task.w = (task.w || 0) + dt;
      if (!task.s) task.s = { x: v.x, y: v.y, h: v.h };
      const P = o ? slotPose(o) : task.s;
      const k = Math.min(1, task.w / 0.6), e = k * k * (3 - 2 * k);
      setPose(v, task.s.x + (P.x - task.s.x) * e, task.s.y + (P.y - task.s.y) * e, task.s.h + angDiff(P.h - task.s.h) * e);
      if (task.w >= 0.6 && v.tool && TRAILED[v.tool]) {
        // Anhänger exakt ausrichten
        v.ax = P.x - Math.cos(P.h) * (HITCH + TRAIL_LB[v.tool]); v.ay = P.y - Math.sin(P.h) * (HITCH + TRAIL_LB[v.tool]);
      }
      v.coupling = task.w < 1.3;
      if (task.w >= 1.3) { v.coupling = false; v.tool = null; v.imp = null; v.load = 0; v.tasks.shift(); }
      break;
    }
    case 'finish': {
      v.tasks.shift();
      v.busy = false; v.tool = null; v.imp = null; v.job = null; v.unloading = false;
      if (v.load > 0) sellLoad(v);
      break;
    }
  }
}

// ---------- Zeit, Wetter, Wachstum ----------
function tick(dt) {
  S.time += dt;
  S.stats.playSec += dt;

  // Wetter
  S.wT -= dt;
  if (S.wT <= 0) {
    const r = Math.random();
    const prev = S.weather;
    if (prev === 'sonne') S.weather = r < 0.5 ? 'sonne' : r < 0.95 ? 'wolken' : 'regen';
    else if (prev === 'wolken') S.weather = r < 0.55 ? 'sonne' : r < 0.82 ? 'wolken' : 'regen';
    else S.weather = r < 0.75 ? 'wolken' : 'sonne';
    // Dauer in Sekunden Echtzeit: Sonne 6–20 min, Wolken 4–10 min, Regen 2–5 min
    S.wT = S.weather === 'sonne' ? 360 + Math.random() * 840 : S.weather === 'wolken' ? 240 + Math.random() * 360 : 120 + Math.random() * 180;
    if (S.weather === 'regen' && prev !== 'regen') emit('Es fängt an zu regnen – gut für die Pflanzen!', 'rain');
  }

  // Neuer Tag: Preise schwanken
  const day = dayOf(S.time);
  if (day !== S.lastDay) {
    S.lastDay = day;
    for (const c of CROP_ORDER) {
      S.prices[c] = Math.min(1.25, Math.max(0.8, S.prices[c] * (0.94 + Math.random() * 0.12)));
    }
  }

  // Wachstum
  const g = WEATHER[S.weather].grow;
  S.fields.forEach((fs, fi) => {
    if (!fs.owned || fs.s !== 'sown' || fs.growth >= 1) return;
    const st = growthStage(fs.growth);
    fs.growth = Math.min(1, fs.growth + (dt / CROPS[fs.crop].grow) * g);
    if (growthStage(fs.growth) !== st) fs._dirty = true;
    if (fs.growth >= 1 && !fs.ripeNotified) {
      fs.ripeNotified = true;
      emit(`${fieldDef(fi).name}: ${CROPS[fs.crop].name} ist erntereif!`, 'good');
    }
  });

  dispatch();
  for (const v of S.vehicles) updateVehicle(v, dt);
}

// Lange Zeiträume in festen Schritten nachrechnen
function catchUp(sec) {
  sec = Math.min(sec, OFFLINE_CAP);
  const before = S.money;
  quiet = true;
  const step = 0.5;
  let t = 0;
  while (t < sec) { const d = Math.min(step, sec - t); tick(d); t += d; }
  quiet = false;
  S.fields.forEach((fs) => { fs._dirty = true; });
  return { sec, gained: S.money - before };
}

// ---------- Kauf ----------
function buyField(fi) {
  const f = fieldDef(fi), fs = S.fields[fi];
  if (fs.owned || S.money < f.price) return false;
  spend(f.price, 'fields');
  fs.owned = true; fs.s = 'stubble'; fs.swath = 0; fs._dirty = true;
  emit(`${f.name} gehört jetzt dir!`, 'good');
  return true;
}

// Maschinen kaufen und verkaufen. kind = Geräteart, 'combine' oder 'tractor'
function machinePrice(kind, m) { return kind === 'tractor' ? TRACTOR_PRICE : TOOLS[kind].levels[m].price; }
function canPlace(kind, m) {
  if (kind === 'tractor' || kind === 'combine') return allocStall(kind) != null;
  return allocSlot(kind, m) != null;
}
function buyMachine(kind, m) {
  const c = machinePrice(kind, m);
  if (S.money < c || !canPlace(kind, m)) return false;
  spend(c, 'machines');
  if (kind === 'tractor' || kind === 'combine') addVehicle(kind, m);
  else addMachine(kind, m);
  emit(`${kind === 'tractor' ? 'Traktor' : TOOLS[kind].name}${kind === 'tractor' ? '' : ' ' + modelName(kind, m)} gekauft`, 'good');
  return true;
}
// Mindestausstattung, damit das Spiel weiterläuft
const KEEP_ONE = ['tractor', 'combine', 'grubber', 'seeder', 'trailer'];
function countKind(kind) {
  return kind === 'tractor' || kind === 'combine' ? S.vehicles.filter((v) => v.type === kind).length
    : S.machines.filter((o) => o.kind === kind).length;
}
// Verkauf: id eines Fahrzeugs (Traktor/Mähdrescher) oder Geräts
function sellInfo(isVeh, id) {
  const it = isVeh ? vehById(id) : machineById(id);
  if (!it) return null;
  const kind = isVeh ? it.type : it.kind;
  const value = Math.round(machinePrice(kind, it.m || 0) * SELL_SHARE);
  let why = null;
  if (isVeh ? it.busy : machineBusy(it)) why = 'im Einsatz';
  else if (KEEP_ONE.includes(kind) && countKind(kind) <= 1) why = 'wird gebraucht';
  return { it, kind, value, why };
}
function sellMachine(isVeh, id) {
  const si = sellInfo(isVeh, id);
  if (!si || si.why) return false;
  if (isVeh) S.vehicles.splice(S.vehicles.indexOf(si.it), 1);
  else S.machines.splice(S.machines.indexOf(si.it), 1);
  earn(si.value);
  S.earned -= si.value;   // Verkauf zählt nicht als Einnahme
  emit(`Verkauft: +${fmtMoney(si.value)}`, 'money');
  return true;
}
function hireDriver() {
  const c = driverPrice(S.drivers);
  if (S.money < c) return false;
  spend(c, 'staff');
  S.drivers++;
  return true;
}
function unlockCrop(c) {
  if (S.crops[c] || S.money < CROPS[c].unlock) return false;
  spend(CROPS[c].unlock, 'other');
  S.crops[c] = true;
  return true;
}

// ---------- Format ----------
function fmtMoney(v) { return Math.round(v).toLocaleString('de-DE') + ' €'; }
function fmtT(t) { return t.toFixed(1).replace('.', ',') + ' t'; }
function fmtHa(h) { return h.toFixed(2).replace('.', ',') + ' ha'; }
