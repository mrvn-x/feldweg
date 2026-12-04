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

function freshState() {
  const fields = FIELDS.map((f) => ({
    owned: f.price === 0, s: 'stubble', crop: null, growth: 0, fert: false, swath: 0,
    bales: [], job: null, plan: null, ripeNotified: false,
  }));
  fields[0].swath = 25;
  fields[1].s = 'sown'; fields[1].crop = 'weizen'; fields[1].growth = 0.86;
  return {
    v: 3,
    money: START_MONEY,
    earned: 0,
    time: DAY_LEN * (7 / 24),
    weather: 'sonne', wT: 600,
    prices: { weizen: 1, gerste: 1, raps: 1 },
    lastDay: 0,
    drivers: 2,
    tools: { grubber: 1, seeder: 1, spreader: 0, baler: 0, trailer: 1, combine: 1 },
    crops: { weizen: true, gerste: true, raps: false },
    fields,
    vehicles: [newVehicle(0, 'tractor', 0), newVehicle(1, 'combine', 1)],
    stats: freshStats(),
    queue: [],
    nextId: 2,
    last: Date.now(),
  };
}

function newVehicle(id, type, park) {
  const p = PARK_SPOTS[park];
  return { id, type, park, x: p.x, y: p.y, h: -Math.PI / 2, ax: p.x, ay: p.y + 40, loc: { k: 'spot' },
    tool: null, load: 0, cargo: null, busy: false, tasks: [], job: null, odo: 0 };
}

function save() {
  S.last = Date.now();
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { /* ignorieren */ }
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw);
    if (d.v !== 3) return false;
    S = d;
    S.stats = Object.assign(freshStats(), S.stats || {});
    return true;
  } catch (e) { return false; }
}

// ---------- Hilfen ----------
const fieldDef = (i) => FIELDS[i];
const growthStage = (g) => g < 0.12 ? 0 : g < 0.4 ? 1 : g < 0.72 ? 2 : g < 1 ? 3 : 4;
const dayOf = (t) => Math.floor(t / DAY_LEN) + 1;
const hourOf = (t) => ((t % DAY_LEN) / DAY_LEN) * 24;
const cropPrice = (c) => CROPS[c].price * S.prices[c];
const freeDrivers = () => S.drivers - S.vehicles.filter((v) => v.busy).length;
const toolInUse = (kind) => S.vehicles.some((v) => v.tool === kind);
const tractorCount = () => S.vehicles.filter((v) => v.type === 'tractor').length;
const vehById = (id) => S.vehicles.find((v) => v.id === id);
const tankCap = () => TOOLS.combine.levels[S.tools.combine - 1].tank;
const trailerCap = () => TOOLS.trailer.levels[S.tools.trailer - 1].cap;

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

// Arbeitsbreite je Auftrag
function jobWidth(kind, fs) {
  if (kind === 'pressen') return fs.swath || 25;
  const tool = JOBS[kind].tool;
  return TOOLS[tool].levels[S.tools[tool] - 1].w;
}
function jobSpeed(kind) {
  const tool = JOBS[kind].tool;
  return TOOLS[tool].levels[S.tools[tool] - 1].v;
}

