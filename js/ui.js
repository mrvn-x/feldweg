'use strict';
// ---------- Oberfläche ----------

const UI = { pickCrop: false, sheetKey: '', shopOpen: false, shopKey: '', speed: 1, follow: null };

// ---------- Fahrzeuge: Name und Tätigkeit ----------
function vehicleName(v) {
  const same = S.vehicles.filter((x) => x.type === v.type);
  const n = same.length > 1 ? ' ' + (same.indexOf(v) + 1) : '';
  if (v.type === 'combine') return 'Mähdrescher' + n;
  return `Traktor${n}${v.tool ? ' mit ' + TOOLS[v.tool].name : ''}`;
}
function vehicleDoing(v) {
  const t = v.tasks[0];
  if (!t) return 'steht auf dem Hof';
  const job = v.job != null ? S.fields[v.job].job : null;
  const isHauler = job && job.hauler === v.id;
  switch (t.t) {
    case 'work':
      if (v.unloading) return 'überlädt während der Fahrt';
      if (v.waitTank) return 'wartet auf den Abfahrer';
      return job ? { grubbern: 'grubbert', saeen: 'sät', duengen: 'düngt', ernten: 'erntet', pressen: 'presst Stroh' }[job.kind] : 'arbeitet';
    case 'goto': {
      const k = t.dest.k;
      if (k === 'spot') return v.loc && v.loc.k === 'slot' ? 'fährt zum Stellplatz' : 'fährt zurück zum Hof';
      if (k === 'slot') return v.tool ? 'stellt das Gerät ab' : `holt ${toolArticle(v)}`;
      if (k === 'silo') return 'fährt zum Silo';
      if (k === 'haul') return 'fährt zum Feldrand';
      if (k === 'ovl') return 'fährt zum Überladen an den Feldrand';
      return isHauler ? 'fährt zum Mähdrescher' : 'fährt zum Feld';
    }
    case 'escort': return v.load > 0 && S.vehicles.some((c) => c.unloading) ? 'wird beladen' : 'fährt neben den Mähdrescher';
    case 'haul': return 'wartet auf den Mähdrescher';
    case 'overload': return 'überlädt';
    case 'waitHauler': case 'waitEscort': return 'wartet auf den Abfahrer';
    case 'sell': return 'lädt am Silo ab';
    case 'hitch': return 'kuppelt an';
    case 'unhitch': return 'kuppelt ab';
    default: return 'ist unterwegs';
  }
}
const $ = (s) => document.querySelector(s);
function toolArticle(v) {
  const o = machineOf(v);
  if (!o) return 'das Gerät';
  return { grubber: 'den Grubber', seeder: 'die Sämaschine', spreader: 'den Düngerstreuer', baler: 'die Ballenpresse', trailer: 'den Anhänger' }[o.kind];
}

const WEATHER_ICON = { sonne: '☀', wolken: '☁', regen: '☂' };
const JOB_ICON = { grubbern: '⛏', saeen: '✦', duengen: '✧', ernten: '❦', pressen: '▣' };

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------- Kopfzeile ----------
function updateHud() {
  $('#money').innerHTML = `${Math.round(S.money).toLocaleString('de-DE')}<span class="eur"> €</span>`;
  const h = hourOf(S.time);
  const hh = String(Math.floor(h)).padStart(2, '0'), mm = String(Math.floor((h % 1) * 60 / 10) * 10).padStart(2, '0');
  $('#clock').textContent = `Tag ${dayOf(S.time)} · ${hh}:${mm}`;
  $('#weather').textContent = `${WEATHER_ICON[S.weather]} ${WEATHER[S.weather].name}`;
  $('#speed').textContent = `${UI.speed === 1 ? '▶' : '▶▶'} ${UI.speed}×`;
}

