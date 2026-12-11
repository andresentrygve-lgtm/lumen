// Lumen – mobil fjernkontroll.
import { connect } from '/web/common/client.js';
import { surfaceMap, surfaceOutline } from '/shared/geometry.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const buzz = (ms = 8) => navigator.vibrate?.(ms);

let client = null, P = null, L = null;
let step = localStorage.getItem('lumen.step') || 'mid';
let zoom = false;
const STEPS = { fine: { btn: 1, pad: 0.08 }, mid: { btn: 5, pad: 0.4 }, coarse: { btn: 20, pad: 2 } };

// ---------- PIN ----------
let pin = '';
const savedPin = localStorage.getItem('lumen.pin');
function drawDots() { $('#pinDots').querySelectorAll('span').forEach((d, i) => d.classList.toggle('on', i < pin.length)); }
$('#keypad').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  buzz(5);
  if (b.dataset.k === 'del') pin = pin.slice(0, -1);
  else if (pin.length < 4) pin += b.textContent;
  drawDots();
  if (pin.length === 4) start(pin);
});

function start(p) {
  client?.close();
  client = connect({
    role: 'mobile', pin: p,
    onAuth: (m) => {
      if (m.ok) { localStorage.setItem('lumen.pin', p); $('#pinView').hidden = true; $('#mainView').hidden = false; }
      else {
        client.close(); client = null; pin = ''; drawDots();
        localStorage.removeItem('lumen.pin');
        $('#pinView').hidden = false; $('#mainView').hidden = true;
        $('#pinMsg').textContent = m.reason || 'Feil PIN'; $('#pinMsg').classList.add('err');
        $('#pinDots').classList.add('shake'); setTimeout(() => $('#pinDots').classList.remove('shake'), 400);
        buzz([30, 40, 30]);
      }
    },
    onState: (m) => { P = m.project; L = m.live; render(); },
    onStatus: (s) => { $('#offline').hidden = s !== 'frakoblet' || $('#mainView').hidden; $('#connDot').classList.toggle('off', s !== 'tilkoblet'); },
  });
}
if (savedPin) start(savedPin);

const act = (a) => client?.action(a);

// ---------- Hjelpere ----------
function sel() { return L?.selection || {}; }
function surface() { return P?.surfaces.find((s) => s.id === sel().sid); }
function maskOf(s) { return sel().mask ? s?.masks.find((m) => m.id === sel().mask) : null; }
function points(s) { const m = maskOf(s); return m ? m.points.map(([u, v]) => surfaceMap(s, u, v)) : s?.points || []; }

