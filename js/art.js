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
  const top = a + (b - a) * sx, bot = c + (d - c) * sx;
  return top + (bot - top) * sy;
}
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- Geometrie-Hilfen ----------
function inField(x, y, pad = 0) {
  for (const f of FIELDS) if (x >= f.x - pad && x < f.x + f.w + pad && y >= f.y - pad && y < f.y + f.h + pad) return f;
  return null;
}
const inRect = (x, y, r, pad = 0) => x >= r.x - pad && x < r.x + r.w + pad && y >= r.y - pad && y < r.y + r.h + pad;
const inYard = (x, y, pad = 0) => inRect(x, y, YARD, pad);
const inBorder = (x, y) => x < BORDER || y < BORDER || x >= WORLD_W - BORDER || y >= WORLD_H - BORDER;

const CREEK = [[-6, 380], [40, 390], [90, 382], [140, 392], [190, 384], [236, 390], [262, 398], [280, 420],
  [300, 452], [330, 463], [380, 457], [430, 466], [480, 459], [530, 464], [566, 460]];

function creekPoints() {
  const pts = [];
  for (let i = 0; i < CREEK.length - 1; i++) {
    const [ax, ay] = CREEK[i], [bx, by] = CREEK[i + 1];
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
    for (let k = 0; k < n; k++) {
      const t = k / n, x = ax + (bx - ax) * t;
      pts.push([x, ay + (by - ay) * t + Math.sin(x * 0.11) * 2.5]);
    }
  }
  return pts;
}
const nearRoad = (x, y, pad) => {
  if (Math.abs(x - ROAD_X) <= ROAD_HALF + pad && y > BORDER - 10 && y < WORLD_H - BORDER + 10) return true;
  if (y >= YARD_Y - 6 - pad && y <= YARD_Y + 6 + pad && x >= YARD.x && x <= ROAD_X) return true;
  for (const f of FIELDS) {
    if (Math.abs(y - f.ey) <= 6 + pad && x >= Math.min(f.ex, ROAD_X) - pad && x <= Math.max(f.ex, ROAD_X) + pad) return true;
  }
  if (y >= 64 - pad && y <= 76 + pad && x >= ROAD_X && x <= CHAPEL.x + 20) return true; // Kapellenweg
  return false;
};

