'use strict';
// ---------- Pixel-Art: Landschaft, Felder, Fahrzeuge ----------

function hash(x, y, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function smoothNoise(x, y, sc, s = 0) {
  const fx = x / sc, fy = y / sc;
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = hash(x0, y0, s), b = hash(x0 + 1, y0, s), c = hash(x0, y0 + 1, s), d = hash(x0 + 1, y0 + 1, s);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// ---------- Hintergrund ----------
const CREEK = [[-6, 150], [20, 157], [45, 151], [72, 160], [100, 155], [122, 168], [146, 186], [175, 191], [205, 184], [232, 190], [266, 186]];

function inField(x, y, pad = 0) {
  for (const f of FIELDS) if (x >= f.x - pad && x < f.x + f.w + pad && y >= f.y - pad && y < f.y + f.h + pad) return f;
  return null;
}
const inYard = (x, y) => x >= 4 && x < 116 && y >= 3 && y < 75;

function creekPoints() {
  const pts = [];
  for (let i = 0; i < CREEK.length - 1; i++) {
    const [ax, ay] = CREEK[i], [bx, by] = CREEK[i + 1];
    const n = Math.ceil(Math.hypot(bx - ax, by - ay));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      pts.push([ax + (bx - ax) * t, ay + (by - ay) * t + Math.sin((ax + (bx - ax) * t) * 0.25) * 1.5]);
    }
  }
  return pts;
}

function buildBackground() {
  const c = document.createElement('canvas');
  c.width = WORLD_W; c.height = WORLD_H;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(WORLD_W, WORLD_H);
  const d = img.data;
  const put = (x, y, [r, g, b]) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return;
    const i = (y * WORLD_W + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  };

  // Gras
  for (let y = 0; y < WORLD_H; y++) for (let x = 0; x < WORLD_W; x++) {
    const n = hash(x, y, 1), p = smoothNoise(x, y, 14, 2);
    let col = p > 0.6 ? [96, 132, 58] : p < 0.3 ? [116, 148, 66] : [106, 140, 62];
    if (n < 0.12) col = [84, 120, 52];
    else if (n > 0.93) col = [132, 162, 78];
    if (p > 0.72 && n > 0.6) col = [78, 112, 50];
    put(x, y, col);
  }

  // Feldraine (dunkler Rand)
  for (const f of FIELDS) {
    for (let x = f.x - 2; x < f.x + f.w + 2; x++) for (let y = f.y - 2; y < f.y + f.h + 2; y++) {
      const edge = x < f.x || y < f.y || x >= f.x + f.w || y >= f.y + f.h;
      if (edge) put(x, y, hash(x, y, 3) < 0.5 ? [80, 108, 48] : [72, 100, 44]);
    }
  }

  // Bach
  const cp = creekPoints();
  for (const [x, y] of cp) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const r = Math.hypot(dx, dy);
    if (r <= 3.2 && r > 2.2) put(x + dx, y + dy, [70, 96, 56]);
  }
  for (const [x, y] of cp) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const r = Math.hypot(dx, dy);
    if (r <= 2.2) put(x + dx, y + dy, r < 1 ? [96, 156, 196] : [74, 128, 172]);
  }
  for (const [x, y] of cp) if (hash(Math.round(x), Math.round(y), 9) > 0.85) put(x, y - 1, [170, 210, 230]);

  // Hofplatz (Schotter)
  for (let y = 4; y < 75; y++) for (let x = 6; x < 115; x++) {
    if (y < 38 && x < 98) continue;
    const n = hash(x, y, 4);
    put(x, y, n < 0.2 ? [150, 140, 120] : n > 0.9 ? [190, 182, 160] : [172, 164, 144]);
  }

  // Wege: Hauptstraße, Hofweg, Feldzufahrten
  const road = (x, y) => {
    const n = hash(x, y, 5);
    return n < 0.15 ? [150, 126, 86] : n > 0.92 ? [196, 174, 128] : [176, 152, 106];
  };
  for (let y = 0; y < WORLD_H; y++) for (let x = ROAD_X - ROAD_HALF; x <= ROAD_X + ROAD_HALF; x++) {
    const rut = x === ROAD_X - 2 || x === ROAD_X + 2;
    put(x, y, rut ? [150, 126, 88] : road(x, y));
  }
  for (let x = 10; x < ROAD_X; x++) for (let y = YARD_Y - 3; y <= YARD_Y + 3; y++) put(x, y, road(x, y));
  for (const f of FIELDS) {
    const x0 = Math.min(f.ex, ROAD_X), x1 = Math.max(f.ex, ROAD_X);
    for (let x = x0; x <= x1; x++) for (let y = f.ey - 3; y <= f.ey + 3; y++) put(x, y, road(x, y));
  }
  // Brücke
  for (let y = 163; y < 174; y++) for (let x = ROAD_X - 4; x <= ROAD_X + 4; x++) {
    const rail = x === ROAD_X - 4 || x === ROAD_X + 4;
    put(x, y, rail ? [92, 70, 50] : (y % 2 ? [150, 112, 74] : [134, 98, 64]));
  }

  ctx.putImageData(img, 0, 0);

  // Bäume
  const R = rng(42);
  const trees = [];
  const okTree = (x, y, r) => !inField(x, y, r + 2) && Math.abs(x - ROAD_X) > r + 5 && !inYard(x, y) &&
    !FIELDS.some((f) => Math.abs(y - f.ey) < r + 5 && x > Math.min(f.ex, ROAD_X) - 2 && x < Math.max(f.ex, ROAD_X) + 2);
  for (const [x, y] of cp) {
    if (R() < 0.12) {
      const r = 3 + Math.floor(R() * 4);
      const tx = x + (R() - 0.5) * 14, ty = y + (R() - 0.5) * 12;
      if (okTree(tx, ty, r)) trees.push([tx, ty, r]);
    }
  }
  for (let i = 0; i < 260; i++) {
    const x = R() * WORLD_W, y = R() * WORLD_H, r = 2 + Math.floor(R() * 5);
    if (okTree(x, y, r)) trees.push([x, y, r]);
  }
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y, r] of trees) drawTree(ctx, Math.round(x), Math.round(y), r);

  drawBuildings(ctx);
  return c;
}

