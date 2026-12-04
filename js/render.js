'use strict';
// ---------- Darstellung: Karte, Felder, Fahrzeuge, Wetter ----------

const R = {
  canvas: null, ctx: null, dpr: 1, W: 0, H: 0,
  cam: { x: 0, y: 0, z: 1 },     // z = Bildschirm-px (CSS) pro Welt-px
  bg: null,
  fieldCv: [], fieldImg: [], painted: [], pinfo: [],
  particles: [], rain: [],
  selected: -1,
};

const DECOR = [
  { s: 'sown', crop: 'weizen', stage: 4 }, { s: 'sown', crop: 'gerste', stage: 2 },
  { s: 'cultivated' }, { s: 'sown', crop: 'raps', stage: 3 }, { s: 'sown', crop: 'gerste', stage: 4 },
  { s: 'stubble', swath: 0 }, { s: 'sown', crop: 'weizen', stage: 2 },
  { s: 'sown', crop: 'raps', stage: 4 }, { s: 'sown', crop: 'gerste', stage: 1 },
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
  window.addEventListener('orientationchange', () => setTimeout(resize, 300));
  if (window.ResizeObserver) new ResizeObserver(() => resize()).observe(canvas);
  // Start: Hof und erste Felder im Blick
  R.cam.z = Math.max(minZoom(), R.W / 760);
  R.cam.x = 175;
  R.cam.y = YARD.y - 10 - hudBottom() / R.cam.z;
  clampCam();
}

// Größe kommt aus dem Layout (CSS: position fixed, inset 0) – keine eigenen Höhenberechnungen
function resize() {
  const r = R.canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  if (w === R.W && h === R.H && dpr === R.dpr) return;
  R.W = w; R.H = h; R.dpr = dpr;
  R.canvas.width = Math.round(w * dpr);
  R.canvas.height = Math.round(h * dpr);
  clampCam();
}

const minZoom = () => R.W / WORLD_W;
const maxZoom = () => 8;
const hudBottom = () => { const e = document.getElementById('hud'); return e ? e.getBoundingClientRect().bottom + 6 : 70; };
const sheetTop = () => { const e = document.getElementById('sheet'); return e ? e.getBoundingClientRect().top - 6 : R.H - 120; };

function centerOn(wx, wy) {
  R.cam.x = wx - R.W / R.cam.z / 2;
  R.cam.y = wy - R.H / R.cam.z / 2;
  clampCam();
}

// Kamera begrenzen: Die Weltkante darf bis an die Kopfzeile bzw. die untere Karte heran.
function clampCam() {
  if (!R.W) return;
  const z = R.cam.z;
  const vw = R.W / z;
  if (vw >= WORLD_W) R.cam.x = (WORLD_W - vw) / 2;
  else R.cam.x = Math.max(0, Math.min(WORLD_W - vw, R.cam.x));
  const top = hudBottom(), bottom = sheetTop();
  const minY = -top / z;
  const maxY = WORLD_H - bottom / z;
  if (maxY < minY) R.cam.y = (minY + maxY) / 2;
  else R.cam.y = Math.max(minY, Math.min(maxY, R.cam.y));
}

function screenToWorld(sx, sy) {
  return { x: R.cam.x + sx / R.cam.z, y: R.cam.y + sy / R.cam.z };
}