// ---------- Hintergrund ----------
function buildBackground() {
  const c = document.createElement('canvas');
  c.width = WORLD_W; c.height = WORLD_H;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(WORLD_W, WORLD_H);
  const d = img.data;
  const put = (x, y, col) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return;
    const i = (y * WORLD_W + x) * 4; d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
  };

  // Wiese
  for (let y = 0; y < WORLD_H; y++) for (let x = 0; x < WORLD_W; x++) {
    const n = hash(x, y, 1), p = smoothNoise(x, y, 26, 2), q = smoothNoise(x, y, 7, 3);
    let col;
    if (p > 0.62) col = q > 0.5 ? [92, 128, 56] : [98, 134, 58];
    else if (p < 0.32) col = q > 0.5 ? [118, 150, 68] : [112, 146, 64];
    else col = q > 0.55 ? [102, 138, 60] : [108, 142, 62];
    if (n < 0.1) col = [col[0] - 16, col[1] - 18, col[2] - 10];
    else if (n > 0.94) col = [col[0] + 18, col[1] + 16, col[2] + 10];
    if (inBorder(x, y)) col = [col[0] - 26, col[1] - 22, col[2] - 16];
    put(x, y, col);
  }
  // Blumen
  const R = rng(7);
  for (let i = 0; i < 1800; i++) {
    const x = Math.floor(R() * WORLD_W), y = Math.floor(R() * WORLD_H);
    if (inField(x, y, 4) || inYard(x, y, 2) || nearRoad(x, y, 2) || inBorder(x, y)) continue;
    const t = R();
    put(x, y, t < 0.45 ? [240, 240, 230] : t < 0.8 ? [244, 214, 80] : [214, 130, 190]);
  }

  // Feldraine: dunkler Grasstreifen, dann Kante
  for (const f of FIELDS) {
    for (let x = f.x - 4; x < f.x + f.w + 4; x++) for (let y = f.y - 4; y < f.y + f.h + 4; y++) {
      if (x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h) continue;
      const dd = Math.max(f.x - x, x - (f.x + f.w - 1), f.y - y, y - (f.y + f.h - 1));
      const n = hash(x, y, 3);
      if (dd === 1) put(x, y, n < 0.5 ? [70, 98, 44] : [64, 92, 40]);
      else put(x, y, n < 0.3 ? [78, 108, 48] : n > 0.9 ? [110, 140, 62] : [86, 116, 52]);
    }
  }

  // Teich
  for (let y = -POND.ry - 4; y <= POND.ry + 4; y++) for (let x = -POND.rx - 4; x <= POND.rx + 4; x++) {
    const e = (x * x) / (POND.rx * POND.rx) + (y * y) / (POND.ry * POND.ry);
    const px_ = POND.x + x, py = POND.y + y;
    const n = hash(px_, py, 21);
    if (e <= 1) {
      const depth = 1 - e;
      put(px_, py, depth > 0.55 ? [52, 98, 140] : depth > 0.25 ? [66, 118, 160] : [84, 140, 172]);
      if (n > 0.985) put(px_, py, [190, 220, 236]);
      if (n < 0.012 && depth < 0.5) { put(px_, py, [74, 140, 70]); put(px_ + 1, py, [90, 160, 80]); } // Seerosen
    } else if (e <= 1.3) put(px_, py, n < 0.35 ? [70, 96, 50] : n < 0.6 ? [92, 110, 64] : [120, 112, 76]);
  }

  // Bach mit Ufer
  const cp = creekPoints();
  for (const [x, y] of cp) for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
    const r = Math.hypot(dx, dy);
    if (r <= 6.2 && r > 4.4) put(x + dx, y + dy, hash(Math.round(x + dx), Math.round(y + dy), 8) < 0.5 ? [74, 98, 52] : [104, 98, 66]);
  }
  for (const [x, y] of cp) for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    const r = Math.hypot(dx, dy);
    if (r <= 4.4) put(x + dx, y + dy, r < 1.6 ? [92, 152, 196] : r < 3.2 ? [72, 128, 176] : [62, 110, 152]);
  }
  for (const [x, y] of cp) {
    const h = hash(Math.round(x), Math.round(y), 9);
    if (h > 0.9) put(x + (h * 6 - 3), y - 1, [176, 214, 234]);
    if (h < 0.04) put(x + 5, y + 4, [132, 128, 120]);
    if (h > 0.45 && h < 0.5) { put(x - 2, y - 6, [58, 84, 40]); put(x - 2, y - 7, [72, 100, 46]); } // Schilf
  }

  // Hofplatz (Schotter)
  for (let y = YARD.y; y < YARD.y + YARD.h; y++) for (let x = YARD.x; x < YARD.x + YARD.w; x++) {
    const n = hash(x, y, 4), p = smoothNoise(x, y, 9, 5);
    let col = n < 0.18 ? [150, 142, 124] : n > 0.9 ? [196, 188, 168] : [174, 166, 146];
    if (p > 0.7) col = [col[0] - 10, col[1] - 10, col[2] - 8];
    put(x, y, col);
  }
  // Betonplatte vor der Halle mit Fugen
  for (let y = 148; y < 212; y++) for (let x = 54; x < 196; x++) {
    const seam = (x - 54) % 28 === 0 || (y - 148) % 20 === 0;
    const n = hash(x, y, 6);
    put(x, y, seam ? [140, 138, 132] : n < 0.1 ? [168, 166, 160] : [184, 182, 176]);
  }

  // Wege
  const dirt = (x, y) => {
    const n = hash(x, y, 5);
    return n < 0.15 ? [150, 124, 84] : n > 0.92 ? [200, 178, 132] : [178, 152, 106];
  };
  const track = (x, y, across) => {
    // Feldweg mit Grasnarbe in der Mitte und zwei Fahrspuren
    const a = Math.abs(across), n = hash(x, y, 12);
    if (a <= 1) return n < 0.6 ? [98, 132, 58] : [118, 146, 66];
    if (a === 3 || a === 4) return n < 0.4 ? [146, 120, 82] : [158, 132, 92];
    if (a >= 6) return n < 0.5 ? [120, 134, 72] : dirt(x, y);
    return dirt(x, y);
  };
  for (let y = BORDER - 8; y < WORLD_H - BORDER + 8; y++) for (let x = ROAD_X - ROAD_HALF; x <= ROAD_X + ROAD_HALF; x++) put(x, y, track(x, y, x - ROAD_X));
  for (let x = YARD.x + 10; x < ROAD_X - ROAD_HALF; x++) for (let y = YARD_Y - 6; y <= YARD_Y + 6; y++) {
    if (inYard(x, y)) { const n = hash(x, y, 13); put(x, y, n < 0.2 ? [150, 128, 90] : [170, 148, 108]); }
    else put(x, y, track(x, y, y - YARD_Y));
  }
  for (const f of FIELDS) {
    const x0 = Math.min(f.ex, ROAD_X - ROAD_HALF), x1 = Math.max(f.ex, ROAD_X + ROAD_HALF);
    for (let x = x0; x <= x1; x++) for (let y = f.ey - 6; y <= f.ey + 6; y++) {
      if (Math.abs(x - ROAD_X) <= ROAD_HALF) continue;
      put(x, y, track(x, y, y - f.ey));
    }
  }
  // Kapellenweg
  for (let x = ROAD_X + ROAD_HALF; x < CHAPEL.x + 20; x++) for (let y = 64; y <= 76; y++) {
    const n = hash(x, y, 14);
    put(x, y, y === 64 || y === 76 ? [130, 140, 80] : n < 0.25 ? [168, 160, 146] : [188, 180, 164]);
  }
  // Brücke über den Bach
  for (let y = 408; y < 432; y++) for (let x = ROAD_X - 9; x <= ROAD_X + 9; x++) {
    const rail = x <= ROAD_X - 8 || x >= ROAD_X + 8;
    const plank = (y - 408) % 3 === 0;
    put(x, y, rail ? (y % 4 === 0 ? [60, 44, 30] : [96, 72, 48]) : plank ? [112, 82, 54] : (hash(x, y, 15) < 0.3 ? [140, 104, 70] : [154, 116, 78]));
  }

  ctx.putImageData(img, 0, 0);

  drawBuildings(ctx);
  drawChapel(ctx);
  drawFences(ctx);
  drawTrees(ctx, cp);
  return c;
}