function drawTree(ctx, cx, cy, r) {
  // Schatten
  ctx.fillStyle = 'rgba(30,50,20,0.35)';
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++)
    if (x * x + y * y <= r * r) ctx.fillRect(cx + x + 2, cy + y + 2, 1, 1);
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
    const dd = x * x + y * y;
    if (dd > r * r + 0.5) continue;
    const n = hash(cx + x, cy + y, 7);
    const light = (-x - y) / (r * 1.6);
    let col = '#3f7034';
    if (light > 0.35 && n > 0.25) col = '#6fa04a';
    else if (light > 0) col = n > 0.5 ? '#56893e' : '#4b7c38';
    else if (light < -0.4) col = '#2e5528';
    if (dd > (r - 0.6) * (r - 0.6) && n < 0.5) col = '#2e5528';
    ctx.fillStyle = col;
    ctx.fillRect(cx + x, cy + y, 1, 1);
  }
}

function px(ctx, col, x, y, w = 1, h = 1) { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); }

function drawBuildings(ctx) {
  // Wohnhaus
  px(ctx, 'rgba(0,0,0,.3)', 12, 11, 24, 18);
  px(ctx, '#9c3f30', 10, 8, 24, 18);
  for (let x = 10; x < 34; x += 2) px(ctx, '#86352a', x, 8, 1, 18);
  px(ctx, '#c45a44', 10, 16, 24, 2);
  px(ctx, '#6b2a20', 10, 8, 24, 1); px(ctx, '#6b2a20', 10, 25, 24, 1);
  px(ctx, '#d9d2c0', 28, 10, 3, 3); // Schornstein
  px(ctx, '#7a7268', 28, 10, 3, 1);
  // Scheune
  px(ctx, 'rgba(0,0,0,.3)', 41, 9, 32, 24);
  px(ctx, '#8c8f94', 39, 6, 32, 24);
  for (let y = 6; y < 30; y += 2) px(ctx, '#7b7e84', 39, y, 32, 1);
  px(ctx, '#a9adb3', 39, 17, 32, 2);
  px(ctx, '#55585e', 39, 6, 1, 24); px(ctx, '#55585e', 70, 6, 1, 24);
  // Maschinenhalle (offen nach unten)
  px(ctx, 'rgba(0,0,0,.3)', 77, 9, 22, 18);
  px(ctx, '#7b5a3c', 75, 6, 22, 18);
  for (let x = 75; x < 97; x += 3) px(ctx, '#6a4b30', x, 6, 1, 18);
  px(ctx, '#3b2c22', 76, 22, 20, 2);
  // Silos
  const silo = (cx, cy, r) => {
    px(ctx, 'rgba(0,0,0,.3)', cx - r + 2, cy - r + 2, r * 2, r * 2);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const dd = x * x + y * y;
      if (dd > r * r) continue;
      const ring = Math.round(Math.sqrt(dd));
      let col = ring % 2 ? '#b9bcc2' : '#cfd2d8';
      if (x + y < -r * 0.6) col = '#e6e8ec';
      if (x + y > r * 0.8) col = '#9a9da4';
      ctx.fillStyle = col; ctx.fillRect(cx + x, cy + y, 1, 1);
    }
    px(ctx, '#7d8088', cx, cy, 1, 1);
  };
  silo(106, 14, 7);
  silo(106, 32, 6);
  // Annahmegrube am Silo
  px(ctx, '#55585e', SILO_POS.x - 5, SILO_POS.y - 10, 10, 5);
  px(ctx, '#3a3c40', SILO_POS.x - 4, SILO_POS.y - 9, 8, 3);
  // Zaun um den Garten
  for (let x = 8; x < 36; x += 3) px(ctx, '#6b4c30', x, 30, 1, 2);
  px(ctx, '#8a6a46', 8, 31, 28, 1);
  // Gartenbeet
  for (let y = 33; y < 38; y++) for (let x = 10; x < 30; x++) px(ctx, (x + y) % 3 ? '#6a4a2e' : '#5a8a3a', x, y, 1, 1);
}