// bearbeitete Fläche bis Strecke dp (Summe der Bahn-Rechtecke)
function workedArea(g, dp) {
  let a = 0;
  for (const s of g.segs) {
    if (dp <= s.d0) continue;
    const fr = Math.min(1, (dp - s.d0) / (s.d1 - s.d0 || 1));
    a += fr * (s.u1 - s.u0) * (s.v1 - s.v0);
  }
  return a;
}
function segArea(g) {
  if (g.segArea == null) g.segArea = g.segs.reduce((a, s) => a + (s.u1 - s.u0) * (s.v1 - s.v0), 0);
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
      if (fs.swath && p.press && S.tools.baler) enqueue(fi, 'pressen');
      else enqueue(fi, 'grubbern');
    } else if (fs.s === 'cultivated') {
      if (S.crops[p.crop]) enqueue(fi, 'saeen', p.crop);
    } else if (fs.s === 'sown') {
      if (fs.growth >= 1) enqueue(fi, 'ernten');
      else if (p.fert && !fs.fert && fs.growth < 0.6 && S.tools.spreader) enqueue(fi, 'duengen');
    }
  });

  for (const q of [...S.queue]) {
    if (freeDrivers() <= 0) break;
    const fs = S.fields[q.f];
    const valid = fieldActions(q.f, true).includes(q.kind) && (q.kind !== 'saeen' || S.crops[q.crop]);
    if (!valid) { if (!fs.job) cancelQueued(q.f); continue; }
    const tool = JOBS[q.kind].tool;
    if (!S.tools[tool] || toolInUse(tool)) { q.wait = `${TOOLS[tool].name} ist unterwegs`; continue; }
    const veh = S.vehicles.find((v) => !v.busy && (q.kind === 'ernten' ? v.type === 'combine' : v.type === 'tractor'));
    if (!veh) { q.wait = q.kind === 'ernten' ? 'Mähdrescher ist unterwegs' : 'Kein Traktor frei'; continue; }
    const cost = jobCost(q.f, q.kind, q.crop);
    if (S.money < cost) { q.wait = 'Nicht genug Geld'; continue; }
    spend(cost, 'jobs');
    S.queue.splice(S.queue.indexOf(q), 1);
    startJob(veh, q.f, q.kind, q.crop);
  }

  // Abfahrer für laufende Ernten
  S.fields.forEach((fs, fi) => {
    const j = fs.job;
    if (!j || j.kind !== 'ernten' || j.hauler != null || j.workDone) return;
    if (freeDrivers() <= 0 || !S.tools.trailer || toolInUse('trailer')) return;
    const veh = S.vehicles.find((v) => !v.busy && v.type === 'tractor');
    if (!veh) return;
    veh.busy = true; setTool(veh, 'trailer'); veh.load = 0; veh.cargo = fs.crop; veh.job = fi;
    j.hauler = veh.id;
    veh.tasks = [{ t: 'goto', dest: { k: 'haul', f: fi } }, { t: 'haul', f: fi }];
  });
}

function setTool(v, tool) {
  v.tool = tool;
  if (tool && TRAILED[tool]) {
    v.ax = v.x - Math.cos(v.h) * (HITCH + TRAIL_LB[tool]);
    v.ay = v.y - Math.sin(v.h) * (HITCH + TRAIL_LB[tool]);
  }
}

function startJob(veh, fi, kind, crop) {
  const fs = S.fields[fi];
  const f = fieldDef(fi);
  const w = jobWidth(kind, fs);
  const g = jobGeom(fi, w);
  fs.job = { kind, crop: crop || fs.crop, w, total: g.total, done: 0, resume: null, veh: veh.id, hauler: null, baleAcc: 0 };
  veh.busy = true;
  veh.job = fi;
  setTool(veh, kind === 'ernten' ? null : JOBS[kind].tool);
  if (kind === 'grubbern') fs.bales = [];
  if (kind === 'ernten') {
    const c = CROPS[fs.crop];
    fs.harvest = { total: f.ha * c.yield * (fs.fert ? FERT_BONUS : 1) * (0.92 + Math.random() * 0.16) };
    veh.load = 0; veh.cargo = fs.crop;
  }
  veh.tasks = [{ t: 'goto', dest: { k: 'field', f: fi, to: g.cp[0] } }, { t: 'work', f: fi }];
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
    if (h && veh.load > 0 && veh.load < 0.3 && h.load + veh.load <= trailerCap()) { h.load += veh.load; veh.load = 0; }
    if (veh.load > 0.01) {
      if (h) veh.tasks.push({ t: 'waitEscort', f: fi });
      else pushUnload(veh, fi, null);
    }
    veh.tasks.push({ t: 'endJob', f: fi });
  } else {
    fs.job = null;
    emit(`${f.name}: ${JOBS[j.kind].name} fertig`);
  }
  veh.tasks.push({ t: 'goto', dest: { k: 'spot' } }, { t: 'finish' });
}