// ---------- Untere Karte ----------
function sheetModel() {
  const i = R.selected;
  if (i < 0) {
    const busy = S.vehicles.filter((v) => v.busy).length;
    return { k: 'none', busy, drivers: S.drivers, q: S.queue.length, inst: UI.installHint };
  }
  const fs = S.fields[i];
  const acts = fieldActions(i);
  const q = S.queue.find((x) => x.f === i);
  return {
    k: 'field', i, owned: fs.owned, s: fs.s, crop: fs.crop, ripe: fs.growth >= 1, fert: fs.fert, swath: !!fs.swath,
    acts, q: q ? q.kind + (q.wait || '') : null, job: fs.job ? fs.job.kind + !!fs.job.workDone : null,
    plan: fs.plan ? JSON.stringify(fs.plan) : null, pick: UI.pickCrop,
    afford: acts.map((a) => a === 'saeen' ? 1 : S.money >= jobCost(i, a)).join(),
    affordField: !fs.owned && S.money >= FIELDS[i].price,
    tools: IMPLEMENTS.map((k) => +hasKind(k)).join() + hasKind('combine'), crops: JSON.stringify(S.crops),
    follow: UI.follow, fv: fs.job ? [fs.job.veh, fs.job.hauler] : null,
  };
}

function renderSheet() {
  const m = sheetModel();
  const key = JSON.stringify(m);
  if (key === UI.sheetKey) { updateSheetDynamic(); return; }
  UI.sheetKey = key;
  const el = $('#sheet');
  if (m.k === 'none') {
    el.innerHTML = `
      <div class="sheet-row">
        <div class="hint">Tippe auf ein Feld, um Arbeiten zu beauftragen.</div>
      </div>
      ${UI.installHint ? `<div class="sheet-row install-row"><span>Als App installieren: unten auf <b>Teilen</b>, dann <b>„Zum Home-Bildschirm“</b>.</span><button class="x" data-act="installClose">×</button></div>` : ''}
      <div class="sheet-row">
        <div class="pill" data-dyn="crew"></div>
        <div class="btns">
          <button class="btn" data-act="followAny" aria-label="Fahrzeugen folgen">📷</button>
          <button class="btn gold" data-act="shop">Hof &amp; Fuhrpark</button>
        </div>
      </div>`;
    updateSheetDynamic();
    return;
  }
  const i = m.i, f = FIELDS[i], fs = S.fields[i];
  let html = `<div class="sheet-head">
      <div><div class="title">${esc(f.name)}</div><div class="sub">${fmtHa(f.ha)}</div></div>
      <button class="x" data-act="close" aria-label="Schließen">×</button>
    </div>`;

  if (!fs.owned) {
    html += `<div class="status">Dieses Feld gehört noch einem Nachbarn.</div>
      <button class="btn gold wide" data-act="buyField" ${m.affordField ? '' : 'disabled'}>Feld kaufen · ${fmtMoney(f.price)}</button>`;
    el.innerHTML = html;
    return;
  }

  html += `<div class="status" data-dyn="status"></div>
    <div class="bar"><div class="fill" data-dyn="bar"></div></div>
    <div class="detail" data-dyn="detail"></div>`;

  if (fs.job) {
    const ids = [fs.job.veh, fs.job.hauler].filter((x) => x != null);
    html += `<div class="chips">${ids.map((id) => {
      const v = vehById(id);
      if (!v) return '';
      const label = v.type === 'combine' ? 'Mähdrescher' : id === fs.job.hauler ? 'Abfahrer' : 'Traktor';
      return `<button class="chip ${UI.follow === id ? 'on' : ''}" data-act="follow" data-id="${id}">📷 ${label} folgen</button>`;
    }).join('')}</div>`;
  } else if (m.q) {
    html += `<div class="sheet-row"><button class="btn" data-act="cancel">Auftrag abbrechen</button></div>`;
  } else if (UI.pickCrop) {
    html += `<div class="label">Was soll gesät werden?</div><div class="grid">`;
    for (const c of CROP_ORDER) {
      const cr = CROPS[c];
      if (!S.crops[c]) continue;
      const cost = Math.round(cr.seed * f.ha);
      html += `<button class="btn crop" data-act="sow" data-crop="${c}" ${S.money >= cost ? '' : 'disabled'}>
        <b>${cr.name}</b><span>Saatgut ${fmtMoney(cost)}</span><span>~${fmtMoney(cr.yield * f.ha * cropPrice(c))}</span></button>`;
    }
    html += `</div><button class="btn small" data-act="unpick">Zurück</button>`;
  } else if (m.acts.length) {
    html += `<div class="grid">`;
    for (const a of m.acts) {
      const cost = a === 'saeen' ? 0 : jobCost(i, a);
      const tool = JOBS[a].tool;
      const missing = !hasKind(tool);
      html += `<button class="btn act" data-act="job" data-kind="${a}" ${missing || S.money < cost ? 'disabled' : ''}>
        <b>${JOB_ICON[a]} ${JOBS[a].name}</b>
        <span>${missing ? `${TOOLS[tool].name} fehlt` : cost ? fmtMoney(cost) : a === 'saeen' ? 'Frucht wählen' : 'kostenlos'}</span></button>`;
    }
    html += `</div>`;
  }

  // Feldplan
  const p = fs.plan;
  html += `<div class="plan">
    <div class="plan-head"><span>Feldplan <small>Fahrer arbeiten automatisch</small></span>
      <button class="toggle ${p ? 'on' : ''}" data-act="plan">${p ? 'An' : 'Aus'}</button></div>`;
  if (p) {
    html += `<div class="chips">`;
    for (const c of CROP_ORDER) if (S.crops[c]) html += `<button class="chip ${p.crop === c ? 'on' : ''}" data-act="planCrop" data-crop="${c}">${CROPS[c].name}</button>`;
    html += `</div><div class="chips">
      <button class="chip ${p.fert ? 'on' : ''}" data-act="planFert" ${hasKind('spreader') ? '' : 'disabled'}>Düngen</button>
      <button class="chip ${p.press ? 'on' : ''}" data-act="planPress" ${hasKind('baler') ? '' : 'disabled'}>Stroh pressen</button>
    </div>`;
  }
  html += `</div>`;
  el.innerHTML = html;
  updateSheetDynamic();
}