// ---------- Bäume & Büsche ----------
function drawTrees(ctx, cp) {
  const R = rng(42);
  const trees = [];
  const ok = (x, y, r) => !inField(x, y, r + 3) && !nearRoad(x, y, r + 2) && !inYard(x, y, r + 2) &&
    !inRect(x, y, CHAPEL, r + 4) &&
    ((x - POND.x) ** 2) / ((POND.rx + r + 6) ** 2) + ((y - POND.y) ** 2) / ((POND.ry + r + 6) ** 2) > 1 &&
    !cp.some(([cx, cy]) => Math.abs(cx - x) < r + 6 && Math.abs(cy - y) < r + 6);

  // Waldgürtel
  for (let i = 0; i < 3000; i++) {
    const x = R() * WORLD_W, y = R() * WORLD_H;
    if (!inBorder(x, y)) continue;
    const r = 5 + Math.floor(R() * 7);
    if (ok(x, y, 0)) trees.push({ x, y, r, kind: R() < 0.45 ? 'fir' : 'oak' });
  }
  // Bäume am Bach
  for (let i = 0; i < cp.length; i += 9) {
    if (R() < 0.35) {
      const [x, y] = cp[i];
      const r = 4 + Math.floor(R() * 6);
      const tx = x + (R() - 0.5) * 26, ty = y + (R() < 0.5 ? -1 : 1) * (8 + r + R() * 6);
      if (ok(tx, ty, r)) trees.push({ x: tx, y: ty, r, kind: 'oak' });
    }
  }
  // einzelne Bäume und Büsche
  for (let i = 0; i < 900; i++) {
    const x = R() * WORLD_W, y = R() * WORLD_H, r = 3 + Math.floor(R() * 8);
    if (ok(x, y, r)) trees.push({ x, y, r, kind: r < 5 ? 'bush' : R() < 0.2 ? 'fir' : 'oak' });
  }
  // Hofbäume & Kapellen-Linden
  trees.push({ x: 120, y: 112, r: 4, kind: 'apple' }, { x: 116, y: 124, r: 4, kind: 'apple' });
  trees.push({ x: 414, y: 90, r: 8, kind: 'oak' }, { x: 498, y: 52, r: 8, kind: 'oak' });

  trees.sort((a, b) => a.y - b.y);
  for (const t of trees) drawTree(ctx, Math.round(t.x), Math.round(t.y), t.r, t.kind);
}

function drawTree(ctx, cx, cy, r, kind) {
  ctx.fillStyle = 'rgba(24,40,16,0.32)';
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++)
    if (x * x + y * y <= r * r) ctx.fillRect(cx + x + Math.ceil(r * 0.5), cy + y + Math.ceil(r * 0.4), 1, 1);
  const pal = kind === 'fir'
    ? ['#1f3d2a', '#29503a', '#346246', '#47795a']
    : kind === 'bush' ? ['#2f5228', '#3d6a32', '#4f803c', '#679a4c']
      : ['#2c5226', '#3c6c30', '#4f863a', '#6fa44c'];
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
    let dd = Math.hypot(x, y);
    if (kind === 'fir') dd = dd * (1 + 0.18 * Math.cos(Math.atan2(y, x) * 8));
    else dd += (smoothNoise(cx + x, cy + y, 3, 17) - 0.5) * 2.2;
    if (dd > r) continue;
    const n = hash(cx + x, cy + y, 7);
    const light = (-x - y * 1.1) / (r * 1.5) + (n - 0.5) * 0.4;
    let col = light > 0.45 ? pal[3] : light > 0.05 ? pal[2] : light > -0.4 ? pal[1] : pal[0];
    if (dd > r - 1 && light < 0.3) col = pal[0];
    if (kind === 'apple' && n > 0.9) col = '#d0402e';
    ctx.fillStyle = col;
    ctx.fillRect(cx + x, cy + y, 1, 1);
  }
  if (kind === 'fir') { ctx.fillStyle = '#5b8a64'; ctx.fillRect(cx - 1, cy - 1, 1, 1); }
}

