'use strict';
// ---------- Pixel-Art: Landschaft, Felder, Fahrzeuge (5 px = 1 m) ----------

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
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const shade = (c, k) => [c[0] + k, c[1] + k, c[2] + k];

// ---------- Geometrie-Hilfen ----------
const inRect = (x, y, r, pad = 0) => x >= r.x - pad && x < r.x + r.w + pad && y >= r.y - pad && y < r.y + r.h + pad;
const inYard = (x, y, pad = 0) => inRect(x, y, YARD, pad);
const inBorder = (x, y) => x < BORDER || y < BORDER || x >= WORLD_W - BORDER || y >= WORLD_H - BORDER || (x >= WOOD_X0 && x < WOOD_X1);
// Abstand zum Waldrand-Inneren: < BORDER heißt im Wald (Rand rundherum und Waldstreifen in der Mitte)
const edgeDist = (x, y) => Math.min(x, y, WORLD_W - 1 - x, WORLD_H - 1 - y, BORDER + Math.max(WOOD_X0 - 1 - x, x - WOOD_X1));

let _creek = null;
function creekPoints() {
  if (_creek) return _creek;
  const sp = spline(CREEK, 40);
  const pts = [];
  for (let i = 0; i < sp.length - 1; i++) {
    const [ax, ay] = sp[i], [bx, by] = sp[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
    for (let k = 0; k < n; k++) {
      const t = k / n, x = ax + (bx - ax) * t;
      pts.push([x, ay + (by - ay) * t + Math.sin(x * 0.045) * 4 + Math.sin(x * 0.13) * 1.5]);
    }
  }
  return (_creek = pts);
}
function creekYAt(x) {
  let best = null, bd = 1e9;
  for (const p of creekPoints()) { const d = Math.abs(p[0] - x); if (d < bd) { bd = d; best = p; } }
  return best[1];
}

function nearRoad(x, y, pad) {
  if (Math.abs(x - ROAD_X) <= ROAD_HALF + pad && y > BORDER - 20 && y < WORLD_H - BORDER + 20) return true;
  if (Math.abs(y - FOREST_Y) <= ROAD_HALF + pad && x >= ROAD_X && x <= EAST_X + pad) return true;
  if (Math.abs(x - EAST_X) <= ROAD_HALF + pad && y >= EAST_Y0 - pad && y <= EAST_Y1 + pad) return true;
  if (Math.abs(y - YARD_Y) <= ROAD_HALF + pad && x >= YARD.x + YARD.w - 4 && x <= ROAD_X) return true;
  if (Math.abs(y - BACK_Y) <= ROAD_HALF + pad && x >= YARD.x + YARD.w - 4 && x <= ROAD_X) return true;
  for (const f of FIELDS) {
    if (Math.abs(y - f.ey) <= ROAD_HALF + pad && x >= Math.min(f.ex, f.rx) - pad && x <= Math.max(f.ex, f.rx) + pad) return true;
  }
  if (Math.abs(y - CHAPEL_Y) <= 8 + pad && x >= ROAD_X && x <= CHAPEL.x + 30) return true;
  return false;
}

// ---------- Pixelpuffer ----------
function makeBuf(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const B = {
    c, ctx, img, d, w, h,
    put(x, y, col) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const i = (y * w + x) * 4; d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
    },
    blend(x, y, col, a) {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const i = (y * w + x) * 4;
      d[i] += (col[0] - d[i]) * a; d[i + 1] += (col[1] - d[i + 1]) * a; d[i + 2] += (col[2] - d[i + 2]) * a; d[i + 3] = 255;
    },
    rect(x, y, rw, rh, col) { for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) B.put(xx, yy, col); },
    shadowRect(x, y, rw, rh, a = 0.35) { for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) B.blend(xx, yy, [20, 26, 14], a); },
    flush() { ctx.putImageData(img, 0, 0); return c; },
  };
  return B;
}

// ---------- Hintergrund ----------
function buildBackground() {
  const B = makeBuf(WORLD_W, WORLD_H);
  const d = B.d, W = WORLD_W;

  // Wiese mit Grasbüscheln
  const G = [[86, 120, 52], [96, 130, 58], [104, 138, 62], [112, 146, 66], [122, 152, 70]];
  for (let y = 0; y < WORLD_H; y++) {
    for (let x = 0; x < W; x++) {
      const p = smoothNoise(x, y, 110, 2), q = smoothNoise(x, y, 23, 3);
      const t = p * 2.2 + q * 1.6 + hash(x, y, 1) * 0.9;
      let k = t < 1.55 ? 0 : t < 1.95 ? 1 : t < 2.35 ? 2 : t < 2.75 ? 3 : 4;
      if (hash(x, y, 4) > 0.93) k = Math.min(4, k + 1);
      if (hash(x, y - 1, 4) > 0.93) k = Math.max(0, k - 1);
      const c = G[k];
      const i = (y * W + x) * 4;
      const e = edgeDist(x, y);
      if (e < BORDER + 30) {
        const sh = e < BORDER ? 0.62 : 0.62 + 0.38 * ((e - BORDER) / 30);
        d[i] = c[0] * sh; d[i + 1] = c[1] * sh; d[i + 2] = c[2] * sh;
      } else { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; }
      d[i + 3] = 255;
    }
  }

  // Blumen in der Wiese (kleine Grüppchen)
  const R = rng(7);
  for (let i = 0; i < 5000; i++) {
    const x = Math.floor(R() * W), y = Math.floor(R() * WORLD_H);
    if (inField(x, y, 10) || inYard(x, y, 6) || nearRoad(x, y, 4) || inBorder(x, y)) continue;
    const t = R();
    const col = t < 0.45 ? [242, 242, 232] : t < 0.78 ? [246, 214, 84] : t < 0.9 ? [214, 128, 188] : [128, 156, 224];
    const n = 1 + Math.floor(R() * 4);
    for (let k = 0; k < n; k++) {
      const fx = x + Math.floor(R() * 7) - 3, fy = y + Math.floor(R() * 5) - 2;
      B.put(fx, fy + 1, [70, 104, 44]);
      B.put(fx, fy, col);
    }
  }

  // Feldraine: hohes Gras, Mohn und Kornblumen
  for (const f of FIELDS) {
    for (let y = f.y - 8; y < f.y + f.h + 8; y++) for (let x = f.x - 8; x < f.x + f.w + 8; x++) {
      let dd;
      if (f.poly) {
        if (inPoly(f.poly, x + 0.5, y + 0.5)) continue;
        dd = Math.ceil(polyDist(f.poly, x + 0.5, y + 0.5));
        if (dd > 8) continue;
      } else {
        if (x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h) continue;
        dd = Math.max(f.x - x, x - (f.x + f.w - 1), f.y - y, y - (f.y + f.h - 1));
      }
      const n = hash(x, y, 3);
      if (dd <= 2) B.put(x, y, n < 0.4 ? [96, 82, 54] : n < 0.75 ? [72, 96, 44] : [84, 110, 50]);
      else if (dd <= 8) {
        let c = n < 0.3 ? [74, 104, 46] : n > 0.86 ? [118, 148, 64] : [88, 118, 52];
        if (dd <= 5 && hash(x, y, 33) > 0.985) c = [200, 52, 40];
        else if (dd <= 5 && hash(x, y, 34) > 0.99) c = [90, 120, 210];
        B.put(x, y, c);
      }
    }
  }

  drawPond(B);
  drawRoads(B);
  const cp = creekPoints();
  drawCreek(B, cp);
  drawBridge(B);
  drawYard(B);
  drawChapel(B);
  drawTrees(B, cp);
  drawExtras(B);
  return B.flush();
}

