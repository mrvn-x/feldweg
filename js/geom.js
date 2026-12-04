'use strict';
// ---------- Geometrie: Polylinien, Feldbahnen mit Vorgewende, Wege im Feld ----------

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Polylinie mit kumulierter Länge
function makePath(pts) {
  const p = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = p[p.length - 1], b = pts[i];
    if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) > 0.05) p.push(b);
  }
  const cd = [0];
  for (let i = 1; i < p.length; i++) cd.push(cd[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  return { pts: p, cd, len: cd[cd.length - 1] };
}

function pathPoint(P, d) {
  const { pts, cd } = P;
  if (pts.length === 1 || d <= 0) return [pts[0][0], pts[0][1]];
  if (d >= P.len) return [pts[pts.length - 1][0], pts[pts.length - 1][1]];
  let lo = 0, hi = cd.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cd[m] <= d) lo = m; else hi = m; }
  const t = (d - cd[lo]) / (cd[hi] - cd[lo] || 1);
  return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t];
}

// Position + Fahrtrichtung (geglättet über ein kurzes Stück)
function pathPose(P, d) {
  const [x, y] = pathPoint(P, d);
  const a = pathPoint(P, Math.max(0, Math.min(d, P.len - 4) - 3));
  const b = pathPoint(P, Math.min(P.len, Math.max(d, 4) + 3));
  return { x, y, h: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

// Ecken einer Polylinie abrunden (Radius r, begrenzt durch die halben Segmentlängen)
function smooth(pts, r) {
  if (pts.length < 3) return pts.slice();
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const A = pts[i - 1], B = pts[i], C = pts[i + 1];
    const l1 = Math.hypot(B[0] - A[0], B[1] - A[1]), l2 = Math.hypot(C[0] - B[0], C[1] - B[1]);
    if (l1 < 0.01 || l2 < 0.01) { out.push(B); continue; }
    const u1 = [(B[0] - A[0]) / l1, (B[1] - A[1]) / l1], u2 = [(C[0] - B[0]) / l2, (C[1] - B[1]) / l2];
    const cos = clamp(u1[0] * u2[0] + u1[1] * u2[1], -1, 1);
    const phi = Math.acos(cos);
    if (phi < 0.02) { out.push(B); continue; }
    let tl = r * Math.tan(Math.min(phi, 2.6) / 2);
    tl = Math.min(tl, l1 / 2, l2 / 2);
    const P1 = [B[0] - u1[0] * tl, B[1] - u1[1] * tl], P2 = [B[0] + u2[0] * tl, B[1] + u2[1] * tl];
    const n = Math.max(2, Math.ceil(phi / 0.14));
    for (let k = 0; k <= n; k++) {
      const t = k / n, s = 1 - t;
      out.push([s * s * P1[0] + 2 * s * t * B[0] + t * t * P2[0], s * s * P1[1] + 2 * s * t * B[1] + t * t * P2[1]]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// Catmull-Rom-Kurve durch Punkte
function spline(pts, n = 8) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// ---------- Feld-Koordinaten ----------
function inField(x, y, pad = 0) {
  for (const f of FIELDS) {
    if (!(x >= f.x - pad && x < f.x + f.w + pad && y >= f.y - pad && y < f.y + f.h + pad)) continue;
    if (!f.poly || inPoly(f.poly, x, y) || (pad > 0 && polyDist(f.poly, x, y) < pad)) return f;
  }
  return null;
}
// Rechteck-Felder: u = Abstand von der Wegseite, v = Abstand von der Nordkante.
// Vieleck-Felder: u quer zu den Bahnen, v entlang der Bahnen (gedrehte Achsen).
function c2w(f, u, v) {
  if (f.poly) { const a = u + f.fo[0], b = v + f.fo[1]; return [a * f.fn[0] + b * f.ft[0], a * f.fn[1] + b * f.ft[1]]; }
  return [f.left ? f.x + f.w - u : f.x + u, f.y + v];
}
function w2c(f, x, y) {
  if (f.poly) return [x * f.fn[0] + y * f.fn[1] - f.fo[0], x * f.ft[0] + y * f.ft[1] - f.fo[1]];
  return [f.left ? f.x + f.w - x : x - f.x, y - f.y];
}
// Punkt an der Feldzufahrt, um 'inset' ins Feld hinein und 'dy' nach Süden verschoben (Feldkoordinaten)
function gateC(f, inset, dy = 0) { return w2c(f, f.ex - f.dA * inset, f.ey + dy); }

// ---------- Vielecke ----------
function inPoly(P, x, y) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i], [xj, yj] = P[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// nächster Punkt auf dem Rand: [x, y, Abstand, Kante, t]
function polyClosest(P, x, y) {
  let best = null;
  for (let i = 0; i < P.length; i++) {
    const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / L2, 0, 1);
    const px = ax + dx * t, py = ay + dy * t, d = Math.hypot(x - px, y - py);
    if (!best || d < best[2]) best = [px, py, d, i, t];
  }
  return best;
}
const polyDist = (P, x, y) => polyClosest(P, x, y)[2];
// nach innen versetztes Vieleck (P gegen den Uhrzeigersinn, Fläche > 0)
function offsetPoly(P, dist) {
  const m = P.length, lines = [];
  for (let i = 0; i < m; i++) {
    const [ax, ay] = P[i], [bx, by] = P[(i + 1) % m];
    const L = Math.hypot(bx - ax, by - ay), tx = (bx - ax) / L, ty = (by - ay) / L;
    const nx = -ty, ny = tx;   // innen = links
    lines.push([ax + nx * dist, ay + ny * dist, tx, ty]);
  }
  const out = [];
  for (let i = 0; i < m; i++) {
    const [px, py, tx, ty] = lines[(i - 1 + m) % m], [qx, qy, ux, uy] = lines[i];
    const den = tx * uy - ty * ux;
    if (Math.abs(den) < 1e-6) { out.push([qx, qy]); continue; }
    const k = ((qx - px) * uy - (qy - py) * ux) / den;
    out.push([px + tx * k, py + ty * k]);
  }
  return out;
}
// Schnitt einer senkrechten Linie u = a mit dem Vieleck: sortierte v-Werte
function polyCutV(P, a) {
  const vs = [];
  for (let i = 0; i < P.length; i++) {
    const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length];
    if ((ax <= a) !== (bx <= a)) vs.push(ay + ((a - ax) / (bx - ax)) * (by - ay));
  }
  return vs.sort((p, q) => p - q);
}

// ---------- Arbeitsbahnen eines Feldes ----------
// Erst einige Runden Vorgewende außen herum, dann Bahnen parallel zur langen Kante.
// Wenden mit echtem Wendekreis: weite Kurve, wenn die nächste Bahn weit genug weg ist,
// sonst Dreipunktwende (mit Zurückstoßen). Gezogene Geräte (tr) stoßen nie zurück:
// sie lassen Bahnen aus und kommen später zurück.
const FIELD_TURN_R = 22;
const geomCache = {};
function jobGeom(fi, w, tr) {
  const key = fi + ':' + w + ':' + (tr ? 1 : 0);
  if (geomCache[key]) return geomCache[key];
  if (FIELDS[fi].poly) return (geomCache[key] = jobGeomPoly(fi, w, tr));
  const f = FIELDS[fi], W = f.w, H = f.h, R = FIELD_TURN_R;
  const n = Math.max(1, Math.ceil((HEADLAND_MIN - 3) / w));   // 9-m-Maschinen: eine Runde reicht
  const hw = n * w;
  const cp = [];            // Punkte in Feldkoordinaten
  let d = 0;
  const add = (u, v) => {
    if (cp.length) {
      const l = cp[cp.length - 1];
      const dd = Math.hypot(u - l[0], v - l[1]);
      if (dd < 0.01) return;
      d += dd;
    }
    cp.push([u, v]);
  };
  const arc = (cx, cy, r, a0, a1, k = 9) => {
    for (let i = 1; i <= k; i++) { const a = a0 + (a1 - a0) * (i / k); add(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  };
  const segs = [];          // Arbeitsflächen: Rechteck + Strecke d0..d1, Füllrichtung
  const marks = [];         // Stellen, an denen der Drescher zum Abtanken darf
  const turns = [];         // Wendemanöver (langsamer)
  const revs = [];          // Abschnitte, die rückwärts gefahren werden
  const rings = [];

  // Vorgewende-Runden
  const cLast = (n - 1) * w + w / 2;
  // Ende der letzten Runde: bei quer liegenden Bahnen genug Platz nach Norden für den Bogen in die erste Bahn
  const vsMinLast = Math.max(cLast + R + 6, f.horiz ? hw + w / 2 + R + 2 : 0);
  const vs0 = Math.min(H - cLast - R - 2, Math.max(H / 2 - 20, vsMinLast + (n - 1) * 2.5 * w));
  const vStep = n > 1 ? Math.max(0, Math.min(3.5 * w, (vs0 - vsMinLast) / (n - 1))) : 0;
  for (let k = 0; k < n; k++) {
    const c = k * w + w / 2, o = k * w;
    const rc = Math.min(R, (Math.min(W, H) - 2 * c) / 2 - 2);
    const vs = Math.max(c + rc + 6, vs0 - vStep * k);
    if (k === 0) add(c, vs);
    else {
      const [pu, pv] = cp[cp.length - 1];
      const t0 = d, L = Math.max(10, pv - vs);
      for (let i = 1; i <= 10; i++) {
        const t = i / 10, s = 1 - t;
        const bu = s * s * s * pu + 3 * s * s * t * pu + 3 * s * t * t * c + t * t * t * c;
        const bv = s * s * s * pv + 3 * s * s * t * (pv - L / 3) + 3 * s * t * t * (vs + L / 3) + t * t * t * vs;
        add(bu, bv);
      }
      turns.push([t0, d]);
    }
    const start = d;
    rings.push({ c, vs, d0: start });
    add(c, c + rc);
    const a1s = d; arc(c + rc, c + rc, rc, Math.PI, Math.PI * 1.5); const a1e = d;
    add(W - c - rc, c);
    const a2s = d; arc(W - c - rc, c + rc, rc, -Math.PI / 2, 0); const a2e = d;
    add(W - c, H - c - rc);
    const a3s = d; arc(W - c - rc, H - c - rc, rc, 0, Math.PI / 2); const a3e = d;
    add(c + rc, H - c);
    const a4s = d; arc(c + rc, H - c - rc, rc, Math.PI / 2, Math.PI); const a4e = d;
    add(c, vs);
    segs.push({ u0: o, u1: o + w, v0: o, v1: vs, ax: 'v', dir: -1, d0: start, d1: a1e });
    segs.push({ u0: o, u1: W - o, v0: o, v1: o + w, ax: 'u', dir: 1, d0: a1s, d1: a2e });
    segs.push({ u0: W - o - w, u1: W - o, v0: o, v1: H - o, ax: 'v', dir: 1, d0: a2s, d1: a3e });
    segs.push({ u0: o, u1: W - o, v0: H - o - w, v1: H - o, ax: 'u', dir: -1, d0: a3s, d1: a4e });
    segs.push({ u0: o, u1: o + w, v0: vs, v1: H - o, ax: 'v', dir: -1, d0: a4s, d1: d });
    rings[k].d1 = d;
    marks.push({ d, kind: 'ring', k });
  }

  // Bahnen parallel zur langen Kante. Bahn-Koordinaten: a = quer zu den Bahnen, b = entlang.
  const hz = f.horiz;
  const A = hz ? H : W, B = hz ? W : H;
  const L2c = (a, b) => hz ? [b, a] : [a, b];
  const addL = (a, b) => { const [u, v] = L2c(a, b); add(u, v); };
  const top = hw, bot = B - hw;
  const lanes = [];
  for (let ua = hw; ua < A - hw - 1; ua += w) {
    const ub = Math.min(ua + w, A - hw);
    lanes.push({ ua, ub, uc: Math.min(ua + w / 2, A - hw - w / 2) });
  }
  // gezogene Geräte (keine Dreipunktwende): Bahnen gleichmäßig verteilen statt einer schmalen Restbahn
  let laneGap = w;
  if (tr && lanes.length > 1) {
    const c0 = hw + w / 2, c1 = A - hw - w / 2;
    laneGap = (c1 - c0) / (lanes.length - 1);
    lanes.forEach((L, i) => { L.uc = c0 + i * laneGap; });
  }

  // Wende im Vorgewende: von Bahn-Ende (a0, edge) in Richtung o (+1 = wachsendes b) zur Bahn bei a1
  const turn = (a0, a1, edge, o) => {
    const t0 = d, s = Math.sign(a1 - a0) || 1, dist = Math.abs(a1 - a0);
    if (dist >= 2 * R - 0.5 || tr) {
      // weite Kurve: Bogen hinaus, gerade am Vorgewende entlang, Bogen in die neue Bahn
      const r = Math.min(R, dist / 2);
      for (let i = 1; i <= 9; i++) { const th = (Math.PI / 2) * i / 9; addL(a0 + s * (r - r * Math.cos(th)), edge + o * r * Math.sin(th)); }
      for (let i = 0; i <= 9; i++) { const th = (Math.PI / 2) * i / 9; addL(a1 - s * r + s * r * Math.sin(th), edge + o * r * Math.cos(th)); }
    } else {
      // Dreipunktwende: Bogen vorwärts, gerade zurückstoßen, Bogen vorwärts in die neue Bahn
      for (let i = 1; i <= 9; i++) { const th = (Math.PI / 2) * i / 9; addL(a0 + s * (R - R * Math.cos(th)), edge + o * R * Math.sin(th)); }
      const r0 = d;
      addL(a1 - s * R, edge + o * R);
      revs.push([r0, d]);
      for (let i = 1; i <= 9; i++) { const th = (Math.PI / 2) * i / 9; addL(a1 - s * R + s * R * Math.sin(th), edge + o * R * Math.cos(th)); }
    }
    turns.push([t0, d]);
  };

  // Reihenfolge der Bahnen
  let order = lanes.map((_, i) => i);
  if (tr && lanes.length > 1) {
    // gezogen: Bahnen im Abstand k, von der weit entfernten Seite her
    const k = Math.max(1, Math.ceil((2 * R - 0.5) / laneGap));
    // senkrecht: von der fernen Seite her (die Runde endet nahe a = 0); quer: von oben her
    const seq = f.horiz ? lanes.map((_, i) => i) : lanes.map((_, i) => lanes.length - 1 - i);
    order = [];
    for (let r = 0; r < k; r++) seq.forEach((i, pos) => { if (pos % k === r) order.push(i); });
  }

  // von der letzten Vorgewende-Runde (fährt nach Norden, u = cLast) in die erste Bahn
  const first = lanes[order[0]];
  if (!hz) {
    add(cLast, top);
    turn(cLast, first.uc, top, -1);
  } else {
    // nach Norden bis zur Bahn, dann im Bogen nach Osten hinein
    const vc = first.uc, r = R;
    const t0 = d;
    add(cLast, vc + r);
    arc(cLast + r, vc + r, r, Math.PI, Math.PI * 1.5);
    turns.push([t0, d]);
  }
  order.forEach((li, k) => {
    const L = lanes[li];
    const down = k % 2 === 0;
    const s = d;
    addL(L.uc, down ? bot : top);
    const [u0, v0] = L2c(L.ua, top), [u1, v1] = L2c(L.ub, bot);
    segs.push({ u0: Math.min(u0, u1), u1: Math.max(u0, u1), v0: Math.min(v0, v1), v1: Math.max(v0, v1), ax: hz ? 'u' : 'v', dir: down ? 1 : -1, d0: s, d1: d });
    L.d0 = s; L.d1 = d; L.down = down; L.bs = down ? top : bot;
    if (k < order.length - 1) {
      if (!tr) marks.push({ d, kind: 'lane', i: li });
      turn(L.uc, lanes[order[k + 1]].uc, down ? bot : top, down ? 1 : -1);
    } else {
      const ext = Math.min(28, hw - 4);
      addL(L.uc, down ? bot + ext : top - ext);
    }
  });

  // Fortsetzungspunkt nach jeder Abtank-Stelle
  marks.forEach((m) => {
    if (m.kind === 'ring') m.next = m.k < n - 1 ? rings[m.k + 1].d0 : lanes[order[0]].d0;
    else m.next = lanes[m.i + 1].d0;
  });
  // Fläche bis zur nächsten Abtank-Stelle (für die Tankplanung)
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].d : d;
    let a = 0;
    for (const sg of segs) if (sg.d0 >= m.next - 0.5 && sg.d1 <= end + 0.5) a += (sg.u1 - sg.u0) * (sg.v1 - sg.v0);
    m.area = a;
  });

  // Fahrabschnitte zwischen Wendepunkten (für die Fahrtrichtung)
  const cusps = [0];
  for (const [a, b] of revs) cusps.push(a, b);
  cusps.push(d);
  const wp = cp.map(([u, v]) => c2w(f, u, v));
  for (const sg of segs) sg.area = (sg.u1 - sg.u0) * (sg.v1 - sg.v0);
  const g = { fi, w, tr: !!tr, n, hw, cp, hz, A, B, L2c, path: makePath(wp), segs, marks, turns, revs, cusps, rings, lanes, order, W, H, area: W * H };
  g.total = g.path.len;
  return (geomCache[key] = g);
}

// Pose auf dem Arbeitsweg: Richtung nur innerhalb eines Fahrabschnitts, rückwärts gedreht
function workPose(g, d) {
  const cs = g.cusps;
  let lo = 0, hi = g.total;
  for (let i = 1; i < cs.length; i++) if (d < cs[i] || i === cs.length - 1) { lo = cs[i - 1]; hi = cs[i]; break; }
  const P = g.path;
  const [x, y] = pathPoint(P, d);
  const a = pathPoint(P, Math.max(lo, Math.min(d, hi - 3) - 3));
  const b = pathPoint(P, Math.min(hi, Math.max(d, lo + 3) + 3));
  let h = Math.atan2(b[1] - a[1], b[0] - a[0]);
  if (inRev(g, d)) h += Math.PI;
  return { x, y, h };
}
function inRev(g, d) {
  for (const r of g.revs) if (d > r[0] && d < r[1]) return true;
  return false;
}

function inTurn(g, d) {
  for (const t of g.turns) if (d >= t[0] && d <= t[1]) return true;
  return false;
}

// Route im Feld über das Vorgewende (Ring im Abstand q vom Rand)
function fieldRoute(fi, hw, q, from, to) {
  if (FIELDS[fi].poly) return ringRoute(polyOff(fi, q), polyOff(fi, hw), from, to);
  const f = FIELDS[fi], W = f.w, H = f.h;
  // Punkte im Bahnbereich verlassen ihn entlang der Bahnen (dort ist schon geerntet bzw. bearbeitet)
  const snap = ([u, v]) => {
    const inU = u >= hw - 0.5 && u <= W - hw + 0.5, inV = v >= hw - 0.5 && v <= H - hw + 0.5;
    if (inU && inV) return f.horiz ? [u < W / 2 ? q : W - q, clamp(v, q, H - q)] : [clamp(u, q, W - q), v < H / 2 ? q : H - q];
    if (inU) return [clamp(u, q, W - q), v < H / 2 ? q : H - q];
    if (inV) return [u < W / 2 ? q : W - q, clamp(v, q, H - q)];
    return [u < W / 2 ? q : W - q, v < H / 2 ? q : H - q];
  };
  const Lw = W - 2 * q, Lh = H - 2 * q, P = 2 * (Lw + Lh);
  const sOf = ([u, v]) => {
    if (Math.abs(v - q) < 0.6) return clamp(u - q, 0, Lw);
    if (Math.abs(u - (W - q)) < 0.6) return Lw + clamp(v - q, 0, Lh);
    if (Math.abs(v - (H - q)) < 0.6) return Lw + Lh + clamp(W - q - u, 0, Lw);
    return 2 * Lw + Lh + clamp(H - q - v, 0, Lh);
  };
  const corners = [[0, [q, q]], [Lw, [W - q, q]], [Lw + Lh, [W - q, H - q]], [2 * Lw + Lh, [q, H - q]]];
  const a = snap(from), b = snap(to);
  const sa = sOf(a), sb = sOf(b);
  const fwd = (sb - sa + P) % P;
  const pts = [from, a];
  if (fwd <= P - fwd) {
    for (const [cs, cpt] of [...corners, ...corners.map(([s, p]) => [s + P, p])]) {
      const rel = cs - sa;
      if (rel > 0.5 && rel < fwd - 0.5) pts.push(cpt);
    }
  } else {
    const back = P - fwd;
    const list = [];
    for (const [cs, cpt] of [...corners, ...corners.map(([s, p]) => [s - P, p])]) {
      const rel = sa - cs;
      if (rel > 0.5 && rel < back - 0.5) list.push([rel, cpt]);
    }
    list.sort((x, y) => x[0] - y[0]);
    for (const [, cpt] of list) pts.push(cpt);
  }
  pts.push(b, to);
  return pts;
}

// ---------- Vieleck-Felder ----------
const polyCache = {};
function polyOff(fi, dist) {
  const k = fi + ':' + Math.round(dist * 4);
  return polyCache[k] || (polyCache[k] = offsetPoly(FIELDS[fi].cpoly, dist));
}

// Weg auf dem Ring Q (Vorgewende). Punkte im Bahnbereich I verlassen ihn entlang der Bahnen.
function ringRoute(Q, I, from, to) {
  const m = Q.length;
  const snap = (p) => {
    if (I && inPoly(I, p[0], p[1])) {
      let best = null;
      for (const v of polyCutV(Q, p[0])) if (best == null || Math.abs(v - p[1]) < Math.abs(best - p[1])) best = v;
      if (best != null) return polyClosest(Q, p[0], best);
    }
    return polyClosest(Q, p[0], p[1]);
  };
  const el = Q.map((p, i) => Math.hypot(Q[(i + 1) % m][0] - p[0], Q[(i + 1) % m][1] - p[1]));
  const cum = [0];
  for (let i = 0; i < m; i++) cum.push(cum[i] + el[i]);
  const per = cum[m];
  const sOf = (c) => cum[c[3]] + c[4] * el[c[3]];
  const a = snap(from), b = snap(to);
  const fwd = (sOf(b) - sOf(a) + per) % per;
  const pts = [from, [a[0], a[1]]];
  if (fwd <= per - fwd) { for (let j = a[3]; j !== b[3]; j = (j + 1) % m) pts.push(Q[(j + 1) % m]); }
  else { for (let j = a[3]; j !== b[3]; j = (j - 1 + m) % m) pts.push(Q[j]); }
  pts.push([b[0], b[1]], to);
  return pts;
}

// Arbeitsweg auf einem Vieleck: Vorgewende-Runden entlang der Kanten, dann Bahnen entlang der längsten Kante.
// Bahnen, deren Enden an einer einspringenden Ecke weit auseinanderliegen, bilden eigene Blöcke;
// zwischen Blöcken geht es über das Vorgewende.
function jobGeomPoly(fi, w, tr) {
  const f = FIELDS[fi], P = f.cpoly, m = P.length, R = FIELD_TURN_R;
  const n = Math.max(1, Math.ceil((HEADLAND_MIN - 3) / w));
  const hw = n * w;
  const cp = [];
  let d = 0;
  const add = (u, v) => {
    if (cp.length) {
      const l = cp[cp.length - 1];
      const dd = Math.hypot(u - l[0], v - l[1]);
      if (dd < 0.01) return;
      d += dd;
    }
    cp.push([u, v]);
  };
  const segs = [], marks = [], turns = [], revs = [], rings = [];
  const unit = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L, L]; };
  const cross = (p, q) => p[0] * q[1] - p[1] * q[0];
  // Viereck-Fläche als Arbeitsstreifen: Ursprung o, Füllrichtung t, quer n, Länge len, Breite wid
  const band = (o, t, len, wid, d0, d1) => {
    const nn = [-t[1], t[0]];
    segs.push({ q: true, o, t: [t[0], t[1]], n: nn, len, wid, d0, d1, area: len * wid });
  };
  // gerundete Ecke von A über V nach C
  const corner = (A, V, C, r) => {
    const [ax, ay, l1] = unit(A, V), [cx, cy, l2] = unit(V, C);
    const phi = Math.acos(clamp(ax * cx + ay * cy, -1, 1));
    if (phi < 0.02) { add(V[0], V[1]); return 0; }
    const tl = Math.min(r * Math.tan(Math.min(phi, 2.6) / 2), l1 * 0.5, l2 * 0.5);
    const P1 = [V[0] - ax * tl, V[1] - ay * tl], P2 = [V[0] + cx * tl, V[1] + cy * tl];
    const k = Math.max(3, Math.ceil(phi / 0.12));
    for (let i = 0; i <= k; i++) {
      const t = i / k, s = 1 - t;
      add(s * s * P1[0] + 2 * s * t * V[0] + t * t * P2[0], s * s * P1[1] + 2 * s * t * V[1] + t * t * P2[1]);
    }
    return tl;
  };

  // --- Vorgewende-Runden, Start an der Kante zur Straße (Zufahrt) ---
  const gi = f.poly.findIndex((p, i) => p[0] === f.ex && f.poly[(i + 1) % m][0] === f.ex);
  const e0 = gi >= 0 ? gi : 0;
  const [tx, ty] = unit(P[e0], P[(e0 + 1) % m]);
  const pos = (p) => p[0] * tx + p[1] * ty;
  const mid = (pos(P[e0]) + pos(P[(e0 + 1) % m])) / 2;
  const SL = 2.5 * w;
  let prevS = null, prevPos = 0;
  for (let k = 0; k < n; k++) {
    const c = k * w + w / 2;
    const Q = offsetPoly(P, c);
    const A0 = Q[e0], B0 = Q[(e0 + 1) % m];
    const lo = pos(A0) + R + 4, hi = pos(B0) - R - 4;
    const pk = clamp(mid - ((n - 1) * SL) / 2 + k * SL, lo, Math.max(lo, hi));
    const S = [A0[0] + tx * (pk - pos(A0)), A0[1] + ty * (pk - pos(A0))];
    if (!prevS) add(S[0], S[1]);
    else {
      const t0 = d, L = Math.max(10, pk - prevPos);
      for (let i = 1; i <= 10; i++) {
        const t = i / 10, s = 1 - t;
        const P1 = [prevS[0] + tx * L / 3, prevS[1] + ty * L / 3], P2 = [S[0] - tx * L / 3, S[1] - ty * L / 3];
        add(s * s * s * prevS[0] + 3 * s * s * t * P1[0] + 3 * s * t * t * P2[0] + t * t * t * S[0],
          s * s * s * prevS[1] + 3 * s * s * t * P1[1] + 3 * s * t * t * P2[1] + t * t * t * S[1]);
      }
      turns.push([t0, d]);
    }
    const start = d;
    // Ecken in Fahrtrichtung: e0+1, e0+2, …, e0
    const idx = [];
    for (let j = 1; j <= m; j++) idx.push((e0 + j) % m);
    const ds = {}, de = {}, tls = {};
    let last = S;
    idx.forEach((vi, q) => {
      const V = Q[vi], next = q === m - 1 ? S : Q[(vi + 1) % m];
      const r = Math.min(R, Math.max(15, c));
      ds[vi] = d; tls[vi] = corner(last, V, next, r); de[vi] = d;
      last = V;
    });
    add(S[0], S[1]);
    // Streifen je Kante (über die Ecken hinaus verlängert)
    const ext = (vi) => {
      const a = Q[(vi - 1 + m) % m], v = Q[vi], b = Q[(vi + 1) % m];
      return cross([v[0] - a[0], v[1] - a[1]], [b[0] - v[0], b[1] - v[1]]) > 0 ? w * 1.5 : w / 2;
    };
    // Zeitachse 1:1 zur Fahrstrecke: dA = Strecke, bei der das Fahrzeug auf Höhe von A ist
    // (nach der gerundeten Ecke ist es tl hinter dem Eckpunkt), so bleibt die Farbe am Fahrzeug
    const strip = (A, B, exA, exB, dA) => {
      const [ux, uy, L] = unit(A, B);
      const nx = -uy, ny = ux, len = L + exA + exB, d0 = dA - exA;
      band([A[0] - ux * exA - nx * (w / 2), A[1] - uy * exA - ny * (w / 2)], [ux, uy], len, w, d0, d0 + len);
    };
    const atV = (vi) => de[vi] - (tls[vi] || 0);
    strip(S, Q[(e0 + 1) % m], 0, ext((e0 + 1) % m), start);
    for (let j = 1; j < m; j++) {
      const a = (e0 + j) % m, b = (e0 + j + 1) % m;
      strip(Q[a], Q[b], ext(a), ext(b), atV(a));
    }
    strip(Q[e0], S, ext(e0), 0, atV(e0));   // Rest der Zufahrtskante bis zum Startpunkt
    rings.push({ c, d0: start, d1: d });
    marks.push({ d, kind: 'ring', k });
    prevS = S; prevPos = pk;
  }

  // --- Bahnen entlang v ---
  const I = offsetPoly(P, hw);
  const safe = offsetPoly(P, 5);
  const umin = Math.min(...I.map((p) => p[0])), umax = Math.max(...I.map((p) => p[0]));
  const cut = (a) => {
    const vs = polyCutV(I, a);
    if (vs.length < 2) return null;
    let best = [vs[0], vs[1]];
    for (let i = 0; i + 1 < vs.length; i += 2) if (vs[i + 1] - vs[i] > best[1] - best[0]) best = [vs[i], vs[i + 1]];
    return best;
  };
  let lanes = [];
  for (let ua = umin; ua < umax - 1; ua += w) {
    const ub = Math.min(ua + w, umax);
    lanes.push({ ua, ub, uc: Math.min(ua + w / 2, umax - w / 2) });
  }
  let laneGap = w;
  if (tr && lanes.length > 1) {
    laneGap = (umax - umin - w) / (lanes.length - 1);
    lanes.forEach((L, i) => { L.uc = umin + w / 2 + i * laneGap; });
  }
  lanes = lanes.filter((L) => {
    const c = cut(L.uc);
    if (!c || c[1] - c[0] < 8) return false;
    L.b0 = c[0]; L.b1 = c[1];
    let lo = c[0], hi = c[1];
    for (const a of [L.ua + 0.5, L.ub - 0.5]) { const q = cut(a); if (q) { lo = Math.min(lo, q[0]); hi = Math.max(hi, q[1]); } }
    L.lo = lo; L.hi = hi;
    return true;
  });
  // Reihenfolge (gezogen: Bahnen im Abstand k, kein Zurückstoßen)
  let seq = lanes.map((_, i) => i);
  if (tr && lanes.length > 1) {
    const k = Math.max(1, Math.ceil((2 * R - 0.5) / laneGap));
    seq = [];
    for (let r = 0; r < k; r++) lanes.forEach((_, i) => { if (i % k === r) seq.push(i); });
  }
  const insideAll = (pts) => pts.every(([u, v]) => inPoly(safe, u, v));
  const line = (a, v0, v1) => { const o = []; const st = v1 > v0 ? 4 : -4; for (let v = v0; (v1 - v) * st > 0; v += st) o.push([a, v]); o.push([a, v1]); return o; };
  const turn = (a0, a1, edge, o) => {
    const t0 = d, s = Math.sign(a1 - a0) || 1, dist = Math.abs(a1 - a0);
    if (dist >= 2 * R - 0.5 || tr) {
      const r = Math.min(R, dist / 2);
      for (let i = 1; i <= 9; i++) { const th = (Math.PI / 2) * i / 9; add(a0 + s * (r - r * Math.cos(th)), edge + o * r * Math.sin(th)); }
      for (let i = 0; i <= 9; i++) { const th = (Math.PI / 2) * i / 9; add(a1 - s * r + s * r * Math.sin(th), edge + o * r * Math.cos(th)); }
    } else {
      for (let i = 1; i <= 9; i++) { const th = (Math.PI / 2) * i / 9; add(a0 + s * (R - R * Math.cos(th)), edge + o * R * Math.sin(th)); }
      const r0 = d;
      add(a1 - s * R, edge + o * R);
      revs.push([r0, d]);
      for (let i = 1; i <= 9; i++) { const th = (Math.PI / 2) * i / 9; add(a1 - s * R + s * R * Math.sin(th), edge + o * R * Math.cos(th)); }
    }
    turns.push([t0, d]);
  };
  const Qh = offsetPoly(P, hw / 2);
  const connect = (to, tdir) => {
    const t0 = d;
    const cur = cp[cp.length - 1], pr = cp[cp.length - 2] || cur;
    const hl = Math.hypot(cur[0] - pr[0], cur[1] - pr[1]) || 1;
    const lead = [cur[0] + (cur[0] - pr[0]) / hl * R, cur[1] + (cur[1] - pr[1]) / hl * R];
    const pre = [to[0], to[1] - tdir * R];
    const rt = ringRoute(Qh, I, lead, pre);
    // Punkte zu nah an Ein-/Ausfahrt verwerfen, sonst wird der Bogen zu eng
    const mid = rt.slice(1, -1).filter((p) => Math.hypot(p[0] - lead[0], p[1] - lead[1]) > R && Math.hypot(p[0] - pre[0], p[1] - pre[1]) > R);
    const pts = [cur, lead, ...mid, pre, to];
    const route = smooth(pts, R * 0.95);
    for (const p of route.slice(1)) add(p[0], p[1]);
    turns.push([t0, d]);
  };
  const driven = [];
  let dir = 0;   // Fahrtrichtung der letzten Bahn: +1 = wachsendes v
  seq.forEach((li, k) => {
    const L = lanes[li];
    let down;
    const prev = driven[driven.length - 1];
    let joined = false;
    if (prev) {
      const o = dir, e0v = o > 0 ? prev.b1 : prev.b0, s1 = o > 0 ? L.b1 : L.b0;
      const e = o > 0 ? Math.max(e0v, s1) : Math.min(e0v, s1);
      const apex = e + o * (R + 2);
      const ok = insideAll([...line(prev.uc, e0v, apex), ...line(L.uc, s1, apex), [(prev.uc + L.uc) / 2, apex]]);
      if (ok) {
        add(prev.uc, e);
        turn(prev.uc, L.uc, e, o);
        add(L.uc, s1);
        down = o < 0;
        joined = true;
      }
    }
    if (!joined) {
      const cur = cp[cp.length - 1];
      const dTop = Math.hypot(cur[0] - L.uc, cur[1] - L.b0), dBot = Math.hypot(cur[0] - L.uc, cur[1] - L.b1);
      down = dTop <= dBot;
      connect([L.uc, down ? L.b0 : L.b1], down ? 1 : -1);
    }
    if (prev && !tr) marks.push({ d: prev.d1, kind: 'lane', next: 0, li: driven.length });
    const st = d;
    add(L.uc, down ? L.b1 : L.b0);
    // Streifen über die ganze Bahnbreite; Zeitachse so verschoben, dass die Mitte der Bahn mit dem Fahrzeug fertig wird
    const pre = down ? L.b0 - L.lo : L.hi - L.b1, post = down ? L.hi - L.b1 : L.b0 - L.lo;
    band([L.ua, down ? L.lo : L.hi], [0, down ? 1 : -1], L.hi - L.lo, L.ub - L.ua, st - pre, d + post);
    segs[segs.length - 1].k0 = st;
    // Querrichtung des Streifens: n = (-t.v, t.u) zeigt bei t = (0, -1) nach +u, bei (0, 1) nach −u
    const sg = segs[segs.length - 1];
    if (down) sg.o = [L.ub, L.lo];
    L.d0 = st; L.d1 = d; L.down = down; L.bs = down ? L.b0 : L.b1;
    dir = down ? 1 : -1;
    driven.push(L);
  });
  // Ausfahrt aus der letzten Bahn ein Stück ins Vorgewende
  const lastL = driven[driven.length - 1];
  if (lastL) add(lastL.uc, dir > 0 ? lastL.b1 + Math.min(28, hw - 4) : lastL.b0 - Math.min(28, hw - 4));

  // Fortsetzungspunkte und Flächen der Abtank-Stellen
  marks.forEach((mk) => {
    if (mk.kind === 'ring') mk.next = mk.k < n - 1 ? rings[mk.k + 1].d0 : (driven[0] ? driven[0].d0 : d);
    else mk.next = driven[mk.li].d0;
  });
  marks.sort((a, b) => a.d - b.d);
  marks.forEach((mk, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].d : d;
    let a = 0;
    for (const sg of segs) if ((sg.k0 != null ? sg.k0 : sg.d0) >= mk.next - 0.5 && sg.d0 < end) a += sg.area;
    mk.area = a;
  });
  const cusps = [0];
  for (const [a, b] of revs) cusps.push(a, b);
  cusps.push(d);
  const wp = cp.map(([u, v]) => c2w(f, u, v));
  const g = { fi, w, tr: !!tr, n, hw, cp, hz: false, A: f.cw, B: f.ch, L2c: (a, b) => [a, b], path: makePath(wp), segs, marks, turns, revs, cusps,
    rings, lanes: driven, order: driven.map((_, i) => i), W: f.cw, H: f.ch, area: f.cw * f.ch, poly: true };
  g.total = g.path.len;
  return g;
}