function updateSheetDynamic() {
  const crew = document.querySelector('[data-dyn="crew"]');
  if (crew) {
    const busy = S.vehicles.filter((v) => v.busy).length;
    const waiting = S.queue.length;
    crew.textContent = `Fahrer: ${busy}/${S.drivers} unterwegs${waiting ? ` · ${waiting} wartend` : ''}`;
  }
  const i = R.selected;
  if (i < 0) return;
  const fs = S.fields[i];
  const st = document.querySelector('[data-dyn="status"]');
  if (!st) return;
  const bar = document.querySelector('[data-dyn="bar"]');
  const det = document.querySelector('[data-dyn="detail"]');
  let status = '', frac = 0, detail = '';
  const q = S.queue.find((x) => x.f === i);
  if (fs.job && !fs.job.workDone) {
    const j = fs.job;
    frac = j.done / j.total;
    status = `${JOBS[j.kind].name}${j.kind === 'saeen' ? ` (${CROPS[j.crop].name})` : ''}: ${Math.floor(frac * 100)} %`;
    const v = S.vehicles.find((x) => x.id === j.veh);
    if (v) {
      detail = `${v.type === 'combine' ? 'Mähdrescher' : 'Traktor'} ${vehicleDoing(v)}`;
      if (v.type === 'combine') detail += ` · Korntank ${fmtT(v.load)} / ${fmtT(tankCap(v))}`;
      if (j.kind === 'ernten') detail += j.hauler != null ? ' · Abfahrer hilft' : ' · ohne Abfahrer';
      if (j.kind === 'ernten' && S.weather === 'regen') detail += ' · Regen bremst';
    }
  } else if (fs.job) {
    status = 'Ernte fertig – Abfahrer bringt den Rest zum Silo';
    frac = 1;
  } else if (q) {
    status = `${JOBS[q.kind].name} beauftragt`;
    detail = q.wait ? `Wartet: ${q.wait}` : 'Gleich geht’s los…';
  } else if (fs.s === 'sown') {
    frac = fs.growth;
    status = fs.growth >= 1 ? `${CROPS[fs.crop].name} ist erntereif!` : `${CROPS[fs.crop].name} wächst: ${Math.floor(fs.growth * 100)} %`;
    detail = (fs.fert ? 'Gedüngt (+30 % Ertrag)' : 'Ungedüngt') +
      ` · erwartet ~${fmtT(FIELDS[i].ha * CROPS[fs.crop].yield * (fs.fert ? FERT_BONUS : 1))} · ${fmtMoney(cropPrice(fs.crop))}/t`;
    if (S.weather === 'regen' && fs.growth < 1) detail += ' · Regen: wächst schneller';
  } else if (fs.s === 'cultivated') {
    status = 'Gegrubbert – bereit zum Säen';
  } else {
    status = fs.swath ? 'Abgeerntet – Stroh liegt auf dem Feld' : 'Stoppelfeld – muss gegrubbert werden';
    if (fs.swath && !hasKind('baler')) detail = 'Mit einer Ballenpresse kannst du das Stroh verkaufen.';
  }
  st.textContent = status;
  bar.style.width = Math.min(100, frac * 100) + '%';
  bar.parentElement.style.visibility = frac > 0 ? '' : 'hidden';
  det.textContent = detail;
}