// ---------- Wege ----------
function trackColor(x, y, a) {
  // a = Abstand von der Wegmitte (px); Grasnarbe in der Mitte, zwei Fahrspuren
  const n = hash(x, y, 12), m = hash(x, y, 13);
  a = Math.abs(a);
  if (a <= 3) return n < 0.55 ? [96, 128, 56] : n < 0.8 ? [112, 140, 62] : [150, 128, 88];
  if (a <= 10) {
    if (m > 0.95) return [208, 196, 170];   // Kiesel
    if (m < 0.05) return [118, 98, 70];
    const rut = a === 6 || a === 7 ? -10 : 0;
    return n < 0.25 ? shade([164, 136, 96], rut) : n > 0.85 ? shade([196, 170, 126], rut) : shade([180, 152, 110], rut);
  }
  if (a <= 12) return n < 0.5 ? [150, 132, 92] : [104, 128, 58];
  return n < 0.5 ? [80, 108, 48] : [90, 118, 52];
}

function drawRoads(B) {
  const y0 = BORDER - 30, y1 = WORLD_H - BORDER + 30;
  for (let y = y0; y < y1; y++) for (let x = ROAD_X - ROAD_HALF; x <= ROAD_X + ROAD_HALF; x++) B.put(x, y, trackColor(x, y, x - ROAD_X));
  // Zufahrten zu den Feldern
  // Waldweg nach Osten und die Waldstraße
  for (let x = ROAD_X + ROAD_HALF - 1; x <= EAST_X + ROAD_HALF; x++) for (let y = FOREST_Y - ROAD_HALF; y <= FOREST_Y + ROAD_HALF; y++) B.put(x, y, trackColor(x, y, y - FOREST_Y));
  for (let y = EAST_Y0 - ROAD_HALF; y <= EAST_Y1 + ROAD_HALF; y++) for (let x = EAST_X - ROAD_HALF; x <= EAST_X + ROAD_HALF; x++) {
    if (Math.abs(y - FOREST_Y) <= ROAD_HALF - 2) continue;
    // abgerundete Enden (Wendeplatz)
    const ey = y < EAST_Y0 ? EAST_Y0 - y : y > EAST_Y1 ? y - EAST_Y1 : 0;
    if (Math.hypot(x - EAST_X, ey) > ROAD_HALF + 0.5) continue;
    B.put(x, y, trackColor(x, y, x - EAST_X));
  }
  for (const f of FIELDS) {
    const xa = Math.min(f.ex, f.rx), xb = Math.max(f.ex, f.rx);
    for (let x = xa; x <= xb; x++) for (let y = f.ey - ROAD_HALF; y <= f.ey + ROAD_HALF; y++) {
      if (Math.abs(x - f.rx) <= ROAD_HALF - 2) continue;
      B.put(x, y, trackColor(x, y, y - f.ey));
    }
    // ausgefahrene Stelle für den Abfahrer
    for (let y = f.ey + 16; y < f.ey + 122; y++) for (let x = f.xv - 9; x <= f.xv + 9; x++) {
      const a = Math.abs(x - f.xv);
      if ((a === 4 || a === 5) && hash(x, y, 35) < 0.55) B.blend(x, y, [150, 128, 88], 0.5);
    }
  }
  // Hofgasse und Hinterweg bis zum Weg
  for (const yy of [YARD_Y, BACK_Y]) for (let x = YARD.x + YARD.w; x <= ROAD_X; x++) for (let y = yy - ROAD_HALF; y <= yy + ROAD_HALF; y++) {
    if (Math.abs(x - ROAD_X) <= ROAD_HALF - 2) continue;
    B.put(x, y, trackColor(x, y, y - yy));
  }
  // Kapellenweg (Kies)
  for (let x = ROAD_X + ROAD_HALF - 1; x < CHAPEL.x + 30; x++) for (let y = CHAPEL_Y - 7; y <= CHAPEL_Y + 7; y++) {
    const n = hash(x, y, 14), e = Math.abs(y - CHAPEL_Y) === 7;
    B.put(x, y, e ? [112, 128, 70] : n < 0.2 ? [160, 152, 138] : n > 0.9 ? [214, 208, 194] : [190, 182, 166]);
  }
}

function drawCreek(B, cp) {
  for (const [x, y] of cp) for (let dy = -11; dy <= 11; dy++) for (let dx = -11; dx <= 11; dx++) {
    const r = Math.hypot(dx, dy);
    if (r > 11 || r <= 7) continue;
    const px = Math.round(x + dx), py = Math.round(y + dy);
    const n = hash(px, py, 8);
    B.put(px, py, r > 9.5 ? (n < 0.5 ? [72, 100, 46] : [82, 110, 50]) : n < 0.4 ? [104, 92, 62] : n < 0.7 ? [86, 98, 56] : [122, 108, 74]);
  }
  for (const [x, y] of cp) for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) {
    const r = Math.hypot(dx, dy);
    if (r > 7) continue;
    const px = Math.round(x + dx), py = Math.round(y + dy);
    B.put(px, py, r < 2.6 ? [52, 96, 140] : r < 4.8 ? [62, 112, 156] : r < 6.2 ? [78, 132, 170] : [110, 150, 168]);
  }
  for (let i = 0; i < cp.length; i += 3) {
    const [x, y] = cp[i];
    const h = hash(Math.round(x), 0, 9);
    if (h > 0.82) { B.put(x + (h * 8 - 4), y - 1, [186, 218, 236]); B.put(x + (h * 8 - 3), y - 1, [160, 200, 226]); }
    if (h < 0.05) { B.put(x + 7, y + 6, [140, 136, 126]); B.put(x + 8, y + 6, [168, 164, 152]); B.put(x + 7, y + 7, [108, 104, 96]); }
    if (h > 0.4 && h < 0.47) for (let k = 0; k < 5; k++) { // Schilf
      const sx = Math.round(x - 6 + k * 1.5), sy = Math.round(y + (h < 0.43 ? -9 : 8));
      B.put(sx, sy, [58, 86, 40]); B.put(sx, sy - 1, [76, 104, 46]); B.put(sx, sy - 2, [96, 120, 54]);
      if (k === 2) B.put(sx, sy - 3, [112, 82, 50]);
    }
  }
}

function drawBridge(B) {
  const cy = Math.round(creekYAt(ROAD_X));
  const y0 = cy - 17, y1 = cy + 17;
  B.shadowRect(ROAD_X - ROAD_HALF - 2, y0 + 2, ROAD_HALF * 2 + 7, y1 - y0 + 2, 0.4);
  for (let y = y0; y < y1; y++) for (let x = ROAD_X - ROAD_HALF - 1; x <= ROAD_X + ROAD_HALF + 1; x++) {
    const e = Math.abs(x - ROAD_X);
    let c;
    if (e >= ROAD_HALF) c = (y - y0) % 6 === 0 ? [54, 40, 28] : e === ROAD_HALF + 1 ? [80, 60, 40] : [118, 88, 58];
    else {
      const plank = (y - y0) % 4 === 3;
      const n = hash(x, y, 15);
      c = plank ? [92, 66, 44] : n < 0.25 ? [138, 102, 66] : n > 0.9 ? [176, 136, 92] : [156, 118, 78];
      if (!plank && (x === ROAD_X - 7 || x === ROAD_X + 7) && hash(0, y, 16) < 0.5) c = [70, 52, 36]; // Nägel
    }
    B.put(x, y, c);
  }
}