// ---------- Feldoberflächen ----------
// desc: { s: 'stubble'|'cultivated'|'sown', crop, stage(0..4), fert, swath (Breite der Schwade, 0 = keine) }
function surfaceColor(desc, x, y, f) {
  const n = hash(x, y, 11);
  const ly = y - f.y;
  switch (desc.s) {
    case 'stubble': {
      if (desc.swath) {
        const band = ly % desc.swath, c = Math.floor(desc.swath / 2);
        if (Math.abs(band - c) <= 1) return n < 0.3 ? [204, 172, 96] : [226, 198, 124];
      }
      if (n < 0.07) return [140, 112, 68];
      if (n > 0.95) return [226, 200, 140];
      return ly % 3 === 0 ? [184, 152, 94] : [200, 170, 108];
    }
    case 'cultivated': {
      if (n < 0.28) return [100, 74, 46];
      if (n > 0.86) return [146, 112, 76];
      return [124, 92, 60];
    }
    case 'sown': {
      const dots = desc.fertDots && hash(x, y, 13) > 0.94;
      const c = cropColor(desc, x, y, n, ly);
      return dots ? [236, 236, 240] : c;
    }
  }
  return [255, 0, 255];
}

function cropColor(desc, x, y, n, ly) {
  const row = ly % 3;
  const soil = n < 0.3 ? [92, 68, 42] : [112, 84, 54];
  const rich = desc.fert ? 1 : 0;
  switch (desc.stage) {
    case 0: return row === 0 ? [90, 66, 40] : soil;
    case 1: return row === 1 && n > 0.35 ? [104, 150 + rich * 10, 60] : soil;
    case 2: {
      if (row === 2 && n < 0.45) return soil;
      return n < 0.3 ? [72, 116 + rich * 8, 42] : n > 0.9 ? [118, 166, 70] : [88, 138 + rich * 8, 52];
    }
    case 3: {
      if (desc.crop === 'raps') return n < 0.35 ? [226, 200, 40] : n > 0.9 ? [250, 232, 90] : [240, 214, 52];
      return n < 0.35 ? [126, 146, 60] : n > 0.85 ? [170, 170, 84] : [148, 158, 70];
    }
    default: { // reif
      const ripe = CROPS[desc.crop].ripe;
      if (ripe === 'wheat') {
        if (row === 2) return [192, 154, 70];
        return n < 0.25 ? [196, 156, 66] : n > 0.9 ? [238, 208, 122] : [216, 178, 86];
      }
      if (ripe === 'barley') {
        if (row === 2) return [200, 184, 120];
        return n < 0.25 ? [206, 188, 124] : n > 0.9 ? [240, 228, 172] : [224, 208, 146];
      }
      // Raps: dunkle, trockene Schoten
      if (row === 2) return [96, 88, 50];
      return n < 0.3 ? [104, 96, 54] : n > 0.9 ? [150, 138, 84] : [124, 114, 64];
    }
  }
}

