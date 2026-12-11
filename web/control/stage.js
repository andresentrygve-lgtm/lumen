// Lumen – scene i kontrollvinduet: forhåndsvisning, håndtak, dra, snapping, zoom/panorering.
import { Renderer } from '/web/common/renderer.js';
import { surfaceMap, surfaceUnmap, surfaceOutline, pointInPoly } from '/shared/geometry.js';

export function createStage(ctx) {
  const stage = document.getElementById('stage');
  const glc = document.getElementById('gl');
  const ov = document.getElementById('ov');
  const g = ov.getContext('2d');
  const renderer = new Renderer(glc, {});
  renderer.quality = 0.6;
  const view = { zoom: 1, panX: 0, panY: 0 };
  let rect = { x: 0, y: 0, w: 1, h: 1 }, cw = 1, ch = 1, dpr = 1;
  let drag = null, hover = null, pending = null, snapGuide = null, spaceDown = false, lastMouse = [0, 0];

  const P = () => ctx.project;
  const toScreen = ([x, y]) => [rect.x + x * rect.w, rect.y + y * rect.h];
  const toNorm = (sx, sy) => [(sx - rect.x) / rect.w, (sy - rect.y) / rect.h];

  function layout() {
    const r = stage.getBoundingClientRect();
    cw = r.width; ch = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
    const p = P(); if (!p) return;
    const A = p.output.width / p.output.height;
    const pad = 56;
    let bw = Math.min(cw - pad * 2, (ch - pad * 2 - 30) * A), bh = bw / A;
    const w = bw * view.zoom, h = bh * view.zoom;
    rect = { x: (cw - w) / 2 + view.panX, y: (ch - h) / 2 + view.panY - 12, w, h };
    renderer.setView(w / cw, h / ch, ((rect.x + w / 2) / cw) * 2 - 1, 1 - ((rect.y + h / 2) / ch) * 2);
    if (ov.width !== Math.round(cw * dpr) || ov.height !== Math.round(ch * dpr)) { ov.width = Math.round(cw * dpr); ov.height = Math.round(ch * dpr); }
    document.getElementById('zoomVal').textContent = Math.round(view.zoom * 100) + '%';
  }

  // ---------- Håndtak ----------
  function selection() { return ctx.live?.selection || {}; }
  function selSurface() { return P()?.surfaces.find((s) => s.id === selection().sid); }
  function editMask(s) { const id = selection().mask; return id ? s?.masks.find((m) => m.id === id) : null; }
  function handles(s) {
    if (!s) return [];
    const m = editMask(s);
    if (m) return m.points.map(([u, v]) => surfaceMap(s, u, v));
    return s.points;
  }
  function hitHandle(mx, my) {
    const s = selSurface(); if (!s) return null;
    let best = null, bd = 12;
    handles(s).forEach((p, i) => { const [x, y] = toScreen(p); const d = Math.hypot(x - mx, y - my); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  function hitSurface(mx, my) {
    const n = toNorm(mx, my), list = P().surfaces;
    for (let i = list.length - 1; i >= 0; i--) { const s = list[i]; if (pointInPoly(n, surfaceOutline(s, 16))) return s; }
    return null;
  }
  function hitEdge(mx, my) {
    const s = selSurface(); if (!s) return null;
    const m = editMask(s);
    if (!m && s.type !== 'poly') return null;
    const pts = handles(s).map(toScreen);
    let best = null, bd = 10;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((mx - a[0]) * dx + (my - a[1]) * dy) / L));
      const d = Math.hypot(a[0] + t * dx - mx, a[1] + t * dy - my);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  // ---------- Snapping ----------
  function snap(x, y, sid, idx, e) {
    snapGuide = null;
    if (!ctx.snap || e.altKey || e.shiftKey) return [x, y];
    const th = 9 / rect.w, thy = 9 / rect.h;
    const pts = [[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5], [0.5, 0.5]];
    for (const s of P().surfaces) s.points.forEach((p, i) => { if (!(s.id === sid && i === idx)) pts.push(p); });
    let best = null, bd = Infinity;
    for (const p of pts) { const d = Math.hypot((p[0] - x) / th, (p[1] - y) / thy); if (d < 1 && d < bd) { bd = d; best = p; } }
    if (best) { snapGuide = { x: best[0], y: best[1], point: true }; return [best[0], best[1]]; }
    let sx = null, sy = null;
    for (const p of pts) {
      if (Math.abs(p[0] - x) < th && (sx === null || Math.abs(p[0] - x) < Math.abs(sx - x))) sx = p[0];
      if (Math.abs(p[1] - y) < thy && (sy === null || Math.abs(p[1] - y) < Math.abs(sy - y))) sy = p[1];
    }
    if (sx !== null || sy !== null) snapGuide = { x: sx, y: sy };
    return [sx ?? x, sy ?? y];
  }

  // ---------- Peker ----------
  function send(a) { pending = a; }
  function flush() { if (pending) { ctx.act(pending); pending = null; } }

  ov.addEventListener('pointerdown', (e) => {
    const r = ov.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    ov.setPointerCapture(e.pointerId);
    ctx.closePop?.();
    if (e.button === 1 || spaceDown || !P()) { drag = { kind: 'pan', m0: [mx, my], p0: [view.panX, view.panY] }; return; }
    const s = selSurface();
    const h = hitHandle(mx, my);
    if (h !== null && s && e.button === 2) return; // høyreklikk håndteres i contextmenu
    if (h !== null && s) {
      const mask = editMask(s)?.id || null;
      ctx.act({ type: 'select', sid: s.id, idx: h, mask });
      if (s.locked) return;
      drag = { kind: 'point', sid: s.id, idx: h, mask, start: handles(s)[h], m0: [mx, my], key: 'drag' + Date.now(), fine: e.shiftKey };
      return;
    }
    const hit = hitSurface(mx, my);
    if (hit) {
      const keepMask = hit.id === s?.id ? selection().mask : null;
      if (hit.id !== s?.id || !keepMask) ctx.act({ type: 'select', sid: hit.id, idx: hit.id === s?.id ? selection().idx : 0, mask: keepMask });
      if (!hit.locked && !keepMask) drag = { kind: 'move', sid: hit.id, last: toNorm(mx, my), key: 'move' + Date.now(), moved: 0 };
      return;
    }
    drag = { kind: 'pan', m0: [mx, my], p0: [view.panX, view.panY] };
  });

  ov.addEventListener('pointermove', (e) => {
    const r = ov.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    lastMouse = [mx, my];
    if (!drag) {
      hover = hitHandle(mx, my);
      ov.style.cursor = spaceDown ? 'grab' : hover !== null ? 'crosshair' : hitEdge(mx, my) !== null ? 'copy' : hitSurface(mx, my) ? 'move' : 'default';
      return;
    }
    if (drag.kind === 'pan') { view.panX = drag.p0[0] + mx - drag.m0[0]; view.panY = drag.p0[1] + my - drag.m0[1]; ov.style.cursor = 'grabbing'; return; }
    if (drag.kind === 'point') {
      const f = e.shiftKey ? 0.1 : 1;
      let x = drag.start[0] + (mx - drag.m0[0]) * f / rect.w, y = drag.start[1] + (my - drag.m0[1]) * f / rect.h;
      const s = P().surfaces.find((s) => s.id === drag.sid); if (!s) return;
      if (drag.mask) {
        const m = s.masks.find((m) => m.id === drag.mask); if (!m) return;
        const [u, v] = surfaceUnmap(s, x, y, m.points[drag.idx]);
        send({ type: 'point.set', sid: s.id, idx: drag.idx, mask: drag.mask, x: u, y: v, coalesce: drag.key });
      } else {
        [x, y] = snap(x, y, s.id, drag.idx, e);
        send({ type: 'point.set', sid: s.id, idx: drag.idx, x, y, coalesce: drag.key });
      }
      return;
    }
    if (drag.kind === 'move') {
      const n = toNorm(mx, my), dx = n[0] - drag.last[0], dy = n[1] - drag.last[1];
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved * rect.w < 3) return;
      drag.last = n;
      ctx.act({ type: 'surface.translate', sid: drag.sid, dx, dy, coalesce: drag.key });
    }
  });
  const end = () => { flush(); drag = null; snapGuide = null; };
  ov.addEventListener('pointerup', end);
  ov.addEventListener('pointercancel', end);

  ov.addEventListener('dblclick', (e) => {
    const r = ov.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const s = selSurface(); if (!s) return;
    const i = hitEdge(mx, my); if (i === null) return;
    const m = editMask(s);
    let [x, y] = toNorm(mx, my);
    if (m) [x, y] = surfaceUnmap(s, x, y, m.points[i]);
    ctx.act({ type: 'point.insert', sid: s.id, mask: m?.id, after: i, x, y });
  });
  ov.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const r = ov.getBoundingClientRect(), h = hitHandle(e.clientX - r.left, e.clientY - r.top), s = selSurface();
    if (h === null || !s) return;
    const m = editMask(s);
    if (m || s.type === 'poly') ctx.act({ type: 'point.delete', sid: s.id, mask: m?.id, idx: h });
  });

  ov.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = ov.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    const n = toNorm(mx, my);
    const z = Math.max(0.25, Math.min(16, view.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016))));
    zoomTo(z, n, mx, my);
  }, { passive: false });

  function zoomTo(z, n = [0.5, 0.5], mx = cw / 2, my = ch / 2) {
    view.zoom = z; layout();
    view.panX += mx - (rect.x + n[0] * rect.w);
    view.panY += my - (rect.y + n[1] * rect.h);
    layout();
  }
  function fit() { view.zoom = 1; view.panX = view.panY = 0; }
  function zoomToPoint() {
    const s = selSurface(); if (!s) return;
    const p = handles(s)[selection().idx]; if (!p) return;
    zoomTo(6, p, cw / 2, ch / 2);
  }


  // ---------- Overlegg ----------
  function drawOverlay() {
    const p = P();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    if (!p) return;
    // utgangsramme
    g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 1;
    g.strokeRect(rect.x - 0.5, rect.y - 0.5, rect.w + 1, rect.h + 1);
    g.fillStyle = 'rgba(255,255,255,.35)'; g.font = '500 11px InterVar, system-ui';
    g.fillText(`${p.output.width} × ${p.output.height}`, rect.x, rect.y - 8);
    if (p.output.blackout) { g.fillStyle = '#ff3b4f'; g.fillText('BLACKOUT AKTIV', rect.x + rect.w - 98, rect.y - 8); }

    const sel = selection(), selS = selSurface();
    for (const s of p.surfaces) {
      const isSel = s.id === sel.sid;
      const out = surfaceOutline(s, 20).map(toScreen);
      g.beginPath(); out.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
      g.setLineDash(s.visible ? [] : [5, 5]);
      g.strokeStyle = isSel ? 'rgba(76,194,255,.95)' : 'rgba(255,255,255,.28)';
      g.lineWidth = isSel ? 1.5 : 1; g.stroke();
      g.setLineDash([]);
      if (!isSel) {
        const [x, y] = toScreen(s.points[0]);
        g.fillStyle = 'rgba(255,255,255,.4)'; g.font = '500 10.5px InterVar, system-ui'; g.fillText(s.name, x + 4, y - 6);
      }
      // masker (stiplet)
      for (const m of s.masks || []) {
        if (m.enabled === false) continue;
        const editing = isSel && sel.mask === m.id;
        const mp = m.points.map(([u, v]) => toScreen(surfaceMap(s, u, v)));
        g.beginPath(); mp.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
        g.setLineDash(editing ? [] : [4, 4]);
        g.strokeStyle = editing ? 'rgba(251,191,36,1)' : isSel ? 'rgba(251,191,36,.55)' : 'rgba(251,191,36,.25)';
        g.lineWidth = editing ? 1.5 : 1; g.stroke(); g.setLineDash([]);
      }
    }
    if (selS) {
      const m = editMask(selS);
      // mesh-gitter
      if (selS.type === 'mesh' && !m) {
        const { cols, rows } = selS.mesh, pts = selS.points.map(toScreen);
        g.strokeStyle = 'rgba(76,194,255,.35)'; g.lineWidth = 1;
        for (let r = 0; r <= rows; r++) { g.beginPath(); for (let c = 0; c <= cols; c++) { const [x, y] = pts[r * (cols + 1) + c]; c ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
        for (let c = 0; c <= cols; c++) { g.beginPath(); for (let r = 0; r <= rows; r++) { const [x, y] = pts[r * (cols + 1) + c]; r ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
        // glatt interpolert gitter
        g.strokeStyle = 'rgba(255,255,255,.12)';
        for (let i = 1; i < cols * 2; i++) { g.beginPath(); for (let k = 0; k <= 30; k++) { const [x, y] = toScreen(surfaceMap(selS, i / (cols * 2), k / 30)); k ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
      }
      const hs = handles(selS).map(toScreen);
      const color = m ? '251,191,36' : '76,194,255';
      hs.forEach(([x, y], i) => {
        const active = i === sel.idx;
        const hv = i === hover;
        g.beginPath(); g.arc(x, y, active ? 7.5 : hv ? 7 : 5.5, 0, Math.PI * 2);
        g.fillStyle = active ? `rgb(${color})` : 'rgba(12,13,16,.9)'; g.fill();
        g.lineWidth = 1.5; g.strokeStyle = active ? '#fff' : `rgba(${color},1)`; g.stroke();
        if (active) { g.beginPath(); g.arc(x, y, 13, 0, Math.PI * 2); g.strokeStyle = `rgba(${color},.35)`; g.lineWidth = 1; g.stroke(); }
        if (selS.type === 'quad' && !m) { g.fillStyle = 'rgba(255,255,255,.55)'; g.font = '600 10px InterVar, system-ui'; g.fillText(String(i + 1), x + 10, y - 9); }
      });
    }
    if (snapGuide) {
      g.strokeStyle = 'rgba(244,114,182,.9)'; g.lineWidth = 1; g.setLineDash([3, 3]);
      if (snapGuide.x !== null) { const [x] = toScreen([snapGuide.x, 0]); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, ch); g.stroke(); }
      if (snapGuide.y !== null) { const [, y] = toScreen([0, snapGuide.y]); g.beginPath(); g.moveTo(0, y); g.lineTo(cw, y); g.stroke(); }
      g.setLineDash([]);
    }
  }

  function updateHint() {
    const el = document.getElementById('hint');
    const s = selSurface(), p = P();
    if (!s || !p) { el.innerHTML = ''; return; }
    const sel = selection(), m = editMask(s);
    const pt = handles(s)[sel.idx];
    let txt = '';
    if (pt) txt = `${m ? `Maske «${m.name}»` : s.name} · punkt <b>${sel.idx + 1}</b> · x <b>${(pt[0] * p.output.width).toFixed(1)}</b> y <b>${(pt[1] * p.output.height).toFixed(1)}</b> px`;
    const tip = m || s.type === 'poly' ? ' · dobbeltklikk kant = nytt punkt · høyreklikk = slett' : '';
    el.innerHTML = txt + `<span style="opacity:.6">${tip} · ⇧ = fin · piltaster flytter</span>`;
  }

  let hintT = 0, lastRender = 0;
  function loop(t) {
    try {
      layout();
      // Forhåndsvisningen holdes på ~30 fps når en utgang er åpen, så prosjektoren får GPU-en
      const limit = ctx.meta?.stats?.outputs ? 30 : 0;
      if (!limit || t - lastRender >= 1000 / limit - 2 || drag) { renderer.frame(t); lastRender = t; }
      drawOverlay();
      if (t - hintT > 100) { hintT = t; updateHint(); }
    } catch (e) { console.error(e); }
    flush();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  return {
    renderer, view, fit, zoomTo: (z) => zoomTo(z), zoomToPoint, toNorm, hitSurface,
    setState(project, live) { renderer.setState(project, live); },
    mouse: () => lastMouse,
  };
}

export function isTyping() {
  const a = document.activeElement;
  return a && (a.tagName === 'INPUT' && !['range', 'checkbox', 'color', 'button'].includes(a.type) || a.tagName === 'TEXTAREA' || a.isContentEditable || a.tagName === 'SELECT');
}