function drawPond(B) {
  const P = POND;
  for (let y = -P.ry - 10; y <= P.ry + 10; y++) for (let x = -P.rx - 10; x <= P.rx + 10; x++) {
    const wob = (smoothNoise(P.x + x, P.y + y, 9, 22) - 0.5) * 0.18;
    const e = (x * x) / (P.rx * P.rx) + (y * y) / (P.ry * P.ry) + wob;
    const px = P.x + x, py = P.y + y;
    const n = hash(px, py, 21);
    if (e <= 1) {
      const depth = 1 - e;
      let c = depth > 0.6 ? [44, 88, 128] : depth > 0.35 ? [56, 104, 146] : depth > 0.12 ? [70, 122, 160] : [92, 140, 166];
      if (n > 0.992) c = [196, 224, 238];
      if (hash(Math.round(px / 2), py, 23) > 0.96 && depth > 0.2) c = shade(c, 22);
      B.put(px, py, c);
    } else if (e <= 1.22) B.put(px, py, n < 0.3 ? [120, 108, 76] : n < 0.6 ? [138, 124, 88] : [94, 104, 58]);
  }
  // Seerosen
  const R = rng(91);
  for (let i = 0; i < 9; i++) {
    const a = R() * Math.PI * 2, r = 0.55 + R() * 0.3;
    const cx = Math.round(P.x + Math.cos(a) * P.rx * r), cy = Math.round(P.y + Math.sin(a) * P.ry * r);
    for (let y = -2; y <= 2; y++) for (let x = -3; x <= 3; x++) if (x * x / 9 + y * y / 4 <= 1 && !(x === 1 && y === 0)) B.put(cx + x, cy + y, (x + y) < 0 ? [96, 156, 74] : [74, 132, 60]);
    if (R() < 0.5) { B.put(cx - 1, cy - 1, [244, 228, 236]); B.put(cx, cy - 1, [236, 160, 190]); }
  }
  // Schilf am Ufer
  for (let i = 0; i < 60; i++) {
    const a = R() * Math.PI * 2;
    const cx = Math.round(P.x + Math.cos(a) * (P.rx + 2)), cy = Math.round(P.y + Math.sin(a) * (P.ry + 2));
    for (let k = 0; k < 4; k++) {
      const sx = cx + Math.floor(R() * 5) - 2, sy = cy + Math.floor(R() * 4) - 2;
      B.put(sx, sy, [60, 88, 40]); B.put(sx, sy - 1, [82, 110, 48]); B.put(sx, sy - 2, [104, 128, 58]);
      if (R() < 0.3) B.put(sx, sy - 3, [118, 84, 48]);
    }
  }
  // Steg
  const sx = P.x + P.rx - 28, sy = P.y - 6;
  B.shadowRect(sx + 2, sy + 2, 30, 10, 0.35);
  for (let y = sy; y < sy + 9; y++) for (let x = sx; x < sx + 30; x++) {
    const plank = (x - sx) % 4 === 3;
    B.put(x, y, plank ? [88, 64, 42] : hash(x, y, 24) < 0.3 ? [140, 104, 68] : [158, 120, 80]);
  }
  for (const [px, py] of [[sx, sy - 1], [sx, sy + 9], [sx + 14, sy - 1], [sx + 14, sy + 9]]) B.rect(px, py, 2, 2, [60, 44, 30]);
  // Bank am Teich
  const bx = P.x - 30, by = P.y - P.ry - 26;
  B.shadowRect(bx + 2, by + 3, 22, 7, 0.3);
  B.rect(bx, by, 22, 3, [140, 100, 62]); B.rect(bx, by + 4, 22, 3, [128, 90, 56]);
  B.rect(bx + 2, by - 1, 2, 9, [70, 50, 34]); B.rect(bx + 18, by - 1, 2, 9, [70, 50, 34]);
}

// ---------- Hof ----------
function roofRect(B, x, y, w, h, light, dark, line, ridge, opts = {}) {
  B.shadowRect(x + 5, y + 6, w, h, 0.38);
  const mid = Math.floor(h / 2);
  const L = hex(light), D = hex(dark), Ln = hex(line), Rg = hex(ridge);
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const top = yy < mid;
    const row = top ? yy : yy - mid;
    let c = top ? L : D;
    if (opts.tiles) {
      if (row % 4 === 3) c = Ln;
      else if ((xx + (Math.floor(row / 4) % 2) * 3) % 6 === 0) c = shade(c, -14);
    } else if (opts.sheet) {
      if (xx % 4 === 0) c = shade(c, -18); else if (xx % 4 === 1) c = shade(c, 10);
    }
    const n = hash(x + xx, y + yy, 30);
    if (n > 0.985) c = shade(c, -24);
    if (opts.moss && smoothNoise(x + xx, y + yy, 5, 31) > 0.8 && hash(x + xx, y + yy, 37) < 0.7) c = [c[0] - 16, c[1] - 2, c[2] - 18];
    if (opts.rust && smoothNoise(x + xx, y + yy, 4, 32) > 0.84 && hash(x + xx, y + yy, 38) < 0.6) c = [c[0] + 12, c[1] - 8, c[2] - 20];
    B.put(x + xx, y + yy, c);
  }
  for (let xx = 0; xx < w; xx++) { B.put(x + xx, y + mid - 1, Rg); B.put(x + xx, y + mid, shade(Rg, -26)); }
  for (let yy = 0; yy < h; yy++) { B.put(x, y + yy, Ln); B.put(x + w - 1, y + yy, shade(Ln, -14)); }
  for (let xx = 0; xx < w; xx++) B.put(x + xx, y + h - 1, shade(D, -30));
}

