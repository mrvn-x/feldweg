'use strict';
// ---------- Menü (Statistik, Spielstand) und Entwicklermenü ----------

const DEV_KEY = 'feldweg-dev';
const DEV = { on: localStorage.getItem(DEV_KEY) === '1', open: false, paths: false, fps: 0, frames: 0, fpsT: 0 };
const MENU = { open: false, importOpen: false, msg: '' };

const JOB_NAMES_PAST = { grubbern: 'Gegrubbert', saeen: 'Gesät', duengen: 'Gedüngt', ernten: 'Geerntet', pressen: 'Stroh gepresst' };
const SPENT_NAMES = { jobs: 'Saatgut & Dünger', fields: 'Felder', machines: 'Maschinen', staff: 'Fahrer', other: 'Freischaltungen' };

function fmtDur(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h} Std. ${m} Min.` : `${m} Min.`;
}
function fmtNum(v, d = 1) { return v.toFixed(d).replace('.', ','); }

// ---------- Menü ----------
function openMenu() {
  MENU.open = true; MENU.importOpen = false; MENU.msg = '';
  $('#menu').classList.remove('hidden');
  renderMenu();
}
function closeMenu() { MENU.open = false; $('#menu').classList.add('hidden'); }

function statsHtml() {
  const st = S.stats;
  const kv = (k, v) => `<div class="kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  let h = `<div class="sec">Statistik</div><div class="kvs">`;
  h += kv('Spieltag', `Tag ${dayOf(S.time)}`);
  h += kv('Gespielte Zeit', fmtDur(st.playSec));
  h += kv('Einnahmen gesamt', fmtMoney(S.earned));
  const spent = Object.values(st.spent).reduce((a, b) => a + b, 0);
  h += kv('Ausgaben gesamt', fmtMoney(spent));
  h += `</div><div class="sub-sec">Verkauft</div><div class="kvs">`;
  let any = false;
  for (const c of CROP_ORDER) {
    if (!st.sold[c]) continue;
    any = true;
    h += kv(CROPS[c].name, `${fmtT(st.sold[c])} · ${fmtMoney(st.soldEur[c] || 0)}`);
  }
  if (st.bales) { any = true; h += kv('Strohballen', `${st.bales} · ${fmtMoney(st.balesEur)}`); }
  if (!any) h += `<div class="kv muted">Noch nichts verkauft.</div>`;
  h += `</div><div class="sub-sec">Bearbeitete Fläche</div><div class="kvs">`;
  any = false;
  for (const k of ['grubbern', 'saeen', 'duengen', 'ernten', 'pressen']) {
    if (!st.ha[k]) continue;
    any = true;
    h += kv(JOB_NAMES_PAST[k], fmtHa(st.ha[k]));
  }
  if (!any) h += `<div class="kv muted">Noch keine Arbeit erledigt.</div>`;
  h += `</div><div class="sub-sec">Betrieb</div><div class="kvs">`;
  const owned = S.fields.filter((f) => f.owned).length;
  const ha = FIELDS.reduce((a, f, i) => a + (S.fields[i].owned ? f.ha : 0), 0);
  h += kv('Felder', `${owned} von ${FIELDS.length} · ${fmtHa(ha)}`);
  h += kv('Fahrer · Traktoren', `${S.drivers} · ${tractorCount()}`);
  h += kv('Erledigte Aufträge', String(st.jobs));
  const km = S.vehicles.reduce((a, v) => a + (v.odo || 0), 0) * M_PER_PX / 1000;
  h += kv('Gefahrene Strecke', `${fmtNum(km)} km`);
  if (spent) {
    h += `</div><div class="sub-sec">Ausgaben</div><div class="kvs">`;
    for (const k of Object.keys(SPENT_NAMES)) if (st.spent[k]) h += kv(SPENT_NAMES[k], fmtMoney(st.spent[k]));
  }
  h += `</div>`;
  return h;
}