// ---------- Hof & Fuhrpark ----------
const SHOP_KINDS = ['tractor', 'combine', 'trailer', 'grubber', 'seeder', 'spreader', 'baler'];
function shopName(kind, m) {
  if (kind === 'tractor') return 'Traktor';
  return `${TOOLS[kind].name} ${modelName(kind, m)}`;
}
function modelSpec(kind, m) {
  if (kind === 'tractor') return 'zieht Geräte und Anhänger';
  const L = TOOLS[kind].levels[m];
  if (kind === 'trailer') return `${L.cap} t Ladung`;
  if (kind === 'combine') return `${Math.round(L.w * M_PER_PX)} m Schneidwerk · Tank ${fmtT(L.tank)}`;
  if (kind === 'baler') return m ? 'presst flott Rundballen' : 'presst Rundballen';
  return `${Math.round(L.w * M_PER_PX)} m Arbeitsbreite`;
}

function renderShop() {
  if (!UI.shopOpen) return;
  const tab = UI.shopTab || 'own';
  const key = JSON.stringify([tab, S.drivers, S.crops, Math.floor(S.money / 100),
    S.vehicles.map((v) => [v.id, v.m, v.busy]), S.machines.map((o) => [o.id, o.m, machineBusy(o)]), CROP_ORDER.map((c) => S.prices[c].toFixed(2))]);
  if (key === UI.shopKey) return;
  UI.shopKey = key;
  const busy = S.vehicles.filter((v) => v.busy).length;
  let h = `<div class="sheet-head"><div class="title">Hof &amp; Fuhrpark</div><button class="x" data-act="shopClose">×</button></div>`;
  h += `<div class="chips tabs">${[['own', 'Mein Fuhrpark'], ['buy', 'Händler'], ['crops', 'Früchte']].map(([t, n]) =>
    `<button class="chip ${tab === t ? 'on' : ''}" data-act="shopTab" data-tab="${t}">${n}</button>`).join('')}</div>`;

  if (tab === 'own') {
    h += `<div class="sec">Personal</div>`;
    const dc = driverPrice(S.drivers);
    h += row(imgIcon('driver'), 'Fahrer', `${S.drivers} angestellt · ${busy} unterwegs`, `Einstellen · ${fmtMoney(dc)}`, 'hire', S.money >= dc);
    h += `<div class="sec">Fahrzeuge &amp; Geräte <small>Verkauf: ${Math.round(SELL_SHARE * 100)} % des Preises</small></div>`;
    for (const kind of SHOP_KINDS) {
      const items = kind === 'tractor' || kind === 'combine' ? S.vehicles.filter((v) => v.type === kind) : S.machines.filter((o) => o.kind === kind);
      const isVeh = kind === 'tractor' || kind === 'combine';
      for (const it of items) {
        const si = sellInfo(isVeh, it.id);
        const state = isVeh ? (it.busy ? vehicleDoing(it) : 'auf dem Hof') : machineBusy(it) ? 'im Einsatz' : 'auf dem Hof';
        h += row(imgIcon(kind, it.m), shopName(kind, it.m || 0), `${modelSpec(kind, it.m || 0)} · ${state}`,
          si.why ? (si.why === 'im Einsatz' ? 'Im Einsatz' : 'Wird gebraucht') : `Verkaufen · ${fmtMoney(si.value)}`,
          'sell', !si.why, `data-veh="${isVeh ? 1 : 0}" data-id="${it.id}"`, 'sell');
      }
    }
  } else if (tab === 'buy') {
    for (const kind of SHOP_KINDS) {
      const n = countKind(kind);
      h += `<div class="sec">${kind === 'tractor' ? 'Traktor' : TOOLS[kind].name} <small>${n ? n + ' vorhanden' : 'keiner vorhanden'}</small></div>`;
      const models = kind === 'tractor' ? [0] : TOOLS[kind].levels.map((_, m) => m);
      for (const m of models) {
        const c = machinePrice(kind, m), room = canPlace(kind, m);
        h += row(imgIcon(kind, m), shopName(kind, m), modelSpec(kind, m), room ? `Kaufen · ${fmtMoney(c)}` : 'Kein Platz am Hof',
          'buy', room && S.money >= c, `data-kind="${kind}" data-m="${m}"`);
      }
    }
  } else {
    h += `<div class="sec">Früchte &amp; Marktpreise</div>`;
    for (const c of CROP_ORDER) {
      const cr = CROPS[c];
      const pr = `${fmtMoney(cropPrice(c))}/t · ${cr.yield} t/ha · ${Math.round(cr.grow / DAY_LEN * 24)} Std. Wachstum`;
      if (S.crops[c]) h += row(imgIcon('crop'), cr.name, pr, null);
      else h += row(imgIcon('lock'), cr.name, pr, `Freischalten · ${fmtMoney(cr.unlock)}`, 'unlock', S.money >= cr.unlock, `data-crop="${c}"`);
    }
  }
  $('#shop-body').innerHTML = h;
}

