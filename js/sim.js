'use strict';
// ---------- Spielzustand & Simulation ----------

const SAVE_KEY = 'feldweg-save-v2';
let S = null;
const events = [];          // Meldungen für die Oberfläche
let quiet = false;          // während Offline-Aufholen keine Einzelmeldungen

function emit(text, kind = 'info') { if (!quiet) events.push({ text, kind }); }

function freshState() {
  const fields = FIELDS.map((f) => ({
    owned: f.price === 0, s: 'stubble', crop: null, growth: 0, fert: false, swath: 0,
    bales: [], job: null, plan: null, ripeNotified: false,
  }));
  fields[0].swath = 16;
  fields[1].s = 'sown'; fields[1].crop = 'weizen'; fields[1].growth = 0.86;
  return {
    v: 1,
    money: START_MONEY,
    earned: 0,
    time: DAY_LEN * (7 / 24),
    weather: 'sonne', wT: 40,
    prices: { weizen: 1, gerste: 1, raps: 1 },
    lastDay: 0,
    drivers: 2,
    tools: { grubber: 1, seeder: 1, spreader: 0, baler: 0, trailer: 1, combine: 1 },
    crops: { weizen: true, gerste: true, raps: false },
    fields,
    vehicles: [newVehicle(0, 'tractor', 0), newVehicle(1, 'combine', 1)],
    queue: [],
    nextId: 2,
    last: Date.now(),
  };
}

function newVehicle(id, type, park) {
  const p = PARK_SPOTS[park];
  return { id, type, park, x: p.x, y: p.y, dir: 0, loc: -1, tool: null, load: 0, cargo: null, busy: false, tasks: [], job: null };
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
    if (d.v !== 1) return false;
    S = d;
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
    case 'ernten': return { s: 'stubble', swath: j.L };
    case 'pressen': return { s: 'stubble', swath: 0 };
  }
}

// Arbeitsbreite je Auftrag
function jobWidth(kind, fs) {
  if (kind === 'pressen') return fs.swath || 16;
  const tool = JOBS[kind].tool;
  return TOOLS[tool].levels[S.tools[tool] - 1].w;
}
function jobSpeed(kind) {
  const tool = JOBS[kind].tool;
  return TOOLS[tool].levels[S.tools[tool] - 1].v;
}

// Position auf dem Feld nach Strecke d (Bahn für Bahn)
function posAt(fi, j, d) {
  const f = fieldDef(fi);
  const i = Math.min(Math.floor(d / f.w), j.lanes - 1);
  const s = Math.min(d - i * f.w, f.w);
  const goesLeft = f.left ? i % 2 === 0 : i % 2 === 1;
  const y = Math.min(f.y + i * j.L + j.L / 2, f.y + f.h - j.L / 2);
  return { x: goesLeft ? f.x + f.w - s : f.x + s, y, dir: goesLeft ? Math.PI : 0, lane: i, s, goesLeft };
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
    S.money -= cost;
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
    const f = fieldDef(fi);
    veh.busy = true; veh.tool = 'trailer'; veh.load = 0; veh.cargo = fs.crop; veh.job = fi;
    j.hauler = veh.id;
    veh.tasks = [{ t: 'goto', x: haulSpot(f).x, y: haulSpot(f).y, f: fi }, { t: 'haul', f: fi }];
  });
}

// Abfahrer wartet am Feldrand neben der Zufahrt, Mähdrescher hält daneben
function haulSpot(f) {
  return { x: f.left ? f.ex - 24 : f.ex + 24, y: f.ey + 26 };
}
function overloadSpot(f) {
  return { x: f.left ? f.ex - 24 : f.ex + 24, y: f.ey - 6 };
}

function startJob(veh, fi, kind, crop) {
  const fs = S.fields[fi];
  const f = fieldDef(fi);
  const L = jobWidth(kind, fs);
  const lanes = Math.ceil(f.h / L);
  fs.job = { kind, crop: crop || fs.crop, L, lanes, total: lanes * f.w, done: 0, veh: veh.id, hauler: null, baleAcc: 0 };
  veh.busy = true;
  veh.job = fi;
  veh.tool = JOBS[kind].tool;
  if (kind === 'grubbern') fs.bales = [];
  if (kind === 'ernten') {
    const c = CROPS[fs.crop];
    fs.harvest = { total: f.ha * c.yield * (fs.fert ? FERT_BONUS : 1) * (0.92 + Math.random() * 0.16) };
    veh.load = 0; veh.cargo = fs.crop;
  }
  veh.tasks = [{ t: 'goto', lane: true, f: fi }, { t: 'work', f: fi }];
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
      emit(`${f.name}: ${fs.bales.length} Strohballen verkauft (+${fmtMoney(v)})`, 'money');
      break;
    }
    case 'ernten': fs.s = 'stubble'; fs.swath = j.L; fs.fert = false; fs.growth = 0; break;
  }
  fs._dirty = true;
  if (j.kind === 'ernten') {
    j.workDone = true;
    // Rest abladen, dann Auftrag beenden
    if (veh.load > 0.01) pushUnload(veh, fi, false);
    veh.tasks.push({ t: 'endJob', f: fi });
  } else {
    fs.job = null;
    emit(`${f.name}: ${JOBS[j.kind].name} fertig`);
  }
  veh.tasks.push({ t: 'goto', x: PARK_SPOTS[veh.park].x, y: PARK_SPOTS[veh.park].y, f: -1 }, { t: 'finish' });
}