function drawYard(B) {
  const Y = YARD;
  // Kies
  for (let y = Y.y; y < Y.y + Y.h; y++) for (let x = Y.x; x < Y.x + Y.w; x++) {
    const n = hash(x, y, 4), p = smoothNoise(x, y, 14, 5);
    let c = n < 0.16 ? [148, 140, 124] : n > 0.92 ? [204, 196, 178] : [176, 168, 150];
    if (p > 0.7) c = shade(c, -10);
    B.put(x, y, c);
  }
  // Betonfläche mit Fugen und Ölflecken
  const cx0 = Y.x, cy0 = 316, cx1 = Y.x + Y.w, cy1 = Y.y + Y.h;
  for (let y = cy0; y < cy1; y++) for (let x = cx0; x < cx1; x++) {
    const seam = (x - cx0) % 40 === 0 || (y - cy0) % 40 === 0;
    const n = hash(x, y, 6), p = smoothNoise(x, y, 18, 7);
    let c = seam ? [138, 136, 130] : n < 0.08 ? [160, 158, 152] : n > 0.95 ? [196, 194, 188] : [182, 180, 174];
    if (!seam && p > 0.72) c = shade(c, -8);
    B.put(x, y, c);
  }
  // Gelbe Randlinien: Stellplätze (oben) und Geräte-Reihe (unten), Fahrspuren dazwischen frei
  for (let x = STALL_X0; x < STALL_X1; x++) { if ((x >> 2) % 2 === 0) B.put(x, PARK_Y + 16, [214, 180, 72]); }
  for (let x = SLOT_X0; x < SLOT_X1; x++) { if ((x >> 2) % 2 === 0) { B.put(x, SLOT_HITCH_Y + 22, [214, 180, 72]); B.put(x, YARD_Y + 24, [214, 180, 72]); } }
  // Reifenspuren und Ölflecken
  for (let i = 0; i < 26; i++) {
    const ox = STALL_X0 + 10 + hash(i, 1, 9) * (STALL_X1 - STALL_X0 - 20), oy = PARK_Y - 4 + hash(i, 2, 9) * 10;
    for (let y = -4; y <= 4; y++) for (let x = -5; x <= 5; x++) if (smoothNoise(ox + x, oy + y, 3, 8) > 0.6) B.blend(ox + x, oy + y, [70, 66, 60], 0.3);
  }

  // Wohnhaus (rote Ziegel, Gauben, Schornstein)
  roofRect(B, 185, 148, 96, 74, '#b4523c', '#8e3c2c', '#6e2e22', '#cc6a52', { tiles: true, moss: true });
  B.rect(205, 156, 12, 12, [214, 206, 190]); B.rect(205, 156, 12, 2, [110, 48, 36]); B.rect(207, 160, 8, 6, [120, 168, 196]); B.rect(210, 160, 2, 6, [200, 196, 186]);
  B.rect(244, 156, 12, 12, [214, 206, 190]); B.rect(244, 156, 12, 2, [110, 48, 36]); B.rect(246, 160, 8, 6, [120, 168, 196]); B.rect(249, 160, 2, 6, [200, 196, 186]);
  B.shadowRect(262, 194, 9, 8, 0.4); B.rect(258, 190, 9, 9, [140, 74, 58]); B.rect(259, 191, 7, 7, [60, 46, 40]); B.rect(259, 190, 7, 1, [176, 104, 84]);
  B.rect(222, 196, 14, 9, [120, 168, 196]); B.rect(222, 196, 14, 1, [86, 92, 100]); // Dachfenster
  // Garten
  for (let y = 232; y < 302; y++) for (let x = 185; x < 282; x++) {
    const n = hash(x, y, 31);
    const bed = (x - 192) % 14 < 9 && x >= 192 && x < 270 && y > 240 && y < 294;
    let c = n < 0.5 ? [108, 144, 64] : [98, 136, 60];
    if (bed) {
      c = n < 0.4 ? [94, 68, 44] : [110, 80, 52];
      const plantRow = (y - 242) % 5 === 0;
      if (plantRow && ((x * 3 + y) % 4 !== 0)) c = (x + y) % 7 === 0 ? [200, 70, 50] : n > 0.6 ? [126, 176, 80] : [96, 150, 62];
    }
    B.put(x, y, c);
  }
  for (let x = 185; x < 282; x += 5) { B.rect(x, 230, 2, 3, [92, 66, 42]); B.rect(x, 301, 2, 3, [92, 66, 42]); }
  B.rect(185, 231, 97, 1, [150, 118, 80]); B.rect(185, 302, 97, 1, [150, 118, 80]);
  for (let y = 236; y < 300; y++) B.put(276, y, hash(0, y, 36) < 0.5 ? [196, 188, 170] : [178, 170, 152]);
  // Scheune (Wellblech)
  roofRect(B, 300, 148, 182, 94, '#a2a8ae', '#848a92', '#5c6268', '#c2c6ca', { sheet: true, rust: true });
  for (const sx of [330, 380, 430]) { B.rect(sx, 158, 10, 14, [190, 214, 228]); B.rect(sx, 158, 10, 1, [110, 120, 130]); B.rect(sx + 4, 158, 2, 14, [150, 170, 184]); }
  // Maschinenhalle (Holz, offen nach Süden)
  roofRect(B, 300, 252, 182, 56, '#8e6a46', '#76563a', '#54402a', '#a8845c', { sheet: true, moss: true });
  for (let x = 300; x < 482; x++) for (let y = 308; y < 314; y++) B.blend(x, y, [24, 20, 16], 0.55);
  for (let x = 304; x < 482; x += 45) B.rect(x, 306, 4, 8, [60, 44, 30]);
  // Strohballen-Stapel
  for (let i = 0; i < 9; i++) for (let j = 0; j < 2; j++) baleAt(B, 498 + j * 11, 156 + i * 10);
  // Silos mit Laufsteg
  const silo = (cx, cy, r) => {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) B.blend(cx + x + 6, cy + y + 7, [20, 26, 14], 0.38);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const dd = Math.hypot(x, y);
      if (dd > r) continue;
      const ring = Math.floor(dd / 2.5);
      const lit = (-x - y) / (r * 1.4);
      let c = ring % 2 ? [182, 186, 192] : [196, 200, 206];
      c = shade(c, Math.round(lit * 34));
      if (dd > r - 1.2) c = [110, 114, 120];
      if (Math.abs(Math.atan2(y, x) * 12 / Math.PI % 1) < 0.08 && dd > 4) c = shade(c, -12); // Rippen
      B.put(cx + x, cy + y, c);
    }
    B.rect(cx - 2, cy - 2, 5, 5, [120, 124, 130]); B.rect(cx - 1, cy - 1, 3, 3, [84, 88, 94]);
  };
  B.rect(560, 192, 70, 4, [96, 100, 106]); B.rect(560, 193, 70, 2, [140, 144, 150]);
  silo(560, 194, 28);
  silo(630, 194, 28);
  for (let y = 222; y < 262; y += 3) B.rect(584, y, 4, 1, [90, 94, 100]);
  // Trocknung / Annahme
  roofRect(B, 528, 250, 140, 52, '#8c9298', '#727880', '#555a60', '#a8adb2', { sheet: true });
  B.rect(594, 302, 4, 82, [96, 100, 106]); B.rect(595, 302, 2, 82, [150, 154, 160]);
  for (let y = YARD_Y - 16; y <= YARD_Y - 1; y++) for (let x = SILO_POS.x - 13; x <= SILO_POS.x + 13; x++) {
    const edge = y === YARD_Y - 16 || y === YARD_Y - 1 || Math.abs(x - SILO_POS.x) === 13;
    B.put(x, y, edge ? [90, 94, 100] : (x % 2 === 0 ? [44, 46, 50] : [74, 78, 84]));
  }
  // Zaun um den Hof
  const post = [86, 62, 40], rail = [150, 118, 80];
  for (let x = Y.x; x < Y.x + Y.w; x++) { B.put(x, Y.y - 1, rail); if (x % 8 === 0) B.rect(x, Y.y - 2, 2, 3, post); }
  for (let y = Y.y; y < Y.y + Y.h; y++) {
    B.put(Y.x - 1, y, rail); if (y % 8 === 0) B.rect(Y.x - 2, y, 3, 2, post);
    if (Math.abs(y - YARD_Y) > 22 && Math.abs(y - BACK_Y) > 22) { B.put(Y.x + Y.w, y, rail); if (y % 8 === 0) B.rect(Y.x + Y.w - 1, y, 3, 2, post); }
  }
  for (let x = Y.x; x < Y.x + Y.w; x++) { B.put(x, Y.y + Y.h, rail); if (x % 8 === 0) B.rect(x, Y.y + Y.h - 1, 2, 3, post); }
  // Hundehütte, Blumenkübel
  B.shadowRect(294, 216, 12, 10, 0.3); B.rect(290, 212, 12, 10, [120, 70, 44]); B.rect(290, 216, 12, 2, [90, 52, 34]);
  for (const [px, py] of [[188, 226], [276, 226]]) { B.rect(px, py, 5, 5, [150, 96, 60]); B.put(px + 1, py + 1, [210, 60, 60]); B.put(px + 3, py + 2, [240, 200, 70]); B.put(px + 2, py + 3, [90, 140, 60]); }
}

function baleAt(B, x, y) {
  const P = [[0, 0, 0, 1, 1, 1, 0, 0, 0], [0, 1, 2, 2, 2, 2, 2, 1, 0], [0, 2, 2, 3, 3, 3, 2, 2, 1], [1, 2, 3, 2, 2, 2, 3, 2, 1], [1, 2, 3, 2, 4, 2, 3, 2, 1],
    [1, 2, 3, 2, 2, 2, 3, 2, 1], [0, 2, 2, 3, 3, 3, 2, 2, 1], [0, 1, 2, 2, 2, 2, 2, 1, 0], [0, 0, 1, 1, 1, 1, 1, 0, 0]];
  const C = [null, [156, 124, 58], [214, 182, 98], [236, 210, 136], [176, 142, 70]];
  for (let yy = 0; yy < 9; yy++) for (let xx = 0; xx < 9; xx++) if (P[yy][xx]) B.blend(x + xx + 2, y + yy + 2, [20, 26, 14], 0.3);
  for (let yy = 0; yy < 9; yy++) for (let xx = 0; xx < 9; xx++) if (P[yy][xx]) B.put(x + xx, y + yy, C[P[yy][xx]]);
}