function drawFences(ctx) {
  const post = '#5a3e26', rail = '#8c6a44';
  for (let x = YARD.x; x < YARD.x + YARD.w; x += 6) { ctx.fillStyle = post; ctx.fillRect(x, YARD.y - 2, 1, 2); }
  ctx.fillStyle = rail; ctx.fillRect(YARD.x, YARD.y - 1, YARD.w, 1);
  for (let y = YARD.y; y < YARD.y + YARD.h; y += 6) {
    if (Math.abs(y - YARD_Y) < 9) continue;
    ctx.fillStyle = post; ctx.fillRect(YARD.x - 2, y, 2, 1); ctx.fillRect(YARD.x + YARD.w, y, 2, 1);
  }
  ctx.fillStyle = rail;
  ctx.fillRect(YARD.x - 1, YARD.y, 1, YARD.h);
  ctx.fillRect(YARD.x + YARD.w, YARD.y, 1, YARD_Y - 8 - YARD.y);
  ctx.fillRect(YARD.x + YARD.w, YARD_Y + 8, 1, YARD.y + YARD.h - YARD_Y - 8);
}

function px(ctx, col, x, y, w = 1, h = 1) { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); }

// Satteldach von oben: First waagerecht, obere Hälfte heller
function roof(ctx, x, y, w, h, light, dark, line, ridge) {
  px(ctx, 'rgba(0,0,0,0.32)', x + 4, y + 4, w, h);
  const mid = Math.floor(h / 2);
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const top = yy < mid;
    let col = top ? light : dark;
    if ((top ? yy : yy - mid) % 3 === 2) col = line;
    if (hash(x + xx, y + yy, 30) > 0.96) col = top ? dark : line;
    px(ctx, col, x + xx, y + yy);
  }
  px(ctx, ridge, x, y + mid - 1, w, 2);
  px(ctx, line, x, y, 1, h); px(ctx, line, x + w - 1, y, 1, h);
}

