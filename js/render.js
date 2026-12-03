'use strict';
// ---------- Darstellung: Karte, Felder, Fahrzeuge, Wetter ----------

const R = {
  canvas: null, ctx: null, dpr: 1, W: 0, H: 0,
  cam: { x: 0, y: 0, z: 3 },     // z = Bildschirm-px (CSS) pro Welt-px
  bg: null,
  fieldCv: [], fieldImg: [], painted: [],
  particles: [], rain: [],
  selected: -1,
};

const DECOR = [
  { s: 'sown', crop: 'weizen', stage: 4 }, { s: 'sown', crop: 'gerste', stage: 2 },
  { s: 'cultivated' }, { s: 'sown', crop: 'raps', stage: 3 }, { s: 'sown', crop: 'gerste', stage: 4 },
  { s: 'stubble', swath: 0 }, { s: 'sown', crop: 'weizen', stage: 2 },
];

function initRender(canvas) {
  R.canvas = canvas;
  R.ctx = canvas.getContext('2d');
  R.bg = buildBackground();
  FIELDS.forEach((f, i) => {
    const c = document.createElement('canvas');
    c.width = f.w; c.height = f.h;
    R.fieldCv[i] = c;
    R.fieldImg[i] = c.getContext('2d').createImageData(f.w, f.h);
    R.painted[i] = null;
    S.fields[i]._dirty = true;
  });
  for (let i = 0; i < 90; i++) R.rain.push({ x: Math.random(), y: Math.random(), s: 0.6 + Math.random() * 0.6 });
  resize();
  window.addEventListener('resize', resize);
  // Start: Hof und erste Felder im Blick
  R.cam.z = Math.max(minZoom(), Math.min(4, R.W / (WORLD_W + 6)));
  centerOn(WORLD_W / 2, 150);
}

function resize() {
  R.dpr = Math.min(window.devicePixelRatio || 1, 3);
  R.W = window.innerWidth; R.H = window.innerHeight;
  R.canvas.width = Math.round(R.W * R.dpr);
  R.canvas.height = Math.round(R.H * R.dpr);
  R.canvas.style.width = R.W + 'px';
  R.canvas.style.height = R.H + 'px';
  clampCam();
}

const minZoom = () => Math.max(1, R.W / (WORLD_W + 6));
const maxZoom = () => 14;

function centerOn(wx, wy) {
  R.cam.x = wx - R.W / R.cam.z / 2;
  R.cam.y = wy - R.H / R.cam.z / 2;
  clampCam();
}

function clampCam() {
  const z = R.cam.z;
  const vw = R.W / z, vh = R.H / z;
  const m = 30;
  if (vw >= WORLD_W) R.cam.x = (WORLD_W - vw) / 2;
  else R.cam.x = Math.max(-m / z * 3, Math.min(WORLD_W - vw + m / z * 3, R.cam.x));
  if (vh >= WORLD_H) R.cam.y = (WORLD_H - vh) / 2;
  else R.cam.y = Math.max(-80 / z, Math.min(WORLD_H - vh + 260 / z, R.cam.y));
}

function screenToWorld(sx, sy) {
  return { x: R.cam.x + sx / R.cam.z, y: R.cam.y + sy / R.cam.z };
}

// ---------- Felder malen ----------
function paintFieldRows(i, y0, y1) {
  const f = FIELDS[i], fs = S.fields[i];
  const d = R.fieldImg[i].data;
  const base = fs.owned ? fieldDesc(fs) : DECOR[i % DECOR.length];
  const j = fs.owned && fs.job && fs.job.lanes ? fs.job : null;
  const target = j ? jobTargetDesc(fs) : null;
  let cur = null;
  if (j) cur = posAt(i, j, j.done);
  for (let ly = y0; ly < y1; ly++) {
    const lane = j ? Math.floor(ly / j.L) : 0;
    for (let lx = 0; lx < f.w; lx++) {
      let desc = base;
      if (j) {
        if (lane < cur.lane || j.done >= j.total) desc = target;
        else if (lane === cur.lane) {
          const covered = cur.goesLeft ? lx >= f.w - cur.s : lx < cur.s;
          if (covered) desc = target;
        }
      }
      const c = surfaceColor(desc, f.x + lx, f.y + ly, f);
      const k = (ly * f.w + lx) * 4;
      d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
    }
  }
}