// Mähdrescher entleeren: zum Abfahrer an der Feldzufahrt oder selbst zum Silo.
// resumeCp = Feldpunkt, an dem danach weitergearbeitet wird (null = Ende)
function pushUnload(veh, fi, resumeCp) {
  const j = S.fields[fi].job;
  const hauler = j && j.hauler != null ? vehById(j.hauler) : null;
  const list = hauler
    ? [{ t: 'waitHauler', f: fi }, { t: 'goto', dest: { k: 'ovl', f: fi } }, { t: 'overload', f: fi }]
    : [{ t: 'goto', dest: { k: 'silo' } }, { t: 'sell' }];
  if (resumeCp) list.push({ t: 'goto', dest: { k: 'field', f: fi, to: resumeCp } });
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
  const bEdge = sgn > 0 ? g.hw : g.B - g.hw;
  j.escort = { h: h.id, i: cl.i, a, sgn, on: false };
  h.tasks.unshift({ t: 'goto', dest: { k: 'field', f: fi, to: g.L2c(a, bEdge) } }, { t: 'escort', f: fi });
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
  const g = jobGeom(fi, j.w);
  const ringsDone = g.rings.filter((r) => r.d1 <= j.done + 0.5).length;
  const q = ringsDone >= g.n ? g.hw / 2 : g.rings[Math.max(0, ringsDone - 1)].c;
  return { hw: g.hw, q };
}

const roadEdge = (side) => ROAD_X + side * ROAD_HALF;   // side: -1 = westlich, +1 = östlich