function drawBuildings(ctx) {
  // Wohnhaus
  roof(ctx, 52, 52, 62, 42, '#b8523c', '#8e3a2c', '#7a3024', '#d2705a');
  px(ctx, '#d9d2c0', 96, 58, 5, 6); px(ctx, '#8a8278', 96, 58, 5, 1); px(ctx, '#3a3632', 97, 59, 3, 1);
  px(ctx, '#e8dcc0', 64, 78, 8, 5); px(ctx, '#7a3024', 64, 78, 8, 1); px(ctx, '#7fb0c8', 66, 80, 4, 2);
  // Garten mit Beeten
  for (let y = 102; y < 136; y++) for (let x = 54; x < 110; x++) {
    const bed = (x - 54) % 9 < 6 && y > 105 && y < 133;
    px(ctx, bed ? ((y % 3 === 0 && (x * 7 + y) % 4) ? '#5c8a3a' : '#6a4a30') : (hash(x, y, 31) < 0.5 ? '#78a050' : '#6e9848'), x, y);
  }
  for (let x = 52; x < 112; x += 4) { px(ctx, '#6b4c30', x, 100, 1, 2); px(ctx, '#6b4c30', x, 137, 1, 2); }
  px(ctx, '#9a7a52', 52, 101, 60, 1); px(ctx, '#9a7a52', 52, 138, 60, 1);

  // Scheune (Wellblech)
  px(ctx, 'rgba(0,0,0,0.32)', 128, 54, 76, 54);
  for (let yy = 0; yy < 54; yy++) for (let xx = 0; xx < 76; xx++) {
    const top = yy < 27;
    let col = xx % 3 === 0 ? (top ? '#8d9298' : '#70757c') : (top ? '#a7acb2' : '#878c93');
    if (hash(124 + xx, 50 + yy, 32) > 0.985) col = '#9c6a4a';
    px(ctx, col, 124 + xx, 50 + yy);
  }
  px(ctx, '#c4c8cc', 124, 76, 76, 2);
  px(ctx, '#d8e6ee', 140, 58, 6, 8); px(ctx, '#d8e6ee', 176, 58, 6, 8);
  px(ctx, '#55595f', 124, 50, 1, 54); px(ctx, '#55595f', 199, 50, 1, 54);

  // Maschinenhalle (offen nach Süden)
  px(ctx, 'rgba(0,0,0,0.32)', 128, 114, 76, 30);
  for (let yy = 0; yy < 28; yy++) for (let xx = 0; xx < 76; xx++) {
    const col = xx % 4 === 0 ? '#6a4b30' : (yy < 14 ? '#8a6542' : '#7a5838');
    px(ctx, col, 124 + xx, 110 + yy);
  }
  px(ctx, '#2e241c', 124, 138, 76, 3);
  for (let xx = 124; xx < 200; xx += 19) px(ctx, '#4a3626', xx, 138, 2, 4);

  // Strohballen-Stapel
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
    const bx = 202 + j * 7, by = 150 + i * 7;
    px(ctx, '#b8963c', bx, by, 6, 6); px(ctx, '#d8b862', bx + 1, by + 1, 4, 4); px(ctx, '#c8a64e', bx + 2, by + 2, 2, 2);
  }

  // Silos
  const silo = (cx, cy, r) => {
    px(ctx, 'rgba(0,0,0,0.32)', cx - r + 4, cy - r + 4, r * 2, r * 2);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const dd = Math.hypot(x, y);
      if (dd > r) continue;
      const ring = Math.round(dd);
      let col = ring % 3 === 0 ? '#aeb2b8' : '#c6cad0';
      if (x + y < -r * 0.5) col = ring % 3 === 0 ? '#c8ccd2' : '#e2e5e9';
      if (x + y > r * 0.7) col = ring % 3 === 0 ? '#8e9298' : '#a2a6ac';
      if (dd > r - 1) col = '#7a7e84';
      px(ctx, col, cx + x, cy + y);
    }
    px(ctx, '#6a6e74', cx - 1, cy - 1, 3, 3);
    for (let y = cy + 2; y < cy + r; y += 2) px(ctx, '#55595f', cx + Math.floor(r * 0.35), y, 1, 1);
  };
  silo(234, 68, 18);
  silo(234, 112, 15);
  // Annahme mit Förderband
  px(ctx, 'rgba(0,0,0,0.3)', 216, 140, 26, 22);
  px(ctx, '#7c8088', 212, 136, 26, 22); px(ctx, '#969aa2', 212, 136, 26, 10);
  px(ctx, '#55595f', 224, 126, 3, 12);
  px(ctx, '#45484e', SILO_POS.x - 9, SILO_POS.y - 18, 18, 9);
  for (let x = SILO_POS.x - 8; x < SILO_POS.x + 9; x += 2) px(ctx, '#2a2c30', x, SILO_POS.y - 17, 1, 7);
}

function drawChapel(ctx) {
  const { x, y } = CHAPEL;
  px(ctx, '#8a8a80', x - 4, y - 2, 68, 60);
  for (let yy = y; yy < y + 56; yy++) for (let xx = x - 2; xx < x + 62; xx++) px(ctx, hash(xx, yy, 40) < 0.5 ? '#7aa452' : '#709a4a', xx, yy);
  for (let i = 0; i < 12; i++) {
    const gx = x + 38 + (i % 4) * 5, gy = y + 6 + Math.floor(i / 4) * 12;
    px(ctx, '#b8b8b0', gx, gy, 3, 2); px(ctx, '#5f7f3c', gx, gy + 2, 3, 5);
  }
  roof(ctx, x + 4, y + 18, 30, 22, '#a24c3a', '#7e3a2c', '#6a3024', '#c46a52');
  // Turm mit Spitzdach
  px(ctx, 'rgba(0,0,0,0.35)', x + 5, y + 9, 14, 14);
  const t = 14;
  for (let yy = 0; yy < t; yy++) for (let xx = 0; xx < t; xx++) {
    const a = xx < yy ? (xx + yy < t - 1 ? 'L' : 'B') : (xx + yy < t - 1 ? 'T' : 'R');
    px(ctx, { L: '#4a5058', T: '#6c747e', R: '#3c4248', B: '#2e3338' }[a], x + xx, y + 4 + yy);
  }
  px(ctx, '#e8c860', x + 6, y + 6, 1, 7); px(ctx, '#e8c860', x + 4, y + 8, 5, 1);
  px(ctx, '#bcb4a0', x + 34, y + 30, 26, 4);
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
        const off = Math.round(Math.sin(x * 0.3 + Math.floor(ly / desc.swath)) * 0.7);
        if (Math.abs(band - c + off) <= 1) return n < 0.3 ? [200, 166, 92] : n > 0.85 ? [238, 214, 140] : [222, 192, 118];
      }
      if (n < 0.06) return [134, 108, 66];
      if (n > 0.95) return [228, 204, 146];
      const row = ly % 4;
      return row === 0 ? [178, 148, 92] : row === 2 && n < 0.4 ? [212, 182, 120] : [198, 168, 106];
    }
    case 'cultivated': {
      const p = smoothNoise(x, y, 4, 19);
      if (n < 0.22) return [94, 70, 44];
      if (n > 0.88) return [150, 116, 80];
      return p > 0.55 ? [116, 86, 56] : [126, 94, 62];
    }
    case 'sown': {
      const dots = desc.fertDots && hash(x, y, 13) > 0.93;
      return dots ? [238, 238, 242] : cropColor(desc, x, y, n, ly);
    }
  }
  return [255, 0, 255];
}