function renderMenu() {
  if (!MENU.open) return;
  let h = `<div class="sheet-head"><div class="title">Menü</div><button class="x" data-act="menuClose" aria-label="Schließen">×</button></div>`;
  h += `<div id="menu-stats">${statsHtml()}</div>`;

  h += `<div class="sec">Spielstand</div>
    <div class="detail" data-dyn="saved"></div>
    <div class="grid">
      <button class="btn" data-act="saveNow">Jetzt speichern</button>
      <button class="btn" data-act="exportSave">Sichern (kopieren)</button>
      <button class="btn" data-act="shareSave">Als Datei sichern</button>
      <button class="btn" data-act="importToggle">Laden…</button>
    </div>`;
  if (MENU.importOpen) {
    h += `<div class="import">
      <div class="label">Gesicherten Spielstand hier einfügen oder eine Datei wählen:</div>
      <textarea id="import-text" rows="4" placeholder="{&quot;v&quot;:3, …}"></textarea>
      <div class="grid">
        <button class="btn gold" data-act="importText">Einfügen &amp; laden</button>
        <label class="btn file">Datei wählen<input type="file" id="import-file" accept=".json,application/json,text/plain"></label>
      </div></div>`;
  }
  if (MENU.msg) h += `<div class="msg">${esc(MENU.msg)}</div>`;
  h += `<button class="btn small danger" data-act="reset">Neues Spiel beginnen</button>`;

  h += `<div class="sec">Entwickler</div>
    <div class="plan-head"><span>Entwicklermenü <small>Testhilfen: Geld, Tempo, Zeit, Wetter, Felder</small></span>
      <button class="toggle ${DEV.on ? 'on' : ''}" data-act="devToggle">${DEV.on ? 'An' : 'Aus'}</button></div>`;
  h += `<div class="foot muted">Feldweg · ${esc(typeof APP_VERSION !== 'undefined' ? APP_VERSION : '')}</div>`;
  $('#menu-body').innerHTML = h;
  updateMenuDynamic();
  const fi = $('#import-file');
  if (fi) fi.addEventListener('change', () => {
    const file = fi.files && fi.files[0];
    if (!file) return;
    file.text().then(importSave);
  });
}

function updateMenuDynamic() {
  if (!MENU.open) return;
  const s = $('#menu-stats');
  if (s) s.innerHTML = statsHtml();
  const sv = document.querySelector('[data-dyn="saved"]');
  if (sv) {
    const ago = Math.max(0, Math.round((Date.now() - (S.last || Date.now())) / 1000));
    sv.textContent = `Wird automatisch alle 5 Sekunden gespeichert · zuletzt vor ${ago} s`;
  }
}

function saveText() { save(); return JSON.stringify(S); }

function exportSave() {
  const txt = saveText();
  const done = () => { MENU.msg = 'Spielstand in die Zwischenablage kopiert. Du kannst ihn z. B. in einer Notiz ablegen.'; renderMenu(); };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(done, () => { MENU.msg = 'Kopieren hat nicht geklappt – nutze „Als Datei sichern“.'; renderMenu(); });
  } else { MENU.msg = 'Kopieren wird hier nicht unterstützt – nutze „Als Datei sichern“.'; renderMenu(); }
}