// ---------- Rendering ----------
let chipsKey = '', cuesKey = '', layersKey = '', targetKey = '';
function render() {
  if (!P) return;
  $('#projName').textContent = P.name;
  $('#blackout').classList.toggle('on', P.output.blackout);
  $('#blackout').textContent = P.output.blackout ? 'BLACKOUT PÅ' : 'BLACKOUT';
  const ck = JSON.stringify([P.surfaces.map((s) => [s.id, s.name]), sel().sid]);
  if (ck !== chipsKey) {
    chipsKey = ck;
    $('#surfaces').innerHTML = P.surfaces.map((s) => `<button data-sid="${s.id}" class="${s.id === sel().sid ? 'on' : ''}">${esc(s.name)}</button>`).join('') || '<span class="empty" style="padding:8px">Ingen flater</span>';
    $('#surfaces .on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }
  const s = surface();
  const tk = JSON.stringify([s?.id, s?.masks.map((m) => [m.id, m.name]), sel().mask]);
  if (tk !== targetKey) {
    targetKey = tk;
    $('#targetRow').innerHTML = s && s.masks.length ? `<button class="surf ${!sel().mask ? 'on' : ''}" data-mask="">Flate</button>` + s.masks.map((m) => `<button class="${sel().mask === m.id ? 'on' : ''}" data-mask="${m.id}">${esc(m.name)}</button>`).join('') : '';
  }
  const pts = points(s);
  $('#ptLabel').textContent = s ? `Punkt ${sel().idx + 1} av ${pts.length}` : 'Velg en flate';
  $('#ptSub').textContent = s ? (maskOf(s) ? `Maske · ${maskOf(s).name}` : `${s.name}${s.type === 'quad' ? ' · ' + ['øverst venstre', 'øverst høyre', 'nederst høyre', 'nederst venstre'][sel().idx] : ''}`) : '';
  const pt = pts[sel().idx];
  $('#coords').textContent = pt ? `x ${(pt[0] * P.output.width).toFixed(1)} · y ${(pt[1] * P.output.height).toFixed(1)} px` : '';
  $('#step').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === step));
  $('#mapZoom').classList.toggle('on', zoom);

  const qk = JSON.stringify([P.cues.map((c) => [c.id, c.name, c.fade]), P.activeCue]);
  if (qk !== cuesKey) {
    cuesKey = qk;
    $('#cueList').innerHTML = P.cues.map((c, i) => `<button class="cue ${c.id === P.activeCue ? 'on' : ''}" data-cue="${c.id}"><span class="n">${i + 1}</span><span><b>${esc(c.name)}</b><small>Overgang ${c.fade} s</small></span></button>`).join('') || '<div class="empty">Ingen cues. Lag dem på maskinen.</div>';
  }
  const br = $('#bright'); if (!br.matches(':active')) { br.value = P.output.brightness; fill(br); }
  $('#brightVal').textContent = Math.round(P.output.brightness * 100) + '%';
  $('#calib').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === (P.output.calib || 'off')));
  $('#showPoint').checked = !!P.output.showPoint;
  const lk = JSON.stringify(P.surfaces.map((s) => [s.id, s.name, s.visible]));
  if (lk !== layersKey) {
    layersKey = lk;
    $('#layerList').innerHTML = P.surfaces.map((s) => `<div class="layer-row" data-sid="${s.id}"><span class="nm">${esc(s.name)}</span><input type="range" min="0" max="1" step="0.01" data-op><span class="switch"><input type="checkbox" data-vis ${s.visible ? 'checked' : ''}><span></span></span></div>`).join('');
  }
  $('#layerList').querySelectorAll('[data-sid]').forEach((row) => {
    const s2 = P.surfaces.find((x) => x.id === row.dataset.sid); if (!s2) return;
    const r = row.querySelector('[data-op]'); if (!r.matches(':active')) { r.value = s2.opacity; fill(r); }
    row.querySelector('[data-vis]').checked = s2.visible;
  });
  drawMap();
}
function fill(el) { el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min)) * 100 + '%'); }