function cropColor(desc, x, y, n, ly) {
  const row = ly % 4;
  const soil = n < 0.3 ? [90, 66, 42] : [110, 82, 54];
  const rich = desc.fert ? 1 : 0;
  switch (desc.stage) {
    case 0: return row === 0 ? [86, 62, 38] : row === 2 && n > 0.7 ? [122, 92, 60] : soil;
    case 1: return row === 1 && n > 0.3 ? (n > 0.8 ? [128, 176, 74] : [104, 152 + rich * 10, 60]) : soil;
    case 2: {
      if (row === 3 && n < 0.5) return soil;
      return n < 0.3 ? [70, 114 + rich * 8, 42] : n > 0.9 ? [124, 170, 74] : [86, 136 + rich * 8, 50];
    }
    case 3: {
      if (desc.crop === 'raps') return n < 0.3 ? [222, 196, 36] : n > 0.9 ? [252, 236, 100] : row === 3 ? [148, 160, 56] : [240, 214, 50];
      return n < 0.35 ? [122, 144, 58] : n > 0.85 ? [174, 172, 86] : row === 3 ? [108, 128, 52] : [146, 156, 68];
    }
    default: {
      const ripe = CROPS[desc.crop].ripe;
      const ear = smoothNoise(x, y, 3, 23) > 0.6;
      if (ripe === 'wheat') {
        if (row === 3) return [186, 148, 64];
        return n < 0.22 ? [194, 154, 64] : n > 0.9 ? [240, 212, 126] : ear ? [226, 188, 94] : [214, 176, 84];
      }
      if (ripe === 'barley') {
        if (row === 3) return [194, 178, 114];
        return n < 0.22 ? [204, 186, 122] : n > 0.9 ? [242, 230, 176] : ear ? [232, 216, 154] : [222, 206, 144];
      }
      if (row === 3) return [90, 82, 46];
      return n < 0.3 ? [100, 92, 52] : n > 0.9 ? [152, 140, 86] : ear ? [132, 122, 70] : [120, 110, 62];
    }
  }
}

// ---------- Fahrzeug-Sprites (Draufsicht, Fahrtrichtung nach rechts) ----------
const VPAL = {
  K: '#1a1716', k: '#3a3530', g: '#4a8c3a', G: '#2e5c26', l: '#7cbc58', w: '#eef0ea', W: '#c8ccc4',
  y: '#fff0a8', e: '#2a2a2a', o: '#ff9a2a', s: '#9aa0a8', S: '#5e646c',
  r: '#c63a2a', R: '#8a281e', T: '#4a3c30',
  b: '#3c628c', B: '#283f5c', u: '#7aa2cc',
  O: '#c46a18', a: '#f0a038', f: '#f2f2f4',
  t: '#8a5a34', d: '#5e3c22', D: '#3e2a1a', Y: '#d8b25a', h: '#f0d88a', p: '#c9b07a', P: '#a8904e',
};
const spriteCache = {};

function mapSprite(rows) {
  const c = document.createElement('canvas');
  c.width = Math.max(...rows.map((r) => r.length)); c.height = rows.length;
  const ctx = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') { ctx.fillStyle = VPAL[ch]; ctx.fillRect(x, y, 1, 1); } }));
  return c;
}

// Traktor: 22 × 13
function tractorSprite() {
  return spriteCache.tractor || (spriteCache.tractor = mapSprite([
    '...KkKkKkK......KkKk..',
    '...KKKKKKK......KKKK..',
    '...KkKkKkK......KkKk..',
    '....GGGGG.GGGGGGGG....',
    '...GwwwwwGGgggggggGy..',
    '...GwWWWwGglllllggGs..',
    '...GwWoWwGgegggggggs..',
    '...GwWWWwGgggggggggs..',
    '...GwwwwwGgllllllgGy..',
    '....GGGGG.GGGGGGGG....',
    '...KkKkKkK......KkKk..',
    '...KKKKKKK......KKKK..',
    '...KkKkKkK......KkKk..',
  ]));
}