// Mähdrescher entleeren: zum Abfahrer oder selbst zum Silo
function pushUnload(veh, fi, resume) {
  const fs = S.fields[fi];
  const j = fs.job;
  const hauler = j && j.hauler != null ? S.vehicles.find((v) => v.id === j.hauler) : null;
  const list = [];
  if (hauler) {
    const o = overloadSpot(fieldDef(fi));
    list.push({ t: 'goto', x: o.x, y: o.y, f: fi }, { t: 'overload', f: fi });
  } else {
    list.push({ t: 'goto', x: SILO_POS.x, y: SILO_POS.y, f: -1 }, { t: 'sell' });
  }
  if (resume) list.push({ t: 'goto', lane: true, f: fi });
  veh.tasks.splice(resume ? 0 : veh.tasks.length, 0, ...list);
}

function earn(v) { S.money += v; S.earned += v; }

function sellLoad(veh) {
  if (veh.load <= 0) return;
  const c = veh.cargo;
  const v = Math.round(veh.load * cropPrice(c));
  earn(v);
  emit(`${fmtT(veh.load)} ${CROPS[c].name} verkauft: +${fmtMoney(v)}`, 'money');
  veh.load = 0;
}

// ---------- Fahrzeuge ----------
function routePoints(v, tx, ty, tf) {
  const pts = [];
  const from = v.loc;
  if (from === tf && from >= 0) {
    // innerhalb desselben Feldes: erst waagerecht, dann senkrecht
    pts.push([tx, v.y], [tx, ty]);
    return pts;
  }
  if (from >= 0) {
    const f = fieldDef(from);
    if (Math.abs(v.y - f.ey) > 0.5 || (f.left ? v.x < f.ex : v.x > f.ex)) pts.push([f.ex, v.y], [f.ex, f.ey]);
    pts.push([ROAD_X, f.ey]);
  } else {
    pts.push([v.x, YARD_Y], [ROAD_X, YARD_Y]);
  }
  if (tf >= 0) {
    const f = fieldDef(tf);
    pts.push([ROAD_X, f.ey]);
    if (ty === f.ey && (f.left ? tx >= f.ex : tx <= f.ex)) pts.push([tx, ty]);
    else pts.push([f.ex, f.ey], [f.ex, ty], [tx, ty]);
  } else {
    pts.push([ROAD_X, YARD_Y], [tx, YARD_Y], [tx, ty]);
  }
  return pts;
}

function moveAlong(v, task, speed, dt) {
  let budget = speed * dt;
  while (budget > 0 && task.pts.length) {
    const [tx, ty] = task.pts[0];
    const dx = tx - v.x, dy = ty - v.y;
    const d = Math.abs(dx) + Math.abs(dy);
    if (d < 0.001) { task.pts.shift(); continue; }
    // achsenparallel fahren
    if (Math.abs(dx) > 0.001) {
      const st = Math.min(Math.abs(dx), budget);
      v.x += Math.sign(dx) * st; budget -= st; v.dir = dx > 0 ? 0 : Math.PI;
    } else {
      const st = Math.min(Math.abs(dy), budget);
      v.y += Math.sign(dy) * st; budget -= st; v.dir = dy > 0 ? Math.PI / 2 : -Math.PI / 2;
    }
  }
  return task.pts.length === 0;
}