function planRoute(v, dest) {
  const loc = v.loc || { k: 'spot' };
  const legs = [];
  const fwd = [[v.x, v.y]];
  const add = (pts) => { for (const p of pts) fwd.push(p); };

  // --- gleicher Ort ---
  if (loc.k === 'field' && dest.k === 'field' && loc.f === dest.f) {
    const f = FIELDS[loc.f], { hw, q } = fieldRouteParams(loc.f);
    add(fieldRoute(loc.f, hw, q, w2c(f, v.x, v.y), dest.to).map(([u, vv]) => c2w(f, u, vv)));
    return [{ pts: smooth(fwd, 14), rev: false }];
  }
  if (loc.k === 'field' && dest.k === 'ovl' && loc.f === dest.f) {
    const f = FIELDS[loc.f], { hw, q } = fieldRouteParams(loc.f);
    add(fieldRoute(loc.f, hw, q, w2c(f, v.x, v.y), [0, f.h / 2]).map(([u, vv]) => c2w(f, u, vv)));
    add([[f.xv, f.ey]]);
    return [{ pts: smooth(fwd, 14), rev: false }];
  }
  if (loc.k === 'ovl' && dest.k === 'field' && loc.f === dest.f) {
    const f = FIELDS[loc.f], { hw, q } = fieldRouteParams(loc.f);
    const s = dest.to[1] < f.h / 2 ? 1 : -1;
    const back = [q, f.h / 2 + 34 * s];
    legs.push({ pts: smooth([[v.x, v.y], c2w(f, q, f.h / 2), c2w(f, back[0], back[1])], 22), rev: true });
    const p = c2w(f, back[0], back[1]);
    const pts = [p, ...fieldRoute(loc.f, hw, q, back, dest.to).map(([u, vv]) => c2w(f, u, vv))];
    legs.push({ pts: smooth(pts, 14), rev: false });
    return legs;
  }
  if (loc.k === dest.k && (loc.k === 'spot' || loc.k === 'silo')) return [];
  if (loc.k === 'silo' && dest.k === 'spot') {
    const sx = PARK_SPOTS[v.park].x;
    add(smooth([[SILO_POS.x, YARD_Y - LANE_O], [sx, YARD_Y - LANE_O], [sx, PARK_Y]], 44));
    return [{ pts: smooth(fwd, 14), rev: false }];
  }

  // --- Ausfahrt ---
  if (loc.k === 'spot') {
    const sx = PARK_SPOTS[v.park].x;
    legs.push({ pts: smooth([[v.x, v.y], [sx, YARD_Y + LANE_O], [sx - 60, YARD_Y + LANE_O]], 40), rev: true });
    fwd.length = 0;
    add([[sx - 60, YARD_Y + LANE_O], [roadEdge(-1), YARD_Y + LANE_O]]);
  } else if (loc.k === 'silo') {
    const X = SILO_POS.x, Y = YARD_Y - LANE_O;
    add(spline([[X, Y], [X - 30, Y + 3], [X - 48, Y + 26], [X - 32, Y + 50], [X - 4, Y + 46], [X + 16, Y + 26], [X + 46, YARD_Y + LANE_O]], 6).slice(1));
    add([[roadEdge(-1), YARD_Y + LANE_O]]);
  } else if (loc.k === 'field') {
    const f = FIELDS[loc.f], { hw, q } = fieldRouteParams(loc.f);
    add(fieldRoute(loc.f, hw, q, w2c(f, v.x, v.y), [0, f.h / 2 + LANE_O * f.dA]).map(([u, vv]) => c2w(f, u, vv)));
    add([[roadEdge(-f.dA), f.ey + LANE_O * f.dA]]);
  } else if (loc.k === 'ovl') {
    const f = FIELDS[loc.f];
    add([[f.xv + f.dA * 12, f.ey + LANE_O * f.dA], [roadEdge(-f.dA), f.ey + LANE_O * f.dA]]);
  } else if (loc.k === 'haul') {
    const f = FIELDS[loc.f];
    const y = f.ey + 104;
    add(smooth([[v.x, v.y], [f.xv, y], [ROAD_X + LANE_O, y], [ROAD_X + LANE_O, y - 30]], 24).slice(1));
  }

  // --- Einfahrt (Punkte ab der Wegkante) ---
  let ent;
  if (dest.k === 'spot') {
    const sx = PARK_SPOTS[v.park].x;
    ent = [[roadEdge(-1), YARD_Y - LANE_O], ...smooth([[SILO_POS.x, YARD_Y - LANE_O], [sx, YARD_Y - LANE_O], [sx, PARK_Y]], 44)];
  } else if (dest.k === 'silo') {
    ent = [[roadEdge(-1), YARD_Y - LANE_O], [SILO_POS.x, YARD_Y - LANE_O]];
  } else if (dest.k === 'field') {
    const f = FIELDS[dest.f], { hw, q } = fieldRouteParams(dest.f);
    ent = [[roadEdge(-f.dA), f.ey - LANE_O * f.dA],
      ...fieldRoute(dest.f, hw, q, [0, f.h / 2 - LANE_O * f.dA], dest.to).map(([u, vv]) => c2w(f, u, vv))];
  } else if (dest.k === 'haul') {
    const f = FIELDS[dest.f];
    ent = smooth([[roadEdge(-f.dA), f.ey - LANE_O * f.dA], [f.xv, f.ey - LANE_O * f.dA], [f.xv, f.ey + 70]], 16);
  } else if (dest.k === 'ovl') {
    const f = FIELDS[dest.f];
    ent = [[roadEdge(-f.dA), f.ey - LANE_O * f.dA], [f.xv, f.ey - LANE_O * f.dA], [f.xv, f.ey]];
  }

  // --- Feldweg ---
  const E = fwd[fwd.length - 1], I = ent[0];
  const dy = I[1] - E[1];
  if (Math.abs(dy) < 26) {
    const s = E[0] < ROAD_X ? 1 : -1;
    add([[ROAD_X + s * 10, E[1]], [ROAD_X + s * 10, I[1]]]);
  } else {
    const lx = ROAD_X - LANE_O * Math.sign(dy);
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

function driveStep(v, task, dt) {
  if (!task.legs) { task.legs = planRoute(v, task.dest); task.li = 0; task.d = 0; }
  if (task.li >= task.legs.length) return true;
  const leg = task.legs[task.li];
  const P = legPath(leg);
  let sp = leg.rev ? REVERSE_SPEED : v.type === 'combine' ? COMBINE_ROAD_SPEED : ROAD_SPEED;
  if (!leg.rev && inField(v.x, v.y, 2)) sp *= 0.55;
  if (mustYield(v, leg.rev, dt)) return false;
  task.d = Math.min(P.len, task.d + sp * dt);
  const p = pathPose(P, task.d);
  setPose(v, p.x, p.y, leg.rev ? p.h + Math.PI : p.h);
  if (task.d >= P.len - 1e-6) { task.li++; task.d = 0; }
  return task.li >= task.legs.length;
}

function updateVehicle(v, dt) {
  const task = v.tasks[0];
  if (!task) return;
  const wx = WEATHER[S.weather];
  switch (task.t) {
    case 'goto': {
      if (driveStep(v, task, dt)) {
        v.loc = { k: task.dest.k, f: task.dest.f };
        v.tasks.shift();
      }
      break;
    }
    case 'work': {
      const fs = S.fields[task.f];
      const j = fs.job;
      const g = jobGeom(task.f, j.w);
      if (j.resume != null) { j.done = j.resume; j.resume = null; }
      let speed = jobSpeed(j.kind) * (j.kind === 'ernten' ? wx.work : 1);
      if (inTurn(g, j.done)) {
        speed *= 0.6;
        if (mustYield(v, false, dt)) break;
      }
      const prev = j.done;
      let nd = Math.min(g.total, prev + speed * dt);
      let unloadAt = null;
      v.waitTank = false;
      if (j.kind === 'ernten' && j.hauler != null && combineLane(g, prev)) {
        // Abfahrer kommt aufs Feld: bei vollem Tank warten, mit Abfahrer daneben nicht in die Wende
        const cl = combineLane(g, prev);
        if (v.load >= tankCap() - 0.005 && cl.into > 60) { nd = prev; v.waitTank = true; }
        const e = j.escort, last = g.lanes.length - 1;
        // mit Abfahrer daneben nicht in die Wende; in der letzten Bahn erst leer überladen.
        // Gewartet wird vor dem Vorgewende, damit der Abfahrer dort vorbeikommt.
        const li = e ? e.i : cl.i === last && v.load > 0.3 ? last : -1;
        if (li >= 0) {
          const lim = g.lanes[li].d1 - 30;
          if (nd > lim && prev < g.lanes[li].d1) { nd = Math.max(prev, lim); v.waitTank = true; }
        }
      }
      if (j.kind === 'ernten') {
        const m = g.marks.find((mk) => mk.d > prev && mk.d <= nd && !(mk.kind === 'lane' && j.hauler != null));
        if (m) {
          const next = fs.harvest.total * (m.area / segArea(g));
          const cap = tankCap();
          const projected = v.load + (fs.harvest.total * (workedArea(g, m.d + PAINT_OFF.ernten) - workedArea(g, prev + PAINT_OFF.ernten)) / segArea(g));
          if (projected > cap * 0.2 && projected + next > cap * 1.05) { nd = m.d; unloadAt = m; }
        }
        const off = PAINT_OFF.ernten;
        v.load += fs.harvest.total * (workedArea(g, nd + off) - workedArea(g, prev + off)) / segArea(g);
      }
      j.done = nd;
      const p = pathPose(g.path, nd);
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
      if (h.tasks[0] && h.tasks[0].t === 'haul' && h.load < trailerCap() - 0.3) v.tasks.shift();
      break;
    }
    case 'overload': {
      const fs = S.fields[task.f];
      const j = fs.job;
      const h = j && j.hauler != null ? vehById(j.hauler) : null;
      if (!h) { v.unloading = false; v.tasks.shift(); v.tasks.unshift({ t: 'goto', dest: { k: 'silo' } }, { t: 'sell' }); break; }
      const atSpot = h.tasks[0] && h.tasks[0].t === 'haul';
      const cap = trailerCap();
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
        v.tasks.shift();
        if (j) { if (j.escort) j.escort = null; fs.job = null; }
        if (v.load > 0.001) v.tasks.push({ t: 'goto', dest: { k: 'silo' } }, { t: 'sell' });
        v.tasks.push({ t: 'goto', dest: { k: 'spot' } }, { t: 'finish' });
        break;
      }
      const c = vehById(j.veh);
      const cap = trailerCap(), tank = tankCap();
      if (c && j.escort == null && v.load < cap - 0.3) {
        const g = jobGeom(task.f, j.w);
        const cl = combineLane(g, j.done);
        const ct = c.tasks[0];
        const ready = ct && (ct.t === 'work' || ct.t === 'waitEscort') && cl;
        const lastLane = cl && cl.i === g.lanes.length - 1;
        const want = ready && cl.into > 50 && (c.load >= 0.4 * tank || (j.workDone && c.load > 0.01) || (lastLane && cl.rem < 220 && c.load > 0.3));
        if (want && (cl.rem >= 140 || j.workDone || ((c.load >= tank * 0.9 || lastLane) && cl.rem > 20))) { startEscort(v, task.f, g, cl); break; }
      }
      // zum Silo, wenn voll – oder schon gut gefüllt, und der Rest der Ernte passt nicht mehr hinein
      const g = jobGeom(task.f, j.w);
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
      const f = FIELDS[task.f], g = jobGeom(task.f, j.w);
      if (!j.workDone && combineLane(g, j.done).i !== e.i) { c.unloading = false; j.escort = null; v.tasks.shift(); break; }
      const toB = (x, y) => { const [u, vv] = w2c(f, x, y); return g.hz ? u : vv; };
      const bc = toB(c.x, c.y), bh = toB(v.x, v.y);
      const bt = clamp(bc + e.sgn * ESCORT_LEAD, 12, g.B - 12);
      const diff = (bt - bh) * e.sgn;
      const nb = diff > 0 ? bh + e.sgn * Math.min(diff, 58 * dt) : bh;
      const [x, y] = c2w(f, ...g.L2c(e.a, nb));
      const [x2, y2] = c2w(f, ...g.L2c(e.a, nb + e.sgn));
      const th = Math.atan2(y2 - y, x2 - x);
      let dh = th - v.h;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      setPose(v, x, y, v.h + dh * Math.min(1, dt * 5));
      const cap = trailerCap();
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
    case 'finish': {
      v.tasks.shift();
      v.busy = false; v.tool = null; v.job = null; v.unloading = false;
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

function toolUpgradeCost(kind) {
  const lv = S.tools[kind];
  const L = TOOLS[kind].levels;
  return lv < L.length ? L[lv].price : null;
}
function buyTool(kind) {
  const c = toolUpgradeCost(kind);
  if (c == null || S.money < c || toolInUse(kind)) return false;
  spend(c, 'machines');
  S.tools[kind]++;
  return true;
}
function buyTractor() {
  const c = tractorPrice(tractorCount());
  const spot = S.vehicles.length;
  if (S.money < c || spot >= PARK_SPOTS.length) return false;
  spend(c, 'machines');
  S.vehicles.push(newVehicle(S.nextId++, 'tractor', spot));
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