// Mähdrescher: Körper 26 × 14 + Schneidwerk (Breite w) vorne
const COMBINE_TANK = { x: 3, y: 5, w: 12, h: 4 };
function combineSprite(w) {
  const key = 'combine' + w;
  if (spriteCache[key]) return spriteCache[key];
  const body = [
    '....KkKkK........KkKkKkK..',
    '....KKKKK........KKKKKKK..',
    '..ssssssssssssssssKkKkKkK.',
    '.RRRRRRRRRRRRRRRRRRRRRRR..',
    '.RrrrrrrrrrrrrrrrrrrrrrrR.',
    '.RrTTTTTTTTTTTTrRwwwwwwrR.',
    '.RrTTTTTTTTTTTTrRwWWWWwrRy',
    '.RrTTTTTTTTTTTTrRwWoWWwrR.',
    '.RrTTTTTTTTTTTTrRwWWWWwrRy',
    '.RrrrrrrrrrrrrrrrwwwwwwrR.',
    '.RRRRRRRRRRRRRRRRRRRRRRR..',
    '....KkKkK........KkKkKkK..',
    '....KKKKK........KKKKKKK..',
    '....KkKkK........KkKkKkK..',
  ];
  const bh = body.length, bw = 26;
  const H = Math.max(w, bh);
  const c = document.createElement('canvas');
  c.width = bw + 6; c.height = H;
  const ctx = c.getContext('2d');
  const oy = Math.floor((H - bh) / 2);
  body.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') { ctx.fillStyle = VPAL[ch]; ctx.fillRect(x, y + oy, 1, 1); } }));
  const hy = Math.floor((H - w) / 2);
  px(ctx, VPAL.S, bw, hy, 1, w);
  px(ctx, VPAL.R, bw + 1, hy, 3, w);
  for (let y = hy; y < hy + w; y += 3) px(ctx, VPAL.r, bw + 1, y, 3, 2);
  for (let y = hy; y < hy + w; y += 2) px(ctx, VPAL.s, bw + 4, y, 1, 1);
  px(ctx, VPAL.K, bw + 5, hy, 1, w);
  px(ctx, VPAL.K, bw + 1, hy, 4, 1); px(ctx, VPAL.K, bw + 1, hy + w - 1, 4, 1);
  c.bodyOy = oy;
  return (spriteCache[key] = c);
}

// Gerät hinter dem Traktor; rechte Kante = Zugmaul
function toolSprite(kind, w, load) {
  const key = kind + w + (load ? 'L' : '');
  if (spriteCache[key]) return spriteCache[key];
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const mid = (h) => Math.floor(h / 2);
  if (kind === 'grubber') {
    c.width = 13; c.height = w;
    px(ctx, VPAL.B, 5, 0, 3, w); px(ctx, VPAL.b, 6, 0, 1, w);
    for (let y = 0; y < w; y += 3) { px(ctx, VPAL.S, 1, y, 4, 1); px(ctx, VPAL.K, 0, y, 1, 1); }
    px(ctx, VPAL.S, 8, mid(w) - 1, 5, 2);
    px(ctx, VPAL.B, 8, 1, 2, 1); px(ctx, VPAL.B, 8, w - 2, 2, 1);
  } else if (kind === 'seeder') {
    c.width = 19; c.height = w;
    for (let y = 0; y < w; y += 2) px(ctx, VPAL.K, 0, y, 3, 1);
    px(ctx, VPAL.B, 3, 0, 11, w);
    px(ctx, VPAL.b, 4, 1, 9, w - 2);
    px(ctx, VPAL.u, 5, 1, 7, w - 2);
    for (let y = 2; y < w - 1; y += 4) px(ctx, VPAL.b, 5, y, 7, 1);
    px(ctx, VPAL.S, 14, mid(w) - 1, 5, 2);
  } else if (kind === 'spreader') {
    c.width = 17; c.height = 14;
    const disc = (cx, cy) => { px(ctx, VPAL.S, cx - 1, cy - 2, 3, 5); px(ctx, VPAL.S, cx - 2, cy - 1, 5, 3); px(ctx, VPAL.s, cx, cy, 1, 1); };
    disc(2, 3); disc(2, 10);
    px(ctx, VPAL.O, 4, 0, 10, 14); px(ctx, VPAL.a, 5, 1, 8, 12); px(ctx, VPAL.f, 6, 2, 6, 10);
    px(ctx, '#dcdce2', 7, 4, 4, 2); px(ctx, '#dcdce2', 8, 8, 3, 2);
    px(ctx, VPAL.S, 14, 6, 3, 2);
  } else if (kind === 'baler') {
    c.width = 24; c.height = 16;
    px(ctx, VPAL.K, 5, 0, 5, 2); px(ctx, VPAL.K, 5, 14, 5, 2);
    px(ctx, VPAL.P, 1, 2, 16, 12); px(ctx, VPAL.Y, 2, 3, 14, 10); px(ctx, VPAL.h, 3, 4, 7, 8);
    px(ctx, VPAL.P, 10, 3, 1, 10);
    px(ctx, VPAL.G, 16, 2, 3, 12); for (let y = 2; y < 14; y += 2) px(ctx, VPAL.l, 17, y, 1, 1);
    px(ctx, VPAL.S, 19, 7, 5, 2);
  } else if (kind === 'trailer') {
    c.width = 30; c.height = 16;
    for (const ax of [6, 13]) { px(ctx, VPAL.K, ax, 0, 5, 2); px(ctx, VPAL.K, ax, 14, 5, 2); }
    px(ctx, VPAL.d, 0, 2, 24, 12);
    px(ctx, VPAL.t, 1, 3, 22, 10);
    if (load) {
      px(ctx, VPAL.Y, 2, 4, 20, 8);
      for (let i = 0; i < 26; i++) px(ctx, (i % 3) ? VPAL.h : '#c49c42', 2 + ((i * 7) % 20), 4 + ((i * 5) % 8));
      px(ctx, VPAL.h, 8, 6, 8, 3);
    } else {
      px(ctx, VPAL.D, 2, 4, 20, 8);
      for (let x = 2; x < 22; x += 4) px(ctx, VPAL.d, x, 4, 1, 8);
    }
    px(ctx, VPAL.d, 12, 3, 1, 10);
    px(ctx, VPAL.S, 24, 7, 6, 2);
  }
  return (spriteCache[key] = c);
}