// ---------- Fahrzeug-Sprites (Draufsicht, Fahrtrichtung nach rechts) ----------
const VPAL = {
  K: '#1d1a18', k: '#3a3632', g: '#4f8f3e', G: '#335f2a', l: '#7fbf5c', w: '#bfe3ef', y: '#ffe9a0',
  r: '#c23b2c', R: '#8c2a20', o: '#e0a040', s: '#9aa0a8', S: '#646a72', b: '#4c6a8a', B: '#33475c',
  t: '#8a5a34', T: '#5e3c22', Y: '#d8b25a', p: '#c9b88a',
};
const spriteCache = {};

function mapSprite(rows) {
  const c = document.createElement('canvas');
  c.width = Math.max(...rows.map((r) => r.length)); c.height = rows.length;
  const ctx = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') { ctx.fillStyle = VPAL[ch]; ctx.fillRect(x, y, 1, 1); } }));
  return c;
}

function tractorSprite() {
  return spriteCache.tractor || (spriteCache.tractor = mapSprite([
    '.KKK...KK..',
    '.KKKgggKK..',
    '..Gwwgggg..',
    '..Gwwllggy.',
    '..Gwwgggg..',
    '.KKKgggKK..',
    '.KKK...KK..',
  ]));
}

function combineSprite(w) {
  const key = 'combine' + w;
  if (spriteCache[key]) return spriteCache[key];
  const body = [
    '..KKK....KK..',
    '..KKKrrrrKKr.',
    '.RrrrrrrrrrrR',
    '.RrYYYYYrrwwr',
    '.RrYyYYYrkwwr',
    '.RrYYYYYrrrrr',
    '.RrrrrrrrrrrR',
    '..KKKrrrrKK..',
    '..KKK....KK..',
  ];
  const bh = body.length, bw = body[0].length;
  const H = Math.max(w, bh);
  const c = document.createElement('canvas');
  c.width = bw + 4; c.height = H;
  const ctx = c.getContext('2d');
  const oy = Math.floor((H - bh) / 2);
  body.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') { ctx.fillStyle = VPAL[ch]; ctx.fillRect(x, y + oy, 1, 1); } }));
  // Schneidwerk
  const hy = Math.floor((H - w) / 2);
  ctx.fillStyle = VPAL.S; ctx.fillRect(bw, hy, 1, w);
  ctx.fillStyle = VPAL.r; ctx.fillRect(bw + 1, hy, 2, w);
  ctx.fillStyle = VPAL.K; ctx.fillRect(bw + 3, hy, 1, w);
  for (let y = hy; y < hy + w; y += 2) { ctx.fillStyle = VPAL.s; ctx.fillRect(bw + 2, y, 1, 1); }
  return (spriteCache[key] = c);
}