// ---------- Felder malen ----------
// Rechteck in Feld-Pixeln (lx, ly) mit einer Oberfläche füllen
// Vieleck-Felder: je Pixel Feldkoordinaten, Randabstand und ob innen (einmal berechnet)
function polyInfo(i) {
  if (R.pinfo[i]) return R.pinfo[i];
  const f = FIELDS[i], N = f.w * f.h;
  const pi = { u: new Int16Array(N), v: new Int16Array(N), de: new Int16Array(N), in: new Uint8Array(N) };
  for (let ly = 0; ly < f.h; ly++) for (let lx = 0; lx < f.w; lx++) {
    const x = f.x + lx + 0.5, y = f.y + ly + 0.5, k = ly * f.w + lx;
    if (!inPoly(f.poly, x, y)) continue;
    const [u, v] = w2c(f, x, y);
    pi.in[k] = 1; pi.u[k] = Math.floor(u); pi.v[k] = Math.floor(v); pi.de[k] = Math.floor(polyDist(f.poly, x, y));
  }
  return (R.pinfo[i] = pi);
}
function paintLocal(i, desc, lx0, ly0, lx1, ly1, test) {
  const f = FIELDS[i];
  const d = R.fieldImg[i].data;
  lx0 = Math.max(0, Math.floor(lx0)); ly0 = Math.max(0, Math.floor(ly0));
  lx1 = Math.min(f.w, Math.ceil(lx1)); ly1 = Math.min(f.h, Math.ceil(ly1));
  if (f.poly) {
    const pi = polyInfo(i);
    for (let ly = ly0; ly < ly1; ly++) {
      for (let lx = lx0; lx < lx1; lx++) {
        const k = ly * f.w + lx, q = k * 4;
        if (!pi.in[k]) { d[q + 3] = 0; continue; }
        if (test && !test(pi.u[k] + 0.5, pi.v[k] + 0.5)) continue;
        const c = surfaceColor(desc, f.x + lx, f.y + ly, f, pi.u[k], pi.v[k], pi.de[k]);
        d[q] = c[0]; d[q + 1] = c[1]; d[q + 2] = c[2]; d[q + 3] = 255;
      }
    }
    return;
  }
  for (let ly = ly0; ly < ly1; ly++) {
    for (let lx = lx0; lx < lx1; lx++) {
      const u = f.left ? f.w - 1 - lx : lx;
      const c = surfaceColor(desc, f.x + lx, f.y + ly, f, u, ly);
      const k = (ly * f.w + lx) * 4;
      d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
    }
  }
}
// Rechteck in Feldkoordinaten (u, v) → Feld-Pixel
function paintCanon(i, desc, u0, u1, v0, v1) {
  const f = FIELDS[i];
  if (u1 <= u0 || v1 <= v0) return;
  if (f.left) paintLocal(i, desc, f.w - u1, v0, f.w - u0, v1);
  else paintLocal(i, desc, u0, v0, u1, v1);
}
// bearbeiteter Teil einer Bahn bis Strecke dp: [Anfang, Ende) entlang der Achse
function segSpan(s, dp) {
  const fr = Math.max(0, Math.min(1, (dp - s.d0) / (s.d1 - s.d0 || 1)));
  const L = s.q ? s.len : s.ax === 'v' ? s.v1 - s.v0 : s.u1 - s.u0;
  return fr * L;
}
function paintSegStrip(i, s, desc, l0, l1) {
  if (l1 <= l0) return;
  if (s.q) {
    // schräger Streifen: Ecken in Weltkoordinaten → Pixelbereich, dann je Pixel in Feldkoordinaten prüfen
    const f = FIELDS[i], [ox, oy] = s.o, [tx, ty] = s.t, [nx, ny] = s.n;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [a, b] of [[l0, 0], [l1, 0], [l0, s.wid], [l1, s.wid]]) {
      const [x, y] = c2w(f, ox + tx * a + nx * b, oy + ty * a + ny * b);
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    paintLocal(i, desc, x0 - f.x - 1, y0 - f.y - 1, x1 - f.x + 1, y1 - f.y + 1, (u, v) => {
      const du = u - ox, dv = v - oy;
      const a = du * tx + dv * ty, b = du * nx + dv * ny;
      return a >= l0 && a < l1 && b >= 0 && b <= s.wid;
    });
    return;
  }
  if (s.ax === 'v') {
    if (s.dir > 0) paintCanon(i, desc, s.u0, s.u1, s.v0 + l0, s.v0 + l1);
    else paintCanon(i, desc, s.u0, s.u1, s.v1 - l1, s.v1 - l0);
  } else if (s.dir > 0) paintCanon(i, desc, s.u0 + l0, s.u0 + l1, s.v0, s.v1);
  else paintCanon(i, desc, s.u1 - l1, s.u1 - l0, s.v0, s.v1);
}

function jobPaintDist(j) { return j.done + PAINT_OFF[j.kind]; }