function drawChapel(B) {
  const C = CHAPEL;
  // Friedhofsmauer
  for (let y = C.y; y < C.y + C.h; y++) for (let x = C.x; x < C.x + C.w; x++) {
    const wall = x < C.x + 3 || x >= C.x + C.w - 3 || y < C.y + 3 || y >= C.y + C.h - 3;
    const gate = x < C.x + 3 && Math.abs(y - CHAPEL_Y) <= 6;
    const n = hash(x, y, 40);
    if (wall && !gate) B.put(x, y, n < 0.3 ? [140, 136, 124] : n > 0.85 ? [184, 180, 168] : [162, 158, 146]);
    else B.put(x, y, n < 0.5 ? [104, 140, 64] : [96, 132, 60]);
  }
  for (let x = C.x; x < C.x + C.w; x++) B.blend(x, C.y + C.h, [20, 26, 14], 0.35);
  // Kiesweg zur Kapelle
  for (let x = C.x; x < C.x + 34; x++) for (let y = CHAPEL_Y - 5; y <= CHAPEL_Y + 5; y++) B.put(x, y, hash(x, y, 41) < 0.3 ? [168, 160, 146] : [192, 184, 168]);
  // Gräber
  for (let i = 0; i < 16; i++) {
    const gx = C.x + 96 + (i % 4) * 12, gy = C.y + 14 + Math.floor(i / 4) * 25;
    B.shadowRect(gx + 1, gy + 1, 7, 3, 0.35);
    B.rect(gx, gy, 7, 3, [176, 174, 166]); B.rect(gx, gy, 7, 1, [206, 204, 196]);
    for (let y = gy + 4; y < gy + 15; y++) for (let x = gx; x < gx + 7; x++) {
      const n = hash(x, y, 42);
      B.put(x, y, n > 0.86 ? [220, 80, 70] : n > 0.78 ? [240, 220, 90] : n < 0.4 ? [70, 106, 50] : [86, 124, 56]);
    }
  }
  // Kapelle
  roofRect(B, C.x + 40, C.y + 34, 50, 40, '#a04a38', '#7c382a', '#5e2a20', '#c06450', { tiles: true, moss: true });
  // Turm mit Spitzdach (von oben)
  const tx = C.x + 22, ty = C.y + 41, t = 22;
  B.shadowRect(tx + 6, ty + 7, t, t, 0.4);
  for (let yy = 0; yy < t; yy++) for (let xx = 0; xx < t; xx++) {
    const a = xx < yy ? (xx + yy < t - 1 ? 'L' : 'B') : (xx + yy < t - 1 ? 'T' : 'R');
    let c = { L: [72, 80, 90], T: [108, 118, 128], R: [58, 64, 72], B: [46, 50, 58] }[a];
    if ((xx + yy) % 4 === 0) c = shade(c, -8);
    B.put(tx + xx, ty + yy, c);
  }
  B.put(tx + 10, ty + 10, [232, 200, 96]); B.put(tx + 11, ty + 11, [232, 200, 96]); B.put(tx + 11, ty + 10, [250, 226, 130]);
}

// ---------- Bäume & Büsche ----------
const TREE_PAL = {
  oak: [[34, 62, 30], [46, 80, 38], [60, 100, 46], [80, 124, 56], [106, 146, 68]],
  beech: [[40, 66, 30], [56, 88, 38], [74, 110, 46], [96, 134, 56], [126, 158, 70]],
  fir: [[22, 46, 34], [30, 60, 44], [40, 76, 54], [56, 96, 66], [78, 118, 82]],
  bush: [[42, 72, 34], [56, 92, 42], [72, 112, 50], [92, 134, 60], [118, 156, 72]],
  apple: [[44, 74, 34], [58, 94, 42], [76, 116, 50], [98, 138, 60], [122, 160, 72]],
};

function drawTrees(B, cp) {
  const R = rng(42);
  const trees = [];
  const ok = (x, y, r) => !inField(x, y, r + 6) && !nearRoad(x, y, r + 3) && !inYard(x, y, r + 4) &&
    !inRect(x, y, CHAPEL, r + 3) &&
    ((x - POND.x) ** 2) / ((POND.rx + r + 10) ** 2) + ((y - POND.y) ** 2) / ((POND.ry + r + 10) ** 2) > 1 &&
    !cp.some(([cx, cy]) => Math.abs(cx - x) < r + 12 && Math.abs(cy - y) < r + 12);

  // Waldgürtel
  for (let i = 0; i < 9000; i++) {
    const x = R() * WORLD_W, y = R() * WORLD_H;
    if (!inBorder(x, y)) continue;
    const r = 12 + Math.floor(R() * 13);
    if (ok(x, y, 0)) trees.push({ x, y, r, kind: R() < 0.42 ? 'fir' : R() < 0.5 ? 'beech' : 'oak' });
  }
  // Waldrand-Büsche
  for (let i = 0; i < 4200; i++) {
    const x = R() * WORLD_W, y = R() * WORLD_H;
    const e = edgeDist(x, y);
    if (e < BORDER - 6 || e > BORDER + 16) continue;
    const r = 5 + Math.floor(R() * 6);
    if (ok(x, y, r)) trees.push({ x, y, r, kind: 'bush' });
  }
  // Bäume am Bach
  for (let i = 0; i < cp.length; i += 14) {
    if (R() < 0.4) {
      const [x, y] = cp[i];
      const r = 9 + Math.floor(R() * 10);
      const tx = x + (R() - 0.5) * 30, ty = y + (R() < 0.5 ? -1 : 1) * (14 + r + R() * 10);
      if (ok(tx, ty, r)) trees.push({ x: tx, y: ty, r, kind: R() < 0.7 ? 'oak' : 'bush' });
    }
  }
  // einzelne Bäume und Büsche in der Wiese
  for (let i = 0; i < 1300; i++) {
    const x = R() * WORLD_W, y = R() * WORLD_H, r = 5 + Math.floor(R() * 16);
    if (ok(x, y, r)) trees.push({ x, y, r, kind: r < 9 ? 'bush' : R() < 0.15 ? 'fir' : R() < 0.5 ? 'beech' : 'oak' });
  }
  // Hofbäume, Kapellen-Linden, Teich
  trees.push({ x: 196, y: 316, r: 16, kind: 'oak' }, { x: 300, y: 120, r: 13, kind: 'beech' });
  trees.push({ x: 238, y: 286, r: 7, kind: 'apple' }, { x: 258, y: 268, r: 6, kind: 'apple' });
  trees.push({ x: CHAPEL.x + 18, y: CHAPEL.y + 18, r: 15, kind: 'oak' }, { x: CHAPEL.x + 20, y: CHAPEL.y + 100, r: 14, kind: 'oak' });
  trees.push({ x: POND.x - 100, y: POND.y - 20, r: 18, kind: 'oak' }, { x: POND.x + 96, y: POND.y + 18, r: 12, kind: 'beech' });

  // Schatten zuerst, dann Kronen von hinten nach vorne
  for (const t of trees) treeShadow(B, Math.round(t.x), Math.round(t.y), t.r);
  trees.sort((a, b) => a.y - b.y);
  for (const t of trees) drawTree(B, Math.round(t.x), Math.round(t.y), t.r, t.kind);
}

function treeShadow(B, cx, cy, r) {
  const ox = Math.round(r * 0.55), oy = Math.round(r * 0.7);
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
    if (x * x + y * y > r * r) continue;
    B.blend(cx + x + ox, cy + y + oy, [16, 26, 12], 0.34);
  }
}