function baleSprite() {
  return spriteCache.bale || (spriteCache.bale = mapSprite([
    '..PPPP..',
    '.PYhhYP.',
    'PYhYYhYP',
    'PhYPPYhP',
    'PhYPPYhP',
    'PYhYYhYP',
    '.PYhhYP.',
    '..PPPP..',
  ]));
}

// Kleine Bilder für Menüs
const iconCache = {};
function vehicleIcon(kind) {
  if (iconCache[kind]) return iconCache[kind];
  const c = document.createElement('canvas');
  c.width = 52; c.height = 32;
  const ctx = c.getContext('2d');
  if (kind === 'combine') {
    const sp = combineSprite(24);
    ctx.drawImage(sp, Math.floor((52 - sp.width) / 2), Math.floor((32 - sp.height) / 2));
  } else if (kind === 'driver') {
    c.width = 16; c.height = 18;
    const m = ['....kkkkkk....', '...kYYYYYYk...', '..kkkkkkkkkk..', '....pppppp....', '....pKppKp....', '....pppppp....', '....pphhpp....',
      '...bbbbbbbb...', '..bbbBbbBbbb..', '.pbbbbbbbbbbp.', '.p.bbbbbbbb.p.', '...bbbbbbbb...', '...BBB..BBB...', '...kkk..kkk...'];
    const P = { k: '#1d1a18', Y: '#d8b25a', p: '#f0c8a0', K: '#1d1a18', b: '#4c6a8a', B: '#33475c', h: '#d89a80' };
    m.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') { ctx.fillStyle = P[ch]; ctx.fillRect(x + 1, y + 2, 1, 1); } }));
  } else if (kind === 'crop') {
    c.width = 16; c.height = 16;
    for (let x = 2; x < 15; x += 4) for (let y = 3; y < 15; y++) {
      ctx.fillStyle = y < 8 ? (y % 2 ? '#e0b64e' : '#c89a38') : '#6a9a3c';
      ctx.fillRect(x, y, y < 8 ? 2 : 1, 1);
    }
  } else if (kind === 'lock') {
    c.width = 12; c.height = 14;
    ctx.fillStyle = '#9aa0a8'; ctx.fillRect(4, 1, 4, 1); ctx.fillRect(3, 2, 1, 4); ctx.fillRect(8, 2, 1, 4);
    ctx.fillStyle = '#d8b25a'; ctx.fillRect(2, 6, 8, 7); ctx.fillStyle = '#5e3c22'; ctx.fillRect(5, 8, 2, 3);
  } else {
    const tr = tractorSprite();
    let ts = null;
    if (kind !== 'tractor') {
      const lv = Math.max(1, S.tools[kind] || 1);
      const w = TOOLS[kind].levels[lv - 1].w || 0;
      ts = toolSprite(kind, Math.min(w, 24), kind === 'trailer');
    }
    const tw = ts ? ts.width : 0;
    const ox = Math.floor((52 - tw - 20) / 2);
    if (ts) ctx.drawImage(ts, ox, Math.floor((32 - ts.height) / 2));
    ctx.drawImage(tr, ox + tw - 3, 10);
  }
  return (iconCache[kind] = c.toDataURL());
}