// ---------- Minikart ----------
const map = $('#map'), g = map.getContext('2d');
let view = { x: 0, y: 0, w: 1, h: 1 };
function mapView(W, H) {
  const A = P.output.width / P.output.height;
  let w = W - 24, h = w / A; if (h > H - 24) { h = H - 24; w = h * A; }
  let x = (W - w) / 2, y = (H - h) / 2;
  const s = surface(), pt = points(s)[sel().idx];
  if (zoom && pt) { const z = 6; w *= z; h *= z; x = W / 2 - pt[0] * w; y = H / 2 - pt[1] * h; }
  return { x, y, w, h };
}
function drawMap() {
  if (!P) return;
  const dpr = window.devicePixelRatio || 1, W = map.clientWidth, H = map.clientHeight;
  if (map.width !== Math.round(W * dpr)) { map.width = Math.round(W * dpr); map.height = Math.round(H * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  view = mapView(W, H);
  const T = ([x, y]) => [view.x + x * view.w, view.y + y * view.h];
  g.strokeStyle = 'rgba(255,255,255,.15)'; g.strokeRect(view.x, view.y, view.w, view.h);
  if (zoom) { // pikselrutenett rundt punktet
    const px = view.w / P.output.width;
    if (px > 4) { g.strokeStyle = 'rgba(255,255,255,.05)'; g.beginPath(); for (let i = 0; i <= P.output.width; i += 1) { const x = view.x + i * px; if (x < 0 || x > W) continue; g.moveTo(x, 0); g.lineTo(x, H); } g.stroke(); }
  }
  const s0 = surface();
  for (const s of P.surfaces) {
    const on = s.id === s0?.id;
    const o = surfaceOutline(s, 16).map(T);
    g.beginPath(); o.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
    g.fillStyle = on ? 'rgba(76,194,255,.12)' : 'rgba(255,255,255,.04)'; g.fill();
    g.strokeStyle = on ? 'rgba(76,194,255,.95)' : 'rgba(255,255,255,.3)'; g.lineWidth = on ? 1.6 : 1; g.stroke();
    for (const m of s.masks || []) {
      const mp = m.points.map(([u, v]) => T(surfaceMap(s, u, v)));
      g.beginPath(); mp.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
      g.setLineDash([3, 3]); g.strokeStyle = on && sel().mask === m.id ? 'rgba(251,191,36,1)' : 'rgba(251,191,36,.4)'; g.stroke(); g.setLineDash([]);
    }
  }
  if (s0) {
    const masked = !!maskOf(s0), col = masked ? '251,191,36' : '76,194,255';
    points(s0).map(T).forEach(([x, y], i) => {
      const a = i === sel().idx;
      g.beginPath(); g.arc(x, y, a ? 9 : 6, 0, Math.PI * 2);
      g.fillStyle = a ? `rgb(${col})` : 'rgba(10,10,12,.9)'; g.fill();
      g.lineWidth = 2; g.strokeStyle = a ? '#fff' : `rgb(${col})`; g.stroke();
    });
  }
}
// Trykk på kartet = velg nærmeste punkt (også på andre flater)
map.addEventListener('pointerdown', (e) => {
  if (!P) return;
  const r = map.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  const T = ([x, y]) => [view.x + x * view.w, view.y + y * view.h];
  let best = null, bd = 44;
  const s0 = surface();
  const consider = (s, pts, mask) => pts.forEach((p, i) => { const [x, y] = T(p); const d = Math.hypot(x - mx, y - my) - (s === s0 ? 8 : 0); if (d < bd) { bd = d; best = { sid: s.id, idx: i, mask }; } });
  if (s0) consider(s0, points(s0), sel().mask);
  for (const s of P.surfaces) if (s !== s0) consider(s, s.points, null);
  if (best) { buzz(); act({ type: 'select', ...best }); }
});
$('#mapZoom').addEventListener('click', () => { zoom = !zoom; buzz(); render(); });
window.addEventListener('resize', drawMap);

// ---------- Valg ----------
$('#surfaces').addEventListener('click', (e) => { const b = e.target.closest('[data-sid]'); if (b) { buzz(); act({ type: 'select', sid: b.dataset.sid, idx: 0, mask: null }); } });
$('#targetRow').addEventListener('click', (e) => { const b = e.target.closest('[data-mask]'); if (b) { buzz(); act({ type: 'select', sid: sel().sid, idx: 0, mask: b.dataset.mask || null }); } });
const cyclePt = (d) => { const s = surface(); if (!s) return; const n = points(s).length; buzz(); act({ type: 'select', sid: s.id, mask: sel().mask, idx: (sel().idx + d + n) % n }); };
$('#ptPrev').addEventListener('click', () => cyclePt(-1));
$('#ptNext').addEventListener('click', () => cyclePt(1));
$('#step').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { step = b.dataset.v; localStorage.setItem('lumen.step', step); buzz(); render(); } });