function updateVehicle(v, dt) {
  const task = v.tasks[0];
  if (!task) return;
  const wx = WEATHER[S.weather];
  switch (task.t) {
    case 'goto': {
      if (!task.pts) {
        let tx = task.x, ty = task.y;
        if (task.lane) {
          const fs = S.fields[task.f];
          const p = posAt(task.f, fs.job, fs.job.done);
          tx = p.x; ty = p.y;
        }
        task.pts = routePoints(v, tx, ty, task.f);
      }
      const sp = v.type === 'combine' ? COMBINE_ROAD_SPEED : ROAD_SPEED;
      if (moveAlong(v, task, sp, dt)) { v.loc = task.f; v.tasks.shift(); }
      break;
    }
    case 'work': {
      const fs = S.fields[task.f];
      const j = fs.job;
      const speed = jobSpeed(j.kind) * (j.kind === 'ernten' ? wx.work : 1);
      const dd = Math.min(speed * dt, j.total - j.done);
      j.done += dd;
      const p = posAt(task.f, j, j.done);
      v.x = p.x; v.y = p.y; v.dir = p.dir;
      if (j.kind === 'ernten') {
        v.load += (dd / j.total) * fs.harvest.total;
        const tank = TOOLS.combine.levels[S.tools.combine - 1].tank;
        if (v.load >= tank && j.done < j.total) { pushUnload(v, task.f, true); break; }
      }
      if (j.kind === 'pressen') {
        j.baleAcc += dd;
        if (j.baleAcc >= BALE_SPACING) {
          j.baleAcc -= BALE_SPACING;
          fs.bales.push([Math.round(p.x + (p.goesLeft ? 14 : -14)), Math.round(p.y)]);
        }
      }
      if (j.done >= j.total - 1e-6) { v.tasks.shift(); finishWork(v, task.f); }
      break;
    }
    case 'overload': {
      const fs = S.fields[task.f];
      const j = fs.job;
      const h = j && S.vehicles.find((x) => x.id === j.hauler);
      if (!h) { v.tasks.shift(); pushUnloadSelf(v); break; }
      const atSpot = h.tasks[0] && h.tasks[0].t === 'haul';
      const cap = TOOLS.trailer.levels[S.tools.trailer - 1].cap;
      if (atSpot && h.load < cap) {
        const amt = Math.min(4 * dt, v.load, cap - h.load);
        v.load -= amt; h.load += amt;
        v.unloading = true;
        if (v.load <= 0.001) { v.load = 0; v.unloading = false; v.tasks.shift(); }
      } else v.unloading = false;
      break;
    }
    case 'haul': {
      const fs = S.fields[task.f];
      const j = fs.job;
      const cap = TOOLS.trailer.levels[S.tools.trailer - 1].cap;
      const finished = !j || j.combineDone;
      if (finished) {
        v.tasks.shift();
        if (j) fs.job = null;
        if (v.load > 0.001) v.tasks.push({ t: 'goto', x: SILO_POS.x, y: SILO_POS.y, f: -1 }, { t: 'sell' });
        v.tasks.push({ t: 'goto', x: PARK_SPOTS[v.park].x, y: PARK_SPOTS[v.park].y, f: -1 }, { t: 'finish' });
      } else if (v.load >= cap - 0.01) {
        const spot = haulSpot(fieldDef(task.f));
        v.tasks.unshift({ t: 'goto', x: SILO_POS.x, y: SILO_POS.y, f: -1 }, { t: 'sell' },
          { t: 'goto', x: spot.x, y: spot.y, f: task.f });
      }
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
      v.busy = false; v.tool = null; v.job = null; v.loc = -1; v.unloading = false;
      if (v.load > 0) sellLoad(v);
      break;
    }
  }
}
function pushUnloadSelf(v) {
  v.tasks.unshift({ t: 'goto', x: SILO_POS.x, y: SILO_POS.y, f: -1 }, { t: 'sell' });
}

// ---------- Zeit, Wetter, Wachstum ----------
function tick(dt) {
  S.time += dt;

  // Wetter
  S.wT -= dt;
  if (S.wT <= 0) {
    const r = Math.random();
    const prev = S.weather;
    if (prev === 'sonne') S.weather = r < 0.55 ? 'sonne' : r < 0.85 ? 'wolken' : 'regen';
    else if (prev === 'wolken') S.weather = r < 0.35 ? 'sonne' : r < 0.65 ? 'wolken' : 'regen';
    else S.weather = r < 0.45 ? 'wolken' : r < 0.7 ? 'sonne' : 'regen';
    S.wT = 25 + Math.random() * 55;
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
  S.money -= f.price;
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
  S.money -= c;
  S.tools[kind]++;
  return true;
}
function buyTractor() {
  const c = tractorPrice(tractorCount());
  const spot = S.vehicles.length;
  if (S.money < c || spot >= PARK_SPOTS.length) return false;
  S.money -= c;
  S.vehicles.push(newVehicle(S.nextId++, 'tractor', spot));
  return true;
}
function hireDriver() {
  const c = driverPrice(S.drivers);
  if (S.money < c) return false;
  S.money -= c;
  S.drivers++;
  return true;
}
function unlockCrop(c) {
  if (S.crops[c] || S.money < CROPS[c].unlock) return false;
  S.money -= CROPS[c].unlock;
  S.crops[c] = true;
  return true;
}

// ---------- Format ----------
function fmtMoney(v) { return Math.round(v).toLocaleString('de-DE') + ' €'; }
function fmtT(t) { return t.toFixed(1).replace('.', ',') + ' t'; }
function fmtHa(h) { return h.toFixed(1).replace('.', ',') + ' ha'; }