function drawTree(B, cx, cy, r, kind) {
  const pal = TREE_PAL[kind];
  const sc = kind === 'bush' ? 2.2 : r > 16 ? 4.2 : 3.2;
  for (let y = -r - 1; y <= r + 1; y++) for (let x = -r - 1; x <= r + 1; x++) {
    let dd = Math.hypot(x, y);
    const ang = Math.atan2(y, x);
    if (kind === 'fir') dd *= 1 + 0.13 * Math.cos(ang * 9 + dd * 0.5);
    else dd += (smoothNoise(cx + x, cy + y, sc, 17) - 0.5) * r * 0.32;
    if (dd > r) continue;
    let v;
    if (kind === 'fir') {
      const tier = (Math.floor(dd / 3) % 2) * 0.12;
      v = (-x - y) / (r * 1.6) + (1 - dd / r) * 0.6 + tier + (hash(cx + x, cy + y, 7) - 0.5) * 0.25;
    } else {
      const a = smoothNoise(cx + x - 1, cy + y - 1, sc, 18), b = smoothNoise(cx + x + 1, cy + y + 1, sc, 18);
      const hgt = Math.sqrt(Math.max(0, 1 - (dd / r) ** 2));
      v = (-x - y) / (r * 2.2) + hgt * 0.45 + (a - b) * 2.6 + (hash(cx + x, cy + y, 7) - 0.5) * 0.18;
    }
    let k = v > 0.62 ? 4 : v > 0.36 ? 3 : v > 0.1 ? 2 : v > -0.2 ? 1 : 0;
    if (dd > r - 1.1 && k > 1) k--;
    let c = pal[k];
    if (kind === 'apple' && hash(cx + x, cy + y, 19) > 0.93 && k > 1) c = [204, 58, 44];
    B.put(cx + x, cy + y, c);
  }
  if (kind === 'fir') { B.put(cx, cy, pal[4]); B.put(cx - 1, cy, pal[3]); }
}

function drawExtras(B) {
  // Hochsitz am Waldrand
  const hx = 1418, hy = 1280;
  B.shadowRect(hx + 4, hy + 6, 14, 14, 0.4);
  B.rect(hx, hy, 14, 14, [96, 70, 46]); B.rect(hx + 1, hy + 1, 12, 6, [132, 98, 64]); B.rect(hx + 1, hy + 7, 12, 6, [112, 82, 54]);
  for (let y = hy + 14; y < hy + 30; y += 3) B.rect(hx + 5, y, 4, 1, [110, 80, 52]);
  // Wegkreuz an der Hofeinfahrt
  B.rect(ROAD_X - ROAD_HALF - 14, YARD_Y - 34, 3, 12, [92, 66, 44]); B.rect(ROAD_X - ROAD_HALF - 17, YARD_Y - 30, 9, 3, [92, 66, 44]);
  // Holzstapel im Wald
  const wx = 1440, wy = 2080;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) {
    const x = wx + j * 4, y = wy + i * 4;
    B.rect(x, y, 4, 4, [150, 112, 70]); B.put(x + 1, y + 1, [196, 160, 110]); B.put(x + 2, y + 2, [120, 88, 56]);
  }
}

// ---------- Feldoberflächen ----------
// desc: { s: 'stubble'|'cultivated'|'sown', crop, stage(0..4), fert, swath (Schwadbreite, 0 = keine) }
// u = Abstand zur Wegseite, v = Abstand zur Nordkante (Feldkoordinaten)
const VIS_HL = 40;
function surfaceColor(desc, x, y, f, u, v, dEdge) {
  const n = hash(x, y, 11);
  const de = dEdge != null ? dEdge : Math.min(u, v, f.w - 1 - u, f.h - 1 - v);
  const head = de < VIS_HL;
  const la = f.horiz ? v : u;               // Querkoordinate der Bahnen
  const row = head ? de : la;
  const rr = row % 3;
  const tu = (la - VIS_HL) % 90;
  const tram = !head && (tu === 44 || tu === 45 || tu === 53 || tu === 54);
  switch (desc.s) {
    case 'stubble': {
      if (desc.swath) {
        const sw = desc.swath, hw = Math.max(1, Math.ceil((HEADLAND_MIN - 3) / sw)) * sw;
        const off = de < hw ? de % sw : (la - hw) % sw;
        const dc = Math.abs(off - sw / 2);
        if (dc < 2.6) {
          const m = hash(x, y, 14);
          return m < 0.2 ? [192, 160, 90] : m > 0.8 ? [244, 222, 152] : dc < 1.2 ? [232, 206, 134] : [216, 186, 112];
        }
        if (dc < 3.6) return [150, 124, 76];
      }
      if (n < 0.05) return [128, 104, 66];
      if (n > 0.96) return [232, 210, 152];
      if (rr === 0) return n < 0.5 ? [164, 136, 84] : [176, 148, 92];
      return n < 0.35 ? [194, 166, 108] : n > 0.8 ? [212, 186, 126] : [202, 176, 116];
    }
    case 'cultivated': {
      const p = smoothNoise(x, y, 40, 20), t = smoothNoise(x, y, 3, 19) * 0.65 + n * 0.35;
      let c = t < 0.38 ? [98, 72, 48] : t < 0.62 ? [112, 84, 56] : [124, 94, 62];
      if (p > 0.62) c = shade(c, -8);
      if (hash(x, y, 25) > 0.9) c = [150, 116, 80];                 // Krümel, oben links beleuchtet
      else if (hash(x - 1, y - 1, 25) > 0.9) c = [78, 56, 38];       // Schatten darunter
      if ((row % 4) === 0 && n < 0.7) c = shade(c, -10);             // Spuren der Zinken
      if (hash(x, y, 26) > 0.99) c = [196, 172, 118];               // Strohreste
      return c;
    }
    case 'sown': {
      if (desc.fertDots && hash(x, y, 13) > 0.94) return [240, 240, 244];
      return cropColor(desc, x, y, n, rr, tram);
    }
  }
  return [255, 0, 255];
}

function cropColor(desc, x, y, n, rr, tram) {
  const soil = n < 0.3 ? [96, 70, 46] : n > 0.9 ? [138, 104, 70] : [114, 84, 56];
  const g = desc.fert ? 10 : 0;
  const wave = smoothNoise(x + y * 0.3, y, 34, 27);
  switch (desc.stage) {
    case 0:
      if (rr === 0) return n < 0.5 ? [88, 64, 42] : [80, 58, 38];
      return n > 0.94 ? [150, 116, 80] : soil;
    case 1:
      if (tram) return soil;
      if (rr === 0 && n > 0.4) return n > 0.85 ? [134, 180, 80] : [104, 150 + g, 62];
      return soil;
    case 2:
      if (tram) return soil;
      if (rr === 2 && n < 0.6) return soil;
      return n < 0.3 ? [72, 116 + g, 44] : n > 0.88 ? [128, 172, 76] : [88, 136 + g, 52];
    case 3:
      if (tram) return [88, 112, 52];
      if (desc.crop === 'raps') {
        if (hash(x, y, 28) > 0.42) return n < 0.3 ? [226, 196, 38] : n > 0.85 ? [252, 236, 104] : [240, 214, 52];
        return wave > 0.55 ? [118, 146, 52] : [100, 130, 48];
      }
      return wave > 0.72 ? [100, 144 + g, 58] : n < 0.35 ? [74, 116 + g, 46] : n > 0.88 ? [136, 172, 76] : [92, 138 + g, 54];
    default: {
      const ripe = CROPS[desc.crop].ripe;
      const ear = hash(x, y >> 1, 29) > 0.6;
      const w = wave > 0.7 ? 8 : wave < 0.3 ? -6 : 0;
      if (ripe === 'wheat') {
        if (tram) return [170, 136, 72];
        if (rr === 0 && n < 0.4) return shade([184, 144, 62], w);
        return shade(n < 0.2 ? [196, 154, 62] : n > 0.9 ? [242, 214, 128] : ear ? [228, 190, 94] : [214, 174, 80], w);
      }
      if (ripe === 'barley') {
        if (tram) return [180, 160, 100];
        if (rr === 0 && n < 0.4) return shade([196, 178, 116], w);
        return shade(n < 0.2 ? [204, 186, 122] : n > 0.9 ? [246, 234, 182] : ear ? [234, 218, 156] : [222, 206, 142], w);
      }
      if (tram) return [84, 76, 44];
      return shade(n < 0.3 ? [98, 90, 52] : n > 0.9 ? [150, 138, 86] : ear ? [130, 120, 70] : [116, 108, 60], Math.round(w * 0.6));
    }
  }
}

