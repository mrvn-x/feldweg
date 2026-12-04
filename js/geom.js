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
  for (const f of FIELDS) if (x >= f.x - pad && x < f.x + f.w + pad && y >= f.y - pad && y < f.y + f.h + pad) return f;
  return null;
}
// u = Abstand von der Wegseite des Feldes, v = Abstand von der Nordkante
function c2w(f, u, v) { return [f.left ? f.x + f.w - u : f.x + u, f.y + v]; }
function w2c(f, x, y) { return [f.left ? f.x + f.w - x : x - f.x, y - f.y]; }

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
    L.d0 = s; L.d1 = d; L.down = down;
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