function imgIcon(k, m = 0) { return `<img src="${vehicleIcon(k, m)}" alt="">`; }
function toolIcon(k) { return { grubber: '⛏', seeder: '✦', spreader: '✧', combine: '❦', baler: '▣', trailer: '▭' }[k]; }

function row(icon, name, desc, btn, act, ok, extra = '', cls = 'gold') {
  return `<div class="row"><div class="ic">${icon}</div><div class="mid"><b>${esc(name)}</b><span>${esc(desc)}</span></div>
    ${btn ? `<button class="btn ${ok ? cls : ''}" ${act ? `data-act="${act}"` : ''} ${extra} ${ok ? '' : 'disabled'}>${esc(btn)}</button>` : ''}</div>`;
}

// ---------- Meldungen ----------
function showToasts() {
  while (events.length) {
    const e = events.shift();
    const t = document.createElement('div');
    t.className = 'toast ' + e.kind;
    t.textContent = e.text;
    const box = $('#toasts');
    box.appendChild(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 3200);
    setTimeout(() => t.remove(), 3700);
  }
}

function showWelcome(res) {
  if (res.sec < 30) return;
  const h = Math.floor(res.sec / 3600), m = Math.floor((res.sec % 3600) / 60);
  const dur = h ? `${h} Std. ${m} Min.` : `${m} Min.`;
  $('#welcome-text').innerHTML = res.gained > 0
    ? `Du warst ${dur} weg. Deine Fahrer haben weitergearbeitet und <b>${fmtMoney(res.gained)}</b> verdient.`
    : `Du warst ${dur} weg. Die Pflanzen sind weitergewachsen.<br><small>Tipp: Mit einem Feldplan arbeiten deine Fahrer auch, wenn du nicht da bist.</small>`;
  $('#welcome').classList.remove('hidden');
}