function updateFieldCanvases() {
  FIELDS.forEach((f, i) => {
    const fs = S.fields[i];
    const j = fs.owned && fs.job && fs.job.lanes ? fs.job : null;
    let changed = false;
    if (fs._dirty) {
      fs._dirty = false;
      paintFieldRows(i, 0, f.h);
      R.painted[i] = j ? j.done : null;
      changed = true;
    } else if (j && R.painted[i] !== j.done) {
      const prev = R.painted[i] == null ? 0 : R.painted[i];
      const a = posAt(i, j, Math.min(prev, j.done)), b = posAt(i, j, j.done);
      paintFieldRows(i, Math.max(0, a.lane * j.L), Math.min(f.h, (b.lane + 1) * j.L));
      R.painted[i] = j.done;
      changed = true;
    } else if (!j && R.painted[i] != null) {
      R.painted[i] = null;
    }
    if (changed) R.fieldCv[i].getContext('2d').putImageData(R.fieldImg[i], 0, 0);
  });
}

// ---------- Zeichnen ----------
function darkness() {
  const h = hourOf(S.time);
  let a;
  if (h < 5 || h >= 21.5) a = 0.62;
  else if (h < 7) a = 0.62 * (1 - (h - 5) / 2);
  else if (h < 19.5) a = 0;
  else a = 0.62 * ((h - 19.5) / 2);
  return a;
}

function drawVehicle(ctx, v) {
  const rx = Math.round(v.x * 4) / 4, ry = Math.round(v.y * 4) / 4;
  ctx.save();
  ctx.translate(rx, ry);
  ctx.rotate(v.dir);
  if (v.type === 'combine') {
    const w = TOOLS.combine.levels[S.tools.combine - 1].w;
    const sp = combineSprite(w);
    ctx.drawImage(sp, -8, -Math.floor(sp.height / 2));
    // Korntank-Füllung
    const tank = TOOLS.combine.levels[S.tools.combine - 1].tank;
    if (v.load > 0) {
      const fill = Math.min(1, v.load / tank);
      ctx.fillStyle = '#e6c46a';
      ctx.fillRect(-6, -1, Math.max(1, Math.round(5 * fill)), 3);
    }
    if (v.unloading) {
      ctx.fillStyle = '#c23b2c';
      ctx.fillRect(-4, -12, 1, 8);
      ctx.fillStyle = '#e6c46a';
      ctx.fillRect(-5, -13, 3, 2);
    }
  } else {
    if (v.tool) {
      let ts;
      if (v.tool === 'trailer') ts = toolSprite('trailer', 0, v.load > 0.05);
      else if (v.tool === 'baler') ts = toolSprite('baler', 0);
      else if (v.tool === 'spreader') ts = toolSprite('spreader', 0);
      else ts = toolSprite(v.tool, TOOLS[v.tool].levels[S.tools[v.tool] - 1].w);
      ctx.drawImage(ts, -5 - ts.width, -Math.floor(ts.height / 2));
    }
    ctx.drawImage(tractorSprite(), -6, -3);
  }
  ctx.restore();
}