// ---------- Flytting ----------
let acc = [0, 0], raf = 0;
function nudgePx(dx, dy) { // i prosjektorpiksler
  const s = surface(); if (!s || s.locked) return;
  acc[0] += dx; acc[1] += dy;
  if (!raf) raf = requestAnimationFrame(() => {
    raf = 0;
    const s2 = surface(); if (!s2) return;
    act({ type: 'point.nudge', sid: s2.id, idx: sel().idx, mask: sel().mask, dx: acc[0] / P.output.width, dy: acc[1] / P.output.height, coalesce: `m-${s2.id}-${sel().mask}-${sel().idx}` });
    acc = [0, 0];
  });
}
const pad = $('#pad'), dot = $('#padDot');
let last = null;
pad.addEventListener('pointerdown', (e) => { if (e.target.closest('.dpad')) return; pad.setPointerCapture(e.pointerId); last = [e.clientX, e.clientY]; pad.classList.add('active'); moveDot(e); buzz(4); });
pad.addEventListener('pointermove', (e) => {
  if (!last) return;
  const k = STEPS[step].pad;
  nudgePx((e.clientX - last[0]) * k, (e.clientY - last[1]) * k);
  last = [e.clientX, e.clientY]; moveDot(e);
});
const padEnd = () => { last = null; pad.classList.remove('active'); };
pad.addEventListener('pointerup', padEnd); pad.addEventListener('pointercancel', padEnd);
function moveDot(e) { const r = pad.getBoundingClientRect(); dot.style.left = e.clientX - r.left + 'px'; dot.style.top = e.clientY - r.top + 'px'; }

// Piltaster med autorepetisjon
document.querySelectorAll('.dpad [data-d]').forEach((b) => {
  let t1 = 0, t2 = 0;
  const [dx, dy] = b.dataset.d.split(',').map(Number);
  const once = () => { const st = STEPS[step].btn; nudgePx(dx * st, dy * st); buzz(6); };
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); once(); t1 = setTimeout(() => { t2 = setInterval(once, 70); }, 380); });
  const stop = () => { clearTimeout(t1); clearInterval(t2); };
  b.addEventListener('pointerup', stop); b.addEventListener('pointerleave', stop); b.addEventListener('pointercancel', stop);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
});
$('#undo').addEventListener('click', () => { buzz(); act({ type: 'undo' }); });
$('#redo').addEventListener('click', () => { buzz(); act({ type: 'redo' }); });

// ---------- Blackout, cues, lys ----------
$('#blackout').addEventListener('click', () => { buzz(20); act({ type: 'blackout' }); });
$('#go').addEventListener('click', () => { buzz(15); act({ type: 'cue.go', step: 1 }); });
$('#cueList').addEventListener('click', (e) => { const c = e.target.closest('[data-cue]'); if (c) { buzz(12); act({ type: 'cue.go', id: c.dataset.cue }); } });
$('#bright').addEventListener('input', (e) => { fill(e.target); $('#brightVal').textContent = Math.round(e.target.value * 100) + '%'; act({ type: 'output.brightness', value: +e.target.value }); });
$('#calib').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { buzz(); act({ type: 'output.calib', value: b.dataset.v }); } });
$('#showPoint').addEventListener('change', (e) => act({ type: 'output.showPoint', value: e.target.checked }));
$('#layerList').addEventListener('input', (e) => {
  const row = e.target.closest('[data-sid]'); if (!row) return;
  if (e.target.matches('[data-op]')) { fill(e.target); act({ type: 'surface.update', sid: row.dataset.sid, patch: { opacity: +e.target.value }, coalesce: 'm-op-' + row.dataset.sid }); }
  if (e.target.matches('[data-vis]')) act({ type: 'surface.update', sid: row.dataset.sid, patch: { visible: e.target.checked } });
});

// ---------- Faner ----------
document.querySelectorAll('.m-nav [data-tab]').forEach((b) => b.addEventListener('click', () => {
  buzz(4);
  document.querySelectorAll('.m-nav [data-tab]').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach((t) => (t.hidden = t.id !== 'tab-' + b.dataset.tab));
  drawMap();
}));

// Hold skjermen våken (der det støttes)
async function wake() { try { await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
wake();