function updateFieldCanvases() {
  FIELDS.forEach((f, i) => {
    const fs = S.fields[i];
    const j = fs.owned && fs.job && !fs.job.workDone ? fs.job : null;
    let changed = false;
    if (fs._dirty) {
      fs._dirty = false;
      const base = fs.owned ? fieldDesc(fs) : DECOR[i % DECOR.length];
      paintLocal(i, base, 0, 0, f.w, f.h);
      if (j) {
        const g = jobGeom(i, j.w, j.tr), dp = jobPaintDist(j), t = jobTargetDesc(fs);
        for (const s of g.segs) if (dp > s.d0) paintSegStrip(i, s, t, 0, segSpan(s, dp));
        R.painted[i] = dp;
      } else R.painted[i] = null;
      changed = true;
    } else if (j) {
      const dp = jobPaintDist(j);
      const prev = R.painted[i] == null ? -1e9 : R.painted[i];
      if (dp !== prev) {
        const g = jobGeom(i, j.w, j.tr), t = jobTargetDesc(fs);
        for (const s of g.segs) {
          if (dp <= s.d0 || prev >= s.d1) continue;
          paintSegStrip(i, s, t, Math.max(0, segSpan(s, prev) - 1), segSpan(s, dp));
        }
        R.painted[i] = dp;
        changed = true;
      }
    } else if (R.painted[i] != null) R.painted[i] = null;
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

// Sprite eines Geräts (o = Maschine), load = Füllstand 0..1 beim Anhänger
function machineSprite(o, load = 0) {
  if (o.kind === 'trailer') return toolSprite('trailer', 0, load, o.m + 1);
  if (o.kind === 'baler') return toolSprite('baler', 0);
  return toolSprite(o.kind, o.kind === 'spreader' ? 0 : TOOLS[o.kind].levels[o.m].w || 0);
}
function trailerSpriteFor(v) {
  const o = machineOf(v) || { kind: v.tool, m: 0 };
  return machineSprite(o, v.tool === 'trailer' ? v.load / (trailerCap(v) || 1) : 0);
}

// Liste der Zeichenteile eines Fahrzeugs: [sprite, x, y, winkel, ox, oy]
function vehicleParts(v) {
  const parts = [];
  const fr = Math.floor((v.odo || 0) / 3) % 2;
  if (v.type === 'combine') {
    const lv = TOOLS.combine.levels[v.m || 0];
    const sp = combineSprite(lv.w, fr);
    parts.push([sp, v.x, v.y, v.h, -23, -Math.floor(sp.height / 2), 'combine']);
    return parts;
  }
  if (v.tool && TRAILED[v.tool]) {
    const ts = trailerSpriteFor(v);
    parts.push([ts, v.ax, v.ay, trailerHeading(v), -ts.ax, -Math.floor(ts.height / 2)]);
  }
  if (v.tool && !TRAILED[v.tool]) {
    const ts = machineSprite(machineOf(v) || { kind: v.tool, m: 0 });
    parts.push([ts, v.x, v.y, v.h, -HITCH - ts.width, -Math.floor(ts.height / 2)]);
  }
  parts.push([tractorSprite(fr), v.x, v.y, v.h, -13, -7]);
  return parts;
}

function drawPart(ctx, p, shadow) {
  const [sp, x, y, a, ox, oy] = p;
  ctx.save();
  ctx.translate(Math.round(x * 2) / 2 + (shadow ? 2 : 0), Math.round(y * 2) / 2 + (shadow ? 3 : 0));
  ctx.rotate(a);
  ctx.drawImage(shadow ? shadowOf(sp) : sp, ox, oy);
  ctx.restore();
}

function drawCombineExtras(ctx, v) {
  const lv = TOOLS.combine.levels[v.m || 0];
  if (v.load <= 0) return;
  const sp = combineSprite(lv.w);
  const fill = Math.min(1, v.load / lv.tank);
  const tw = Math.max(1, Math.round(COMBINE_TANK.w * fill));
  ctx.save();
  ctx.translate(Math.round(v.x * 2) / 2, Math.round(v.y * 2) / 2);
  ctx.rotate(v.h);
  const x0 = -23 + COMBINE_TANK.x, y0 = -Math.floor(sp.height / 2) + sp.bodyOy + COMBINE_TANK.y;
  ctx.fillStyle = '#c49c42'; ctx.fillRect(x0, y0, tw, COMBINE_TANK.h);
  ctx.fillStyle = '#e0bc66'; ctx.fillRect(x0 + 1, y0 + 1, Math.max(0, tw - 2), COMBINE_TANK.h - 2);
  ctx.fillStyle = '#f0d88a'; ctx.fillRect(x0 + 2, y0 + 3, Math.max(0, tw - 5), 2);
  ctx.restore();
}

// Abtankrohr: vom Drescher zum Anhänger
function drawAuger(ctx, v) {
  if (!v.unloading || v.job == null) return;
  const j = S.fields[v.job].job;
  const h = j && vehById(j.hauler);
  if (!h) return;
  const tx = h.ax, ty = h.ay;
  const dx = tx - v.x, dy = ty - v.y, L = Math.hypot(dx, dy) || 1;
  const sx = v.x + (dx / L) * 7, sy = v.y + (dy / L) * 7;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#4a4e54'; ctx.lineWidth = 3.2;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(tx, ty); ctx.stroke();
  ctx.strokeStyle = '#a2a8b0'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(tx, ty); ctx.stroke();
  const t = performance.now() / 50;
  for (let k = 0; k < 10; k++) {
    ctx.fillStyle = k % 2 ? '#f0d88a' : '#d8b25a';
    ctx.fillRect(Math.round(tx - 2 + ((k * 3 + (t | 0)) % 5)), Math.round(ty - 2 + ((k * 5 + (t | 0)) % 5)), 1, 1);
  }
}

// abgestellte Geräte: wie hinter einem gedachten Traktor, der nach Süden schaut
function drawParkedTools(ctx) {
  for (const o of S.machines) {
    if (machineHitched(o)) continue;
    const P = slotPose(o);
    const ts = machineSprite(o);
    let part;
    if (TRAILED[o.kind]) {
      const lb = HITCH + TRAIL_LB[o.kind];
      part = [ts, P.x - Math.cos(P.h) * lb, P.y - Math.sin(P.h) * lb, P.h, -ts.ax, -Math.floor(ts.height / 2)];
    } else part = [ts, P.x, P.y, P.h, -HITCH - ts.width, -Math.floor(ts.height / 2)];
    ctx.globalAlpha = 0.3; drawPart(ctx, part, true); ctx.globalAlpha = 1;
    drawPart(ctx, part, false);
    // Stützfuß an der Deichsel
    if (TRAILED[o.kind]) { ctx.fillStyle = '#3a3c40'; ctx.fillRect(Math.round(P.x) - 1, SLOT_HITCH_Y - 2, 2, 2); }
  }
}

// Ankuppeln: kleiner Funke am Zugmaul
function drawCoupling(ctx, v) {
  if (!v.coupling) return;
  const hx = v.x - Math.cos(v.h) * HITCH, hy = v.y - Math.sin(v.h) * HITCH;
  const t = performance.now() / 120;
  ctx.fillStyle = Math.floor(t) % 2 ? '#ffe680' : '#ffffff';
  ctx.fillRect(Math.round(hx) - 1, Math.round(hy) - 1, 2, 2);
  ctx.strokeStyle = 'rgba(255,230,128,0.8)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(hx, hy, 3 + (t % 1) * 4, 0, Math.PI * 2); ctx.stroke();
}

function spawnParticles(dt) {
  for (const v of S.vehicles) {
    const t = v.tasks[0];
    if (!t || t.t !== 'work') continue;
    const fs = S.fields[t.f];
    if (!fs.job) continue;
    const kind = fs.job.kind;
    const bx = -Math.cos(v.h), by = -Math.sin(v.h), lx = -by, ly = bx;
    const W = fs.job.w;
    let n = 0, col = '', life = 0.8, back = 26, spread = W, vel = 6;
    if (kind === 'grubbern') { n = 9; col = '#a88a62'; back = 26; }
    else if (kind === 'duengen') { n = 14; col = '#f4f4f6'; life = 0.45; back = 20; spread = 8; vel = W * 0.9; }
    else if (kind === 'ernten') { n = 8; col = '#e8d49a'; back = 26; spread = 12; }
    else if (kind === 'saeen') { n = 3; col = '#8a6a48'; back = 30; }
    else if (kind === 'pressen') { n = 2; col = '#e0c47a'; back = 40; spread = 6; }
    if (S.weather === 'regen' && kind !== 'duengen') n = Math.floor(n / 3);
    for (let i = 0; i < n * dt * 16; i++) {
      const s = (Math.random() - 0.5);
      const p = { x: v.x + bx * (back + Math.random() * 6) + lx * s * spread, y: v.y + by * (back + Math.random() * 6) + ly * s * spread,
        vx: bx * (4 + Math.random() * 8), vy: by * (4 + Math.random() * 8), life, max: life, col };
      if (kind === 'duengen') { p.vx += lx * s * 2 * vel; p.vy += ly * s * 2 * vel; }
      R.particles.push(p);
    }
  }
  for (const p of R.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  R.particles = R.particles.filter((p) => p.life > 0);
  if (R.particles.length > 900) R.particles.splice(0, R.particles.length - 900);
}

const UI_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
function drawLabel(ctx, text, x, y, size, color, weight = 700) {
  ctx.font = `${weight} ${size}px ${UI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, size / 3.6);
  ctx.strokeStyle = 'rgba(28,22,16,0.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function fieldStatus(i) {
  const fs = S.fields[i];
  if (!fs.owned) return `Zu verkaufen · ${fmtMoney(FIELDS[i].price)}`;
  if (fs.job && !fs.job.workDone) return `${JOBS[fs.job.kind].verb} · ${Math.floor((fs.job.done / fs.job.total) * 100)} %`;
  if (fs.job) return 'Ernte wird abgefahren';
  const q = S.queue.find((x) => x.f === i);
  if (q) return `${JOBS[q.kind].name}: wartet`;
  if (fs.s === 'sown') return fs.growth >= 1 ? `${CROPS[fs.crop].name} erntereif` : `${CROPS[fs.crop].name} · ${Math.floor(fs.growth * 100)} %`;
  if (fs.s === 'cultivated') return 'Bereit zum Säen';
  return fs.swath ? 'Stroh liegt' : 'Stoppelfeld';
}

function draw(dt) {
  const { ctx, dpr } = R;
  updateFieldCanvases();
  spawnParticles(dt);

  const z = R.cam.z * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#1e2c18';
  ctx.fillRect(0, 0, R.canvas.width, R.canvas.height);

  const ox = Math.round(-R.cam.x * z), oy = Math.round(-R.cam.y * z);
  ctx.setTransform(z, 0, 0, z, ox, oy);
  // beim Herauszoomen weich skalieren (sonst flimmert es), beim Hineinzoomen scharfe Pixel
  ctx.imageSmoothingEnabled = z < 0.98;
  ctx.drawImage(R.bg, 0, 0);
  FIELDS.forEach((f, i) => ctx.drawImage(R.fieldCv[i], f.x, f.y));
  ctx.imageSmoothingEnabled = false;

  // Nicht gekaufte Felder abdunkeln
  ctx.fillStyle = 'rgba(40,30,20,0.26)';
  FIELDS.forEach((f, i) => {
    if (S.fields[i].owned) return;
    if (!f.poly) { ctx.fillRect(f.x, f.y, f.w, f.h); return; }
    ctx.beginPath();
    f.poly.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath(); ctx.fill();
  });

  // Strohballen
  const bale = baleSprite();
  ctx.globalAlpha = 0.3;
  S.fields.forEach((fs) => { for (const b of fs.bales) ctx.drawImage(shadowOf(bale), b[0] - 2, b[1] - 1); });
  ctx.globalAlpha = 1;
  S.fields.forEach((fs) => { for (const b of fs.bales) ctx.drawImage(bale, b[0] - 4, b[1] - 4); });

  drawParkedTools(ctx);

  // Partikel
  for (const p of R.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.col;
    ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
  }
  ctx.globalAlpha = 1;

  // Fahrzeuge: erst alle Schatten, dann nach y sortiert
  const vs = [...S.vehicles].sort((a, b) => a.y - b.y);
  const allParts = vs.map((v) => vehicleParts(v));
  ctx.globalAlpha = 0.32;
  for (const ps of allParts) for (const p of ps) drawPart(ctx, p, true);
  ctx.globalAlpha = 1;
  vs.forEach((v, k) => {
    for (const p of allParts[k]) drawPart(ctx, p, false);
    if (v.type === 'combine') drawCombineExtras(ctx, v);
  });
  for (const v of S.vehicles) { if (v.type === 'combine') drawAuger(ctx, v); else drawCoupling(ctx, v); }
  drawDevPaths(ctx);

  // Auswahl
  if (R.selected >= 0) {
    const f = FIELDS[R.selected];
    const t = ((performance.now() / 90) | 0) % 6000;
    ctx.fillStyle = '#ffd45a';
    const s = Math.max(1, Math.round(1.5 / R.cam.z));
    if (f.poly) {
      // Lauflicht entlang der Kanten, etwas außerhalb
      let ar = 0;
      f.poly.forEach(([x0, y0], k) => { const [x1, y1] = f.poly[(k + 1) % f.poly.length]; ar += x0 * y1 - x1 * y0; });
      const P = offsetPoly(f.poly, ar > 0 ? -s : s);
      let acc = 0;
      P.forEach((a, k) => {
        const b = P[(k + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let d = 0; d < L; d += s) {
          if ((((acc + d) / s | 0) - t) % 6 < 3 && (((acc + d) / s | 0) - t) % 6 >= 0) ctx.fillRect(Math.round(a[0] + (b[0] - a[0]) * d / L - s / 2), Math.round(a[1] + (b[1] - a[1]) * d / L - s / 2), s, s);
        }
        acc += L;
      });
    } else
    for (let x = f.x - s; x <= f.x + f.w; x += s) {
      if (((x / s | 0) + t) % 6 < 3) { ctx.fillRect(x, f.y - s, s, s); ctx.fillRect(x, f.y + f.h, s, s); }
    }
    for (let y = f.y - s; y <= f.y + f.h; y += s) {
      if (((y / s | 0) + t) % 6 < 3) { ctx.fillRect(f.x - s, y, s, s); ctx.fillRect(f.x + f.w, y, s, s); }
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
      ctx.rotate(v.h);
      const fx = v.type === 'combine' ? 24 : 12;
      const g = ctx.createRadialGradient(fx, 0, 2, fx + 24, 0, 60);
      g.addColorStop(0, 'rgba(255,230,160,0.5)');
      g.addColorStop(1, 'rgba(255,230,160,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(fx, -5); ctx.lineTo(fx + 80, -36); ctx.lineTo(fx + 80, 36); ctx.lineTo(fx, 5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,150,50,0.8)';
      ctx.fillRect(-13, -6, 1, 2); ctx.fillRect(-13, 4, 1, 2);
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
    // Licht in den Fenstern
    ctx.fillStyle = 'rgba(255,214,130,0.85)';
    ctx.fillRect(207, 160, 8, 6); ctx.fillRect(246, 160, 8, 6);
    ctx.fillStyle = 'rgba(255,214,130,0.2)'; ctx.fillRect(200, 154, 60, 20);
    ctx.fillStyle = 'rgba(255,200,100,0.9)'; ctx.fillRect(CHAPEL.x + 32, CHAPEL.y + 51, 2, 2);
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
  const fsz = Math.round(Math.max(13, Math.min(18, 11 + R.cam.z * 4)) * dpr);
  FIELDS.forEach((f, i) => {
    const cx = (f.cx - R.cam.x) * z, cy = (f.cy - R.cam.y) * z;
    if (cx < -200 * dpr || cy < -50 * dpr || cx > R.canvas.width + 200 * dpr || cy > R.canvas.height + 50 * dpr) return;
    const fs = S.fields[i];
    drawLabel(ctx, f.name, cx, cy - fsz * 0.62, fsz, '#fff6e2', 700);
    drawLabel(ctx, fieldStatus(i), cx, cy + fsz * 0.68, Math.round(fsz * 0.8),
      fs.owned ? (fs.s === 'sown' && fs.growth >= 1 ? '#ffd45a' : '#eee2c6') : '#e0cc9c', 600);
  });
}