function spawnParticles(dt) {
  for (const v of S.vehicles) {
    const t = v.tasks[0];
    if (!t || t.t !== 'work') continue;
    const fs = S.fields[t.f];
    if (!fs.job) continue;
    const back = v.dir === 0 ? -1 : 1;
    const L = fs.job.L;
    let n = 0, col = '', life = 0.8;
    if (fs.job.kind === 'grubbern') { n = 6; col = '#a88a62'; }
    else if (fs.job.kind === 'duengen') { n = 10; col = '#f4f4f6'; life = 0.5; }
    else if (fs.job.kind === 'ernten') { n = 5; col = '#e8d49a'; }
    else if (fs.job.kind === 'saeen') { n = 2; col = '#8a6a48'; }
    if (S.weather === 'regen' && fs.job.kind !== 'duengen') n = Math.floor(n / 3);
    for (let i = 0; i < n * dt * 10; i++) {
      R.particles.push({
        x: v.x + back * (8 + Math.random() * 6), y: v.y + (Math.random() - 0.5) * L,
        vx: back * (2 + Math.random() * 4), vy: (Math.random() - 0.5) * 4, life, max: life, col,
      });
    }
  }
  for (const p of R.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  R.particles = R.particles.filter((p) => p.life > 0);
  if (R.particles.length > 600) R.particles.splice(0, R.particles.length - 600);
}

function drawLabel(ctx, text, x, y, size, color, bg, sans) {
  ctx.font = sans ? `600 ${size}px -apple-system, BlinkMacSystemFont, sans-serif` : `700 ${size}px Pixelify, ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (bg) {
    const w = ctx.measureText(text).width + size * 0.9;
    ctx.fillStyle = bg;
    ctx.fillRect(Math.round(x - w / 2), Math.round(y - size * 0.75), Math.round(w), Math.round(size * 1.5));
  }
  ctx.lineWidth = Math.max(2, size / 4);
  ctx.strokeStyle = 'rgba(30,22,16,0.9)';
  if (!bg) ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function fieldStatus(i) {
  const fs = S.fields[i];
  if (!fs.owned) return `Zu verkaufen · ${fmtMoney(FIELDS[i].price)}`;
  if (fs.job && fs.job.lanes && !fs.job.workDone) return `${JOBS[fs.job.kind].verb} ${Math.floor((fs.job.done / fs.job.total) * 100)} %`;
  if (fs.job) return 'Ernte wird abgefahren';
  const q = S.queue.find((x) => x.f === i);
  if (q) return `${JOBS[q.kind].name}: wartet`;
  if (fs.s === 'sown') return fs.growth >= 1 ? `${CROPS[fs.crop].name} erntereif` : `${CROPS[fs.crop].name} ${Math.floor(fs.growth * 100)} %`;
  if (fs.s === 'cultivated') return 'Bereit zum Säen';
  return fs.swath ? 'Stroh liegt' : 'Stoppelfeld';
}

let lastFrame = 0;
function draw(dt) {
  const { ctx, dpr } = R;
  updateFieldCanvases();
  spawnParticles(dt);

  const z = R.cam.z * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#4e6a32';
  ctx.fillRect(0, 0, R.canvas.width, R.canvas.height);

  const ox = Math.round(-R.cam.x * z), oy = Math.round(-R.cam.y * z);
  ctx.setTransform(z, 0, 0, z, ox, oy);
  ctx.drawImage(R.bg, 0, 0);
  FIELDS.forEach((f, i) => ctx.drawImage(R.fieldCv[i], f.x, f.y));

  // Strohballen
  const bale = baleSprite();
  S.fields.forEach((fs) => { for (const [x, y] of fs.bales) ctx.drawImage(bale, x - 2, y - 2); });

  // Nicht gekaufte Felder abdunkeln
  ctx.fillStyle = 'rgba(40,30,20,0.28)';
  FIELDS.forEach((f, i) => { if (!S.fields[i].owned) ctx.fillRect(f.x, f.y, f.w, f.h); });

  // Partikel
  for (const p of R.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.col;
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
  }
  ctx.globalAlpha = 1;

  // Fahrzeuge (Schatten, dann Fahrzeug)
  const vs = [...S.vehicles].sort((a, b) => a.y - b.y);
  for (const v of vs) {
    ctx.fillStyle = 'rgba(20,20,10,0.28)';
    ctx.fillRect(Math.round(v.x) - 5, Math.round(v.y) - 2, 12, 6);
  }
  for (const v of vs) drawVehicle(ctx, v);

  // Auswahl
  if (R.selected >= 0) {
    const f = FIELDS[R.selected];
    const t = (performance.now() / 120) | 0;
    ctx.fillStyle = '#ffd45a';
    for (let x = f.x - 1; x <= f.x + f.w; x++) {
      if ((x + t) % 4 < 2) { ctx.fillRect(x, f.y - 1, 1, 1); ctx.fillRect(x, f.y + f.h, 1, 1); }
    }
    for (let y = f.y - 1; y <= f.y + f.h; y++) {
      if ((y + t) % 4 < 2) { ctx.fillRect(f.x - 1, y, 1, 1); ctx.fillRect(f.x + f.w, y, 1, 1); }
    }
  }

  // Nacht + Scheinwerfer
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  let dark = darkness();
  if (S.weather === 'regen') dark += 0.12; else if (S.weather === 'wolken') dark += 0.05;
  if (dark > 0.01) {
    ctx.fillStyle = `rgba(16,22,52,${Math.min(0.72, dark)})`;
    ctx.fillRect(0, 0, R.canvas.width, R.canvas.height);
  }
  if (darkness() > 0.15) {
    ctx.setTransform(z, 0, 0, z, ox, oy);
    ctx.globalCompositeOperation = 'lighter';
    for (const v of S.vehicles) {
      if (!v.busy) continue;
      ctx.save();
      ctx.translate(v.x, v.y);
      ctx.rotate(v.dir);
      const g = ctx.createRadialGradient(6, 0, 1, 14, 0, 16);
      g.addColorStop(0, 'rgba(255,230,160,0.45)');
      g.addColorStop(1, 'rgba(255,230,160,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(5, 0); ctx.lineTo(28, -12); ctx.lineTo(28, 12); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,170,60,0.6)';
      ctx.fillRect(-7, -2, 1, 1); ctx.fillRect(-7, 1, 1, 1);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
    // Licht im Wohnhaus
    ctx.fillStyle = 'rgba(255,210,120,0.8)';
    ctx.fillRect(14, 27, 2, 1); ctx.fillRect(24, 27, 2, 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  // Regen
  if (S.weather === 'regen') {
    ctx.strokeStyle = 'rgba(190,210,235,0.45)';
    ctx.lineWidth = Math.max(1, dpr);
    ctx.beginPath();
    const W = R.canvas.width, H = R.canvas.height;
    for (const d of R.rain) {
      d.y += dt * 1.6 * d.s; d.x -= dt * 0.25 * d.s;
      if (d.y > 1) { d.y -= 1; d.x = Math.random(); }
      if (d.x < 0) d.x += 1;
      const x = d.x * W, y = d.y * H;
      ctx.moveTo(x, y); ctx.lineTo(x - 4 * dpr, y + 14 * dpr);
    }
    ctx.stroke();
  }

  // Feldnamen
  const fsz = Math.round(Math.max(12, Math.min(16, R.cam.z * 4)) * dpr);
  FIELDS.forEach((f, i) => {
    const cx = ((f.x + f.w / 2) - R.cam.x) * z, cy = ((f.y + f.h / 2) - R.cam.y) * z;
    if (cx < -200 || cy < -50 || cx > R.canvas.width + 200 || cy > R.canvas.height + 50) return;
    drawLabel(ctx, f.name, cx, cy - fsz * 0.7, fsz, '#fff4dc');
    drawLabel(ctx, fieldStatus(i), cx, cy + fsz * 0.75, Math.round(fsz * 0.8),
      S.fields[i].owned ? (S.fields[i].s === 'sown' && S.fields[i].growth >= 1 ? '#ffd45a' : '#e8dcc0') : '#d9c79a', null, true);
  });
}