// Werkzeug hinter dem Traktor: Ankerpunkt = rechte Kante (Zugmaul)
function toolSprite(kind, w, load) {
  const key = kind + w + (load ? 'L' : '');
  if (spriteCache[key]) return spriteCache[key];
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  if (kind === 'grubber') {
    c.width = 6; c.height = w;
    px(ctx, VPAL.B, 2, 0, 2, w);
    for (let y = 0; y < w; y += 2) px(ctx, VPAL.K, 0, y, 2, 1);
    px(ctx, VPAL.S, 4, Math.floor(w / 2) - 1, 2, 2);
  } else if (kind === 'seeder') {
    c.width = 8; c.height = w;
    px(ctx, VPAL.B, 0, 0, 6, w);
    px(ctx, VPAL.b, 1, 1, 4, w - 2);
    for (let y = 1; y < w - 1; y += 3) px(ctx, VPAL.B, 1, y, 4, 1);
    px(ctx, VPAL.S, 6, Math.floor(w / 2) - 1, 2, 2);
  } else if (kind === 'spreader') {
    c.width = 7; c.height = 5;
    px(ctx, VPAL.o, 0, 0, 5, 5); px(ctx, '#f6f2e8', 1, 1, 3, 3);
    px(ctx, VPAL.S, 5, 2, 2, 1);
  } else if (kind === 'baler') {
    c.width = 9; c.height = 7;
    px(ctx, VPAL.K, 1, 0, 2, 1); px(ctx, VPAL.K, 1, 6, 2, 1);
    px(ctx, '#c8a030', 0, 1, 7, 5); px(ctx, '#a88020', 0, 1, 7, 1);
    px(ctx, VPAL.S, 7, 3, 2, 1);
  } else if (kind === 'trailer') {
    c.width = 13; c.height = 7;
    px(ctx, VPAL.K, 2, 0, 3, 1); px(ctx, VPAL.K, 2, 6, 3, 1);
    px(ctx, VPAL.t, 0, 1, 10, 5);
    px(ctx, load ? VPAL.Y : VPAL.T, 1, 2, 8, 3);
    if (load) { px(ctx, '#efd28a', 3, 3, 3, 1); }
    px(ctx, VPAL.S, 10, 3, 3, 1);
  }
  return (spriteCache[key] = c);
}

function baleSprite() {
  return spriteCache.bale || (spriteCache.bale = mapSprite([
    '.ppp.',
    'pYYYp',
    'pYpYp',
    'pYYYp',
    '.ppp.',
  ]));
}

// Kleine Bilder für Menüs (Traktor mit Gerät, Mähdrescher, ...)
const iconCache = {};
function vehicleIcon(kind) {
  if (iconCache[kind]) return iconCache[kind];
  const c = document.createElement('canvas');
  c.width = 26; c.height = 16;
  const ctx = c.getContext('2d');
  if (kind === 'combine') {
    const sp = combineSprite(12);
    ctx.drawImage(sp, Math.floor((26 - sp.width) / 2), Math.floor((16 - sp.height) / 2));
  } else if (kind === 'driver') {
    c.width = 12; c.height = 14;
    const m = ['...kkkk...', '..kYYYYk..', '.kkkkkkkk.', '...pppp...', '...pKpK...', '...pppp...', '..bbbbbb..', '.bbBbbBbb.', '.pbbbbbbp.', '..bbbbbb..', '..BB..BB..', '..kk..kk..'];
    const P = { k: '#1d1a18', Y: '#d8b25a', p: '#f0c8a0', K: '#1d1a18', b: '#4c6a8a', B: '#33475c' };
    m.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') { ctx.fillStyle = P[ch]; ctx.fillRect(x + 1, y + 1, 1, 1); } }));
  } else if (kind === 'crop') {
    c.width = 12; c.height = 12;
    for (let x = 1; x < 11; x += 3) for (let y = 2; y < 11; y++) { ctx.fillStyle = y < 6 ? '#e0b64e' : '#6a9a3c'; ctx.fillRect(x, y, 1, 1); if (y < 6) ctx.fillRect(x + 1, y, 1, 1); }
  } else if (kind === 'lock') {
    c.width = 10; c.height = 11;
    ctx.fillStyle = '#9aa0a8'; ctx.fillRect(3, 1, 4, 1); ctx.fillRect(2, 2, 1, 3); ctx.fillRect(7, 2, 1, 3);
    ctx.fillStyle = '#d8b25a'; ctx.fillRect(1, 5, 8, 5); ctx.fillStyle = '#5e3c22'; ctx.fillRect(4, 6, 2, 3);
  } else {
    const tr = tractorSprite();
    let ts = null;
    if (kind !== 'tractor') {
      const lv = Math.max(1, S.tools[kind] || 1);
      const w = TOOLS[kind].levels[lv - 1].w || 0;
      ts = toolSprite(kind, Math.min(w, 14), kind === 'trailer');
    }
    const tw = ts ? ts.width : 0;
    const ox = Math.floor((26 - tw - 11) / 2);
    if (ts) ctx.drawImage(ts, ox, Math.floor((16 - ts.height) / 2));
    ctx.drawImage(tr, ox + tw - 1, 4);
  }
  return (iconCache[kind] = c.toDataURL());
}