// ---------- Fahrzeug-Sprites (Draufsicht, Fahrtrichtung nach rechts) ----------
const VPAL = {
  K: '#1b1917', k: '#3f3a34', G: '#2f5a2a', g: '#4d8a3c', l: '#78b058', w: '#eceee6', W: '#c9cdc4',
  c: '#26313c', y: '#fff0a8', e: '#23262a', o: '#ff9a2a', s: '#a2a8b0', S: '#5e646c', m: '#7c8288',
};
const spriteCache = {};

function canvasOf(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function px(ctx, col, x, y, w = 1, h = 1) { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); }

function mapSprite(rows, pal = VPAL) {
  const c = canvasOf(Math.max(...rows.map((r) => r.length)), rows.length);
  const ctx = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') px(ctx, pal[ch], x, y); }));
  return c;
}
// Silhouette für Schatten
function shadowOf(sp) {
  if (sp._sh) return sp._sh;
  const c = canvasOf(sp.width, sp.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(sp, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  return (sp._sh = c);
}

// Traktor 26 × 14, Mitte bei (13, 7); zwei Bilder für die Reifenprofile
function tractorSprite(frame = 0) {
  const key = 'tractor' + frame;
  if (spriteCache[key]) return spriteCache[key];
  const tread = (s) => frame ? s.replace(/[Kk]/g, (ch) => (ch === 'K' ? 'k' : 'K')) : s;
  return (spriteCache[key] = mapSprite([
    tread('..KkKkKkKk................'),
    tread('..KKKKKKKK......KkKkK.....'),
    tread('..KkKkKkKk......KKKKK.....'),
    '.GGGGGGGGGG...............',
    '.GccccccccGGGGsGGGGGGGGG..',
    '.GcwwwwwwcGglllllllllllGy.',
    'eGcwWWWWwcGgggggggggggge..',
    'eGcwWWoWwcGgggggggggggge..',
    '.GcwwwwwwcGglllllllllllGy.',
    '.GccccccccGGGGGGGGGGGGGG..',
    '.GGGGGGGGGG...............',
    tread('..KkKkKkKk......KKKKK.....'),
    tread('..KKKKKKKK......KkKkK.....'),
    tread('..KkKkKkKk................'),
  ]));
}

// Mähdrescher: Körper 46 × 18 + Schneidwerk (Breite w, 9 tief) vorne. Mitte des Körpers bei x = 23.
const COMBINE_TANK = { x: 12, y: 5, w: 19, h: 8 };
function combineSprite(w, frame = 0) {
  const key = 'combine' + w + ':' + frame;
  if (spriteCache[key]) return spriteCache[key];
  const H = Math.max(18, w);
  const c = canvasOf(56, H);
  const ctx = c.getContext('2d');
  const oy = Math.floor((H - 18) / 2);
  const red = '#b8402e', redD = '#7e2a1e', redL = '#d4644c';
  const wheel = (x0, y0, len, wid) => {
    for (let x = 0; x < len; x++) for (let y = 0; y < wid; y++) px(ctx, (x + frame) % 2 ? VPAL.k : VPAL.K, x0 + x, y0 + y);
  };
  wheel(28, oy, 10, 3); wheel(28, oy + 15, 10, 3);
  wheel(4, oy + 1, 7, 2); wheel(4, oy + 15, 7, 2);
  px(ctx, redD, 1, oy + 3, 42, 12);
  px(ctx, red, 2, oy + 4, 40, 10);
  px(ctx, redL, 2, oy + 4, 40, 1);
  // Motor / Häcksler hinten
  for (let y = oy + 5; y < oy + 13; y += 2) px(ctx, '#3a2e2a', 3, y, 7, 1);
  px(ctx, '#2a2422', 0, oy + 5, 2, 8);
  // Korntank
  px(ctx, redD, COMBINE_TANK.x - 1, oy + COMBINE_TANK.y - 1, COMBINE_TANK.w + 2, COMBINE_TANK.h + 2);
  px(ctx, '#3a2c24', COMBINE_TANK.x, oy + COMBINE_TANK.y, COMBINE_TANK.w, COMBINE_TANK.h);
  // Abtankrohr (eingeklappt, linke Seite)
  px(ctx, VPAL.S, 6, oy + 3, 26, 2); px(ctx, VPAL.s, 6, oy + 3, 26, 1);
  // Kabine
  px(ctx, VPAL.c, 33, oy + 4, 9, 10);
  px(ctx, VPAL.w, 34, oy + 5, 7, 8); px(ctx, VPAL.W, 34, oy + 11, 7, 2);
  px(ctx, VPAL.o, 37, oy + 8, 1, 1);
  px(ctx, VPAL.y, 42, oy + 4, 1, 1); px(ctx, VPAL.y, 42, oy + 13, 1, 1);
  // Einzug
  px(ctx, '#4a4e54', 43, oy + 6, 3, 6);
  // Schneidwerk mit Haspel
  const hy = Math.floor((H - w) / 2);
  px(ctx, redD, 46, hy, 9, w);
  for (let y = hy + 1; y < hy + w - 1; y++) {
    const bat = (y + frame * 2) % 4 === 0;
    px(ctx, bat ? redL : red, 47, y, 5, 1);
  }
  px(ctx, '#2a2a2a', 53, hy, 1, w);
  for (let y = hy; y < hy + w; y += 2) px(ctx, VPAL.s, 54, y, 1, 1);
  px(ctx, '#c8ccd0', 46, hy, 9, 1); px(ctx, '#c8ccd0', 46, hy + w - 1, 9, 1);
  px(ctx, '#c8ccd0', 55, hy + 1, 1, 1); px(ctx, '#c8ccd0', 55, hy + w - 2, 1, 1);
  c.bodyOy = oy; c.cx = 23;
  return (spriteCache[key] = c);
}

// Angebaute Geräte: rechte Kante = Anbaupunkt am Traktor
// Gezogene Geräte: c.ax = Achse, rechte Kante = Zugmaul (Abstand TRAIL_LB)
function toolSprite(kind, w, load, level = 1) {
  const key = kind + w + ':' + (load ? Math.round(load * 6) : 0) + ':' + level;
  if (spriteCache[key]) return spriteCache[key];
  let c, ctx;
  const mid = (h) => Math.floor(h / 2);
  if (kind === 'grubber') {
    c = canvasOf(13, w); ctx = c.getContext('2d');
    for (let y = 0; y < w; y++) px(ctx, y % 2 ? '#3c4046' : '#5e646c', 0, y, 3, 1);
    px(ctx, '#284466', 3, 0, 2, w); px(ctx, '#3a5f8a', 3, 0, 1, w);
    for (let y = 1; y < w - 1; y += 3) { px(ctx, '#202224', 6, y, 2, 1); px(ctx, '#a2a8b0', 5, y, 1, 1); }
    for (let y = 2; y < w - 1; y += 3) { px(ctx, '#202224', 9, y, 2, 1); px(ctx, '#a2a8b0', 8, y, 1, 1); }
    px(ctx, '#284466', 10, 0, 1, w); px(ctx, '#3a5f8a', 11, 0, 1, w);
    px(ctx, '#5e646c', 12, mid(w) - 3, 1, 6);
  } else if (kind === 'seeder') {
    c = canvasOf(16, w); ctx = c.getContext('2d');
    for (let y = 0; y < w; y += 2) { px(ctx, '#202224', 0, y, 3, 1); px(ctx, '#5e646c', 3, y, 1, 1); }
    px(ctx, '#284466', 4, 0, 9, w);
    px(ctx, '#3a5f8a', 5, 1, 7, w - 2);
    px(ctx, '#9cc0e0', 6, 1, 5, w - 2);
    for (let y = 3; y < w - 2; y += 5) px(ctx, '#3a5f8a', 6, y, 5, 1);
    px(ctx, '#dfe8f0', 6, 1, 1, w - 2);
    px(ctx, '#5e646c', 13, 0, 1, w); px(ctx, '#7c8288', 14, mid(w) - 3, 2, 6);
  } else if (kind === 'spreader') {
    c = canvasOf(14, 14); ctx = c.getContext('2d');
    const disc = (cx, cy) => { px(ctx, '#5e646c', cx - 1, cy - 2, 3, 5); px(ctx, '#5e646c', cx - 2, cy - 1, 5, 3); px(ctx, '#a2a8b0', cx, cy, 1, 1); };
    disc(2, 3); disc(2, 10);
    px(ctx, '#a85a14', 4, 0, 9, 14); px(ctx, '#e08a28', 5, 1, 7, 12); px(ctx, '#f2f2f4', 6, 2, 5, 10);
    px(ctx, '#dcdce2', 7, 4, 3, 2); px(ctx, '#dcdce2', 8, 8, 2, 2);
    px(ctx, '#5e646c', 13, 5, 1, 4);
  } else if (kind === 'baler') {
    c = canvasOf(36, 16); ctx = c.getContext('2d');
    c.ax = 9;
    px(ctx, '#1b1917', 6, 0, 7, 2); px(ctx, '#1b1917', 6, 14, 7, 2);
    px(ctx, '#2f5a2a', 1, 2, 20, 12);
    px(ctx, '#dcd6c4', 2, 3, 18, 10);
    px(ctx, '#bfb8a4', 2, 9, 18, 4);
    for (let x = 3; x < 19; x += 4) px(ctx, '#a8a290', x, 3, 1, 10);
    px(ctx, '#2f5a2a', 0, 4, 2, 8);
    px(ctx, '#3c4046', 21, 1, 4, 14);
    for (let y = 2; y < 14; y += 2) px(ctx, '#a2a8b0', 22, y, 2, 1);
    px(ctx, '#5e646c', 25, 6, 8, 3); px(ctx, '#7c8288', 33, 7, 3, 2);
  } else if (kind === 'trailer') {
    c = canvasOf(55, 15); ctx = c.getContext('2d');
    c.ax = 20;
    for (const x0 of [14, 22]) { px(ctx, '#1b1917', x0, 0, 5, 1); px(ctx, '#1b1917', x0, 14, 5, 1); }
    const side = level === 1 ? ['#6e4a2c', '#8e6440'] : level === 2 ? ['#8a2e22', '#b0442e'] : ['#2f5a2a', '#4d8a3c'];
    px(ctx, side[0], 0, 1, 40, 13);
    px(ctx, side[1], 1, 1, 38, 1); px(ctx, side[1], 1, 13, 38, 1);
    px(ctx, '#3c2c1e', 1, 2, 38, 11);
    for (let x = 4; x < 38; x += 6) px(ctx, '#4a3826', x, 2, 1, 11);
    if (load > 0) {
      const f = Math.min(1, load);
      const lw = Math.round(36 * Math.min(1, f * 1.4)), lh = Math.max(3, Math.round(11 * Math.min(1, 0.4 + f)));
      const x0 = 2 + Math.floor((36 - lw) / 2), y0 = 2 + Math.floor((11 - lh) / 2);
      px(ctx, '#c49c42', x0, y0, lw, lh);
      px(ctx, '#d8b25a', x0 + 1, y0 + 1, lw - 2, lh - 2);
      px(ctx, '#ecd08a', x0 + 3, y0 + 2, Math.max(1, lw - 8), Math.max(1, lh - 5));
      for (let i = 0; i < lw * lh / 6; i++) px(ctx, i % 2 ? '#f4e0a0' : '#b88e3a', x0 + ((i * 7) % lw), y0 + ((i * 5) % lh));
    }
    px(ctx, '#5e646c', 40, 6, 12, 3); px(ctx, '#7c8288', 52, 7, 3, 1);
    px(ctx, '#5e646c', 40, 3, 4, 1); px(ctx, '#5e646c', 40, 11, 4, 1);
  }
  return (spriteCache[key] = c);
}

function baleSprite() {
  return spriteCache.bale || (spriteCache.bale = mapSprite([
    '...PPP...',
    '.PYhhhYP.',
    '.YhYYYhY.',
    'PhYPPPYhP',
    'PhYPdPYhP',
    'PhYPPPYhP',
    '.YhYYYhY.',
    '.PYhhhYP.',
    '...PPP...',
  ], { P: '#a8823e', Y: '#d8b25a', h: '#f0d88a', d: '#8a6a30' }));
}

// Kleine Bilder für Menüs
const iconCache = {};
function vehicleIcon(kind, m = 0) {
  const ck = kind + m;
  if (iconCache[ck]) return iconCache[ck];
  let c = canvasOf(60, 34);
  const ctx = c.getContext('2d');
  if (kind === 'combine') {
    const sp = combineSprite(TOOLS.combine.levels[m].w);
    const h = Math.min(34, sp.height), w = Math.round(sp.width * h / sp.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sp, Math.floor((60 - w) / 2), Math.floor((34 - h) / 2), w, h);
  } else if (kind === 'driver') {
    c = canvasOf(16, 18);
    const m = ['....kkkkkk....', '...kYYYYYYk...', '..kkkkkkkkkk..', '....pppppp....', '....pKppKp....', '....pppppp....', '....pphhpp....',
      '...bbbbbbbb...', '..bbbBbbBbbb..', '.pbbbbbbbbbbp.', '.p.bbbbbbbb.p.', '...bbbbbbbb...', '...BBB..BBB...', '...kkk..kkk...'];
    const P = { k: '#1d1a18', Y: '#d8b25a', p: '#f0c8a0', K: '#1d1a18', b: '#4c6a8a', B: '#33475c', h: '#d89a80' };
    const x2 = c.getContext('2d');
    m.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') px(x2, P[ch], x + 1, y + 2); }));
  } else if (kind === 'crop') {
    c = canvasOf(16, 16);
    const x2 = c.getContext('2d');
    for (let x = 2; x < 15; x += 4) for (let y = 3; y < 15; y++) px(x2, y < 8 ? (y % 2 ? '#e0b64e' : '#c89a38') : '#6a9a3c', x, y, y < 8 ? 2 : 1, 1);
  } else if (kind === 'lock') {
    c = canvasOf(12, 14);
    const x2 = c.getContext('2d');
    px(x2, '#9aa0a8', 4, 1, 4, 1); px(x2, '#9aa0a8', 3, 2, 1, 4); px(x2, '#9aa0a8', 8, 2, 1, 4);
    px(x2, '#d8b25a', 2, 6, 8, 7); px(x2, '#5e3c22', 5, 8, 2, 3);
  } else {
    const tr = tractorSprite();
    let ts = null;
    if (kind !== 'tractor') {
      const lv = m + 1;
      const w = TOOLS[kind].levels[m].w || 0;
      ts = toolSprite(kind, kind === 'spreader' ? 0 : Math.min(w, 30), kind === 'trailer' ? 0.8 : 0, lv);
    }
    const tw = ts ? ts.width : 0;
    const big = canvasOf(tw + 26, 34);
    const b = big.getContext('2d');
    if (ts) b.drawImage(ts, 0, Math.floor((34 - ts.height) / 2));
    b.drawImage(tr, tw, 10);
    ctx.imageSmoothingEnabled = false;
    if (big.width <= 60) ctx.drawImage(big, Math.floor((60 - big.width) / 2), 0);
    else {
      const h = Math.round(34 * 60 / big.width);
      ctx.drawImage(big, 0, Math.floor((34 - h) / 2), 60, h);
    }
  }
  return (iconCache[ck] = c.toDataURL());
}