// ---------- Klicks ----------
function onAction(btn) {
  const act = btn.dataset.act;
  const i = R.selected;
  if (menuAction(act, btn)) { UI.sheetKey = ''; UI.shopKey = ''; renderSheet(); renderShop(); updateHud(); return; }
  switch (act) {
    case 'close': R.selected = -1; UI.pickCrop = false; break;
    case 'job':
      if (btn.dataset.kind === 'saeen') UI.pickCrop = true;
      else enqueue(i, btn.dataset.kind);
      break;
    case 'sow': enqueue(i, 'saeen', btn.dataset.crop); UI.pickCrop = false; break;
    case 'unpick': UI.pickCrop = false; break;
    case 'cancel': cancelQueued(i); break;
    case 'buyField': buyField(i); break;
    case 'plan': {
      const fs = S.fields[i];
      fs.plan = fs.plan ? null : { crop: fs.crop && S.crops[fs.crop] ? fs.crop : 'weizen', fert: hasKind('spreader'), press: hasKind('baler') };
      break;
    }
    case 'planCrop': S.fields[i].plan.crop = btn.dataset.crop; break;
    case 'planFert': S.fields[i].plan.fert = !S.fields[i].plan.fert; break;
    case 'planPress': S.fields[i].plan.press = !S.fields[i].plan.press; break;
    case 'shop': UI.shopOpen = true; UI.shopKey = ''; $('#shop').classList.remove('hidden'); renderShop(); break;
    case 'shopClose': UI.shopOpen = false; $('#shop').classList.add('hidden'); break;
    case 'hire': hireDriver(); break;
    case 'buy': buyMachine(btn.dataset.kind, +btn.dataset.m); break;
    case 'sell': {
      const si = sellInfo(btn.dataset.veh === '1', +btn.dataset.id);
      if (si && !si.why && confirm(`${shopName(si.kind, si.it.m)} für ${fmtMoney(si.value)} verkaufen?`)) sellMachine(btn.dataset.veh === '1', +btn.dataset.id);
      break;
    }
    case 'shopTab': UI.shopTab = btn.dataset.tab; UI.shopKey = ''; break;
    case 'unlock': unlockCrop(btn.dataset.crop); break;
    case 'speed': {
      const steps = DEV.on ? [1, 3, 10, 30] : [1, 3];
      UI.speed = steps[(steps.indexOf(UI.speed) + 1) % steps.length];
      if (DEV.open) renderDev();
      break;
    }
    case 'follow': startFollow(+btn.dataset.id); break;
    case 'followAny': {
      const v = S.vehicles.find((x) => x.busy) || S.vehicles[0];
      if (v) startFollow(v.id);
      break;
    }
    case 'followNext': case 'followPrev': {
      // besetzte Fahrzeuge reihum, sonst alle
      const busy = S.vehicles.filter((x) => x.busy);
      const pool = busy.length ? busy : S.vehicles;
      const k = pool.findIndex((x) => x.id === UI.follow);
      const next = pool[k < 0 ? 0 : (k + (act === 'followNext' ? 1 : -1) + pool.length) % pool.length];
      if (next) startFollow(next.id);
      break;
    }
    case 'followStop': stopFollow(); break;
    case 'welcomeOk': $('#welcome').classList.add('hidden'); break;
    case 'installClose': S.hideInstall = true; UI.installHint = false; break;
    case 'reset':
      if (confirm('Wirklich den ganzen Spielstand löschen und neu anfangen?')) {
        window.__resetting = true;
        localStorage.removeItem(SAVE_KEY);
        location.reload();
      }
      return;
  }
  UI.sheetKey = ''; UI.shopKey = '';
  renderSheet(); renderShop(); updateHud();
}

function initUI() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && !b.disabled) onAction(b);
  });
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  UI.installHint = isIOS && !standalone && !S.hideInstall;
}

// ---------- Kamera folgt einem Fahrzeug ----------
function startFollow(id) {
  if (UI.follow == null && R.cam.z < 2.2) UI.followZoom = 2.2;
  UI.follow = id;
  document.body.classList.add('following');
  $('#follow').classList.remove('hidden');
  updateFollowBar();
}
function stopFollow() {
  if (UI.follow == null) return;
  UI.follow = null; UI.followZoom = 0;
  document.body.classList.remove('following');
  $('#follow').classList.add('hidden');
  UI.sheetKey = '';
}
function updateFollowBar() {
  if (UI.follow == null) return;
  const v = vehById(UI.follow);
  if (!v) { stopFollow(); return; }
  const where = v.job != null ? ` · ${FIELDS[v.job].name}` : '';
  document.querySelector('[data-dyn="fname"]').textContent = vehicleName(v);
  document.querySelector('[data-dyn="fact"]').textContent = vehicleDoing(v) + where + (v.load > 0.05 ? ` · ${fmtT(v.load)}` : '');
}
// Kamera weich nachführen; Fahrzeug in die Mitte des freien Bereichs zwischen Kopfzeile und unterer Karte
function followStep(dt) {
  if (UI.follow == null || !R.W) return;
  const v = vehById(UI.follow);
  if (!v) { stopFollow(); return; }
  if (UI.followZoom) {
    const k = 1 - Math.exp(-dt * 4);
    R.cam.z += (UI.followZoom - R.cam.z) * k;
    if (Math.abs(UI.followZoom - R.cam.z) < 0.01) { R.cam.z = UI.followZoom; UI.followZoom = 0; }
  }
  const z = R.cam.z;
  const bar = $('#follow').getBoundingClientRect();
  const sy = (Math.max(hudBottom(), bar.bottom + 6) + sheetTop()) / 2;
  const tx = v.x - R.W / z / 2, ty = v.y - sy / z;
  const k = 1 - Math.exp(-dt * 7);
  R.cam.x += (tx - R.cam.x) * k;
  R.cam.y += (ty - R.cam.y) * k;
  clampCam();
}
