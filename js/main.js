'use strict';
// ---------- Start, Spielschleife, Eingabe ----------

function initInput(cv) {
  const pts = new Map();
  let pan = null, pinch = null, tap = null;

  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) {
      pan = { x: e.clientX, y: e.clientY, cx: R.cam.x, cy: R.cam.y };
      tap = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
    } else if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: R.cam.z, mid: screenToWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
      tap = null; pan = null;
    }
  });
  cv.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      R.cam.z = Math.max(minZoom(), Math.min(maxZoom(), pinch.z * d / pinch.d));
      UI.followZoom = 0;
      if (UI.follow != null) return;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      R.cam.x = pinch.mid.x - mx / R.cam.z;
      R.cam.y = pinch.mid.y - my / R.cam.z;
      clampCam();
    } else if (pan) {
      const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
      if (tap && Math.hypot(dx, dy) > 8) tap.moved = true;
      if (!tap || tap.moved) {
        stopFollow();
        R.cam.x = pan.cx - dx / R.cam.z;
        R.cam.y = pan.cy - dy / R.cam.z;
        clampCam();
      }
    }
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (tap && !tap.moved && performance.now() - tap.t < 500) onMapTap(e.clientX, e.clientY);
    tap = null;
    if (pts.size < 2) pinch = null;
    if (pts.size === 1) {
      const [p] = [...pts.values()];
      pan = { x: p.x, y: p.y, cx: R.cam.x, cy: R.cam.y };
    } else pan = null;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', (e) => { tap = null; up(e); });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const w = screenToWorld(e.clientX, e.clientY);
    R.cam.z = Math.max(minZoom(), Math.min(maxZoom(), R.cam.z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    if (UI.follow != null) return;
    R.cam.x = w.x - e.clientX / R.cam.z;
    R.cam.y = w.y - e.clientY / R.cam.z;
    clampCam();
  }, { passive: false });
  // iOS: Seiten-Zoom per Geste verhindern
  document.addEventListener('gesturestart', (e) => e.preventDefault());
}

function onMapTap(sx, sy) {
  const w = screenToWorld(sx, sy);
  // Fahrzeug angetippt? → Kamera folgt ihm (und dessen Feld wird gewählt)
  let best = null, bd = 24;
  for (const v of S.vehicles) {
    const d = Math.min(Math.hypot(v.x - w.x, v.y - w.y), v.tool && TRAILED[v.tool] ? Math.hypot(v.ax - w.x, v.ay - w.y) : 1e9);
    if (d < bd) { bd = d; best = v; }
  }
  if (best) {
    startFollow(best.id);
    if (best.job != null) selectField(best.job);
    return;
  }
  const f = inField(w.x, w.y, 4);
  selectField(f ? f.id : -1);
}

function selectField(i) {
  R.selected = i;
  UI.pickCrop = false;
  UI.sheetKey = '';
  renderSheet();
}

function start() {
  const had = load();
  if (!had) { S = freshState(); starterFleet(); }
  let res = null;
  if (had) res = catchUp((Date.now() - S.last) / 1000);
  events.length = 0;

  initRender($('#map'));
  initInput($('#map'));
  initUI();
  renderSheet();
  updateHud();
  if (res) showWelcome(res);
  else emit('Willkommen auf deinem Hof! Der Weizen am Kirchweg ist bald reif.', 'good');

  let prev = performance.now();
  let uiAcc = 0, slowAcc = 0;
  setDev(DEV.on);
  function frame(now) {
    let dt = (now - prev) / 1000;
    prev = now;
    if (dt > 3) {
      const r = catchUp(dt * UI.speed);
      showWelcome(r);
      dt = 0;
    }
    dt = Math.min(dt, 0.1);
    let sim = dt * UI.speed;
    while (sim > 0) { const d = Math.min(0.05, sim); tick(d); sim -= d; }
    followStep(dt);
    draw(dt);
    showToasts();
    devFrame(dt);
    uiAcc += dt; slowAcc += dt;
    if (uiAcc > 0.2) { uiAcc = 0; updateHud(); renderSheet(); renderShop(); resize(); if (DEV.open) updateDevDynamic(); updateFollowBar(); }
    if (slowAcc > 1) { slowAcc = 0; updateMenuDynamic(); }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  setInterval(save, 5000);
  document.addEventListener('visibilitychange', () => { if (document.hidden && !window.__resetting) save(); });
  window.addEventListener('pagehide', () => { if (!window.__resetting) save(); });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

document.addEventListener('DOMContentLoaded', () => {
  start();
});