function shareSave() {
  const txt = saveText();
  const d = new Date();
  const name = `feldweg-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const file = typeof File !== 'undefined' ? new File([txt], name, { type: 'application/json' }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file], title: 'Feldweg Spielstand' }).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function importSave(txt) {
  let d = null;
  try { d = JSON.parse(String(txt).trim()); } catch (e) { d = null; }
  const ok = d && (d.v === 3 || d.v === 4) && Array.isArray(d.fields) && d.fields.length === FIELDS.length && Array.isArray(d.vehicles) && typeof d.money === 'number';
  if (!ok) { MENU.msg = 'Das ist kein gültiger Feldweg-Spielstand.'; renderMenu(); return; }
  if (!confirm('Den aktuellen Spielstand durch den geladenen ersetzen?')) return;
  d.last = Date.now();
  window.__resetting = true;
  localStorage.setItem(SAVE_KEY, JSON.stringify(d));
  location.reload();
}

// ---------- Entwicklermenü ----------
function setDev(on) {
  DEV.on = on;
  localStorage.setItem(DEV_KEY, on ? '1' : '0');
  if (!on) { DEV.open = false; DEV.paths = false; $('#dev').classList.add('hidden'); if (UI.speed > 3) UI.speed = 1; }
  $('#devBtn').classList.toggle('hidden', !on);
}

function openDev() { DEV.open = true; $('#dev').classList.remove('hidden'); renderDev(); }
function closeDev() { DEV.open = false; $('#dev').classList.add('hidden'); }

function renderDev() {
  if (!DEV.open) return;
  const b = (act, label, on) => `<button class="chip ${on ? 'on' : ''}" data-act="${act}">${label}</button>`;
  let h = `<div class="sheet-head"><div class="title">Entwickler</div><button class="x" data-act="devClose" aria-label="Schließen">×</button></div>`;
  h += `<div class="dev-row"><span>Geld</span><div class="chips">
    ${b('devMoney" data-v="1000', '+1.000')}${b('devMoney" data-v="10000', '+10.000')}${b('devMoney" data-v="100000', '+100.000')}${b('devMoney" data-v="0', '= 0')}</div></div>`;
  h += `<div class="dev-row"><span>Tempo</span><div class="chips">
    ${[1, 3, 10, 30].map((s) => b(`devSpeed" data-v="${s}`, `${s}×`, UI.speed === s)).join('')}</div></div>`;
  h += `<div class="dev-row"><span>Zeit</span><div class="chips">
    ${b('devSkip" data-v="60', '+1 Std.')}${b('devSkip" data-v="360', '+6 Std.')}${b('devClock" data-v="12', 'Mittag')}${b('devClock" data-v="0', 'Nacht')}</div></div>`;
  h += `<div class="dev-row"><span>Wetter</span><div class="chips">
    ${Object.keys(WEATHER).map((w) => b(`devWeather" data-v="${w}`, WEATHER[w].name, S.weather === w)).join('')}</div></div>`;
  h += `<div class="dev-row"><span>Felder</span><div class="chips">
    ${b('devBuyAll', 'Alle kaufen')}${b('devRipe', 'Alle erntereif')}${b('devStubble', 'Alle Stoppel')}${b('devHome', 'Alle Fahrzeuge heim')}</div></div>`;
  h += `<div class="dev-row"><span>Hof</span><div class="chips">
    ${b('devTools', 'Großer Fuhrpark')}${b('devDriver', '+1 Fahrer')}${b('devTractor', '+1 Traktor')}${b('devCrops', 'Früchte frei')}</div></div>`;
  h += `<div class="dev-row"><span>Anzeige</span><div class="chips">${b('devPaths', 'Fahrwege zeigen', DEV.paths)}</div></div>`;
  h += `<pre class="dev-info" data-dyn="devinfo"></pre>`;
  $('#dev-body').innerHTML = h;
  updateDevDynamic();
}

function updateDevDynamic() {
  const el = document.querySelector('[data-dyn="devinfo"]');
  if (!el) return;
  const lines = [`${DEV.fps} fps · Tempo ${UI.speed}× · Wetterwechsel in ${Math.round(S.wT)} s`];
  for (const v of S.vehicles) {
    const name = v.type === 'combine' ? 'Drescher' : `Traktor ${v.id}`;
    const tasks = v.tasks.map((t) => t.t + (t.dest ? ':' + t.dest.k : '')).slice(0, 3).join(' › ') || 'frei';
    const load = v.load > 0 ? ` · ${fmtNum(v.load)} t` : '';
    lines.push(`${name}${v.tool ? ' + ' + TOOLS[v.tool].name : ''}: ${tasks}${load}`);
  }
  el.textContent = lines.join('\n');
}

function devHome() {
  S.queue = [];
  S.fields.forEach((fs) => { if (fs.job) { fs.job = null; fs._dirty = true; } });
  for (const v of S.vehicles) {
    Object.assign(v, { x: v.sx, y: PARK_Y, h: -Math.PI / 2, ax: v.sx, ay: PARK_Y + 40, loc: { k: 'spot' }, tool: null, imp: null, load: 0,
      busy: false, tasks: [], job: null, unloading: false, waitTank: false, ghost: 0, wait: 0, blocked: null, coupling: false });
  }
}

function devAction(act, btn) {
  const v = btn.dataset.v;
  switch (act) {
    case 'devMoney': if (+v === 0) S.money = 0; else S.money += +v; break;
    case 'devSpeed': UI.speed = +v; break;
    case 'devSkip': { const r = catchUp(+v); emit(`${+v / 60} Std. vorgespult${r.gained > 0 ? ` · +${fmtMoney(r.gained)}` : ''}`); break; }
    case 'devClock': {
      const day = Math.floor(S.time / DAY_LEN);
      let t = day * DAY_LEN + (+v / 24) * DAY_LEN;
      if (t < S.time) t += DAY_LEN;
      S.time = t;
      break;
    }
    case 'devWeather': S.weather = v; S.wT = 600; break;
    case 'devBuyAll': S.fields.forEach((fs) => { if (!fs.owned) { fs.owned = true; fs.s = 'stubble'; fs.swath = 0; fs._dirty = true; } }); break;
    case 'devRipe':
      S.fields.forEach((fs) => {
        if (!fs.owned || fs.job) return;
        if (fs.s !== 'sown') { fs.s = 'sown'; fs.crop = 'weizen'; fs.fert = false; }
        fs.growth = 1; fs.ripeNotified = true; fs._dirty = true;
      });
      break;
    case 'devStubble':
      S.fields.forEach((fs) => {
        if (!fs.owned || fs.job) return;
        Object.assign(fs, { s: 'stubble', crop: null, growth: 0, fert: false, swath: 25, bales: [], _dirty: true });
      });
      break;
    case 'devHome': devHome(); break;
    case 'devTools': {
      // von jeder Art das größte Modell dazu (soweit Platz ist)
      for (const k of IMPLEMENTS) addMachine(k, TOOLS[k].levels.length - 1);
      addVehicle('combine', TOOLS.combine.levels.length - 1);
      addVehicle('tractor', 0);
      break;
    }
    case 'devDriver': S.drivers++; break;
    case 'devTractor': addVehicle('tractor', 0); break;
    case 'devCrops': for (const c of CROP_ORDER) S.crops[c] = true; break;
    case 'devPaths': DEV.paths = !DEV.paths; break;
  }
  renderDev();
}

// Fahrwege einzeichnen (Weltkoordinaten)
function drawDevPaths(ctx) {
  if (!DEV.on || !DEV.paths) return;
  ctx.lineWidth = Math.max(0.6, 1.2 / R.cam.z);
  S.fields.forEach((fs, fi) => {
    const j = fs.job;
    if (!j) return;
    const g = jobGeom(fi, j.w, j.tr);
    const P = g.path;
    ctx.strokeStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath();
    P.pts.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.stroke();
    if (j.escort) {
      const f = FIELDS[fi];
      const a = c2w(f, ...g.L2c(j.escort.a, 0)), b = c2w(f, ...g.L2c(j.escort.a, g.B));
      ctx.strokeStyle = 'rgba(80,200,255,.8)';
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
  });
  const cols = ['#ff5a5a', '#ffd45a', '#7cff7c', '#7cc8ff', '#ff9cf0', '#ffffff'];
  S.vehicles.forEach((v, k) => {
    const t = v.tasks[0];
    if (!t || t.t !== 'goto' || !t.legs) return;
    ctx.strokeStyle = cols[k % cols.length];
    for (let i = t.li; i < t.legs.length; i++) {
      const leg = t.legs[i];
      ctx.setLineDash(leg.rev ? [3, 3] : []);
      ctx.beginPath();
      leg.pts.forEach((p, n) => (n ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.stroke();
    }
    ctx.setLineDash([]);
  });
}

function devFrame(dt) {
  DEV.frames++; DEV.fpsT += dt;
  if (DEV.fpsT >= 1) { DEV.fps = Math.round(DEV.frames / DEV.fpsT); DEV.frames = 0; DEV.fpsT = 0; }
}

// Klicks aus Menü und Entwicklermenü; true = behandelt
function menuAction(act, btn) {
  if (act.startsWith('dev') && act !== 'devToggle' && act !== 'devOpen' && act !== 'devClose') { devAction(act, btn); return true; }
  switch (act) {
    case 'menu': openMenu(); return true;
    case 'menuClose': closeMenu(); return true;
    case 'saveNow': save(); MENU.msg = 'Gespeichert.'; renderMenu(); return true;
    case 'exportSave': exportSave(); return true;
    case 'shareSave': shareSave(); return true;
    case 'importToggle': MENU.importOpen = !MENU.importOpen; MENU.msg = ''; renderMenu(); return true;
    case 'importText': importSave(($('#import-text') || {}).value || ''); return true;
    case 'devToggle': setDev(!DEV.on); renderMenu(); return true;
    case 'devOpen': closeMenu(); openDev(); return true;
    case 'devClose': closeDev(); return true;
  }
  return false;
}
