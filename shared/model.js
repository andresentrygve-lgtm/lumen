// Lumen – prosjektmodell og reducer. Brukes av server (autoritativ) og klienter.
import { surfaceMap, surfaceUnmap, gridPoints, bbox, homography, applyH, UNIT } from './geometry.js';

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 10);
export const clone = (o) => JSON.parse(JSON.stringify(o));

export const GENERATORS = [
  { id: 'smoke', name: 'Røyk' },
  { id: 'ink', name: 'Flytende blekk' },
  { id: 'particles', name: 'Partikler' },
  { id: 'waves', name: 'Bølger' },
  { id: 'aurora', name: 'Nordlys' },
  { id: 'gradient', name: 'Støygradient' },
  { id: 'rays', name: 'Lysstråler' },
  { id: 'pulse', name: 'Puls' },
  { id: 'snow', name: 'Snøfall', xmas: true },
  { id: 'stars', name: 'Betlehemsstjerne', xmas: true },
  { id: 'candles', name: 'Stearinlys', xmas: true },
  { id: 'fairylights', name: 'Julelys', xmas: true },
  { id: 'stainedglass', name: 'Glassmaleri', xmas: true },
];

export const PALETTES = {
  nordlys: { name: 'Nordlys', colors: ['#020814', '#0b3d3a', '#1fd39a', '#6ef2c5', '#8b5cf6'] },
  glod: { name: 'Glød', colors: ['#0a0201', '#4a0d02', '#c2410c', '#f59e0b', '#fde68a'] },
  hav: { name: 'Hav', colors: ['#01040d', '#0a1f4d', '#1d4ed8', '#38bdf8', '#e0f2fe'] },
  solnedgang: { name: 'Solnedgang', colors: ['#0d0214', '#4c0f45', '#be185d', '#fb7185', '#fed7aa'] },
  gull: { name: 'Gull', colors: ['#050302', '#3b2508', '#a16207', '#eab308', '#fff7d6'] },
  is: { name: 'Is', colors: ['#000306', '#0c2a3a', '#5eb6d6', '#c7f0ff', '#ffffff'] },
  rosa: { name: 'Lavendel', colors: ['#06030d', '#2e1065', '#7c3aed', '#c4b5fd', '#fdf4ff'] },
  mono: { name: 'Monokrom', colors: ['#000000', '#202020', '#6b6b6b', '#c8c8c8', '#ffffff'] },
  julerod: { name: 'Julerød', colors: ['#060102', '#3f0609', '#b91c1c', '#f59e0b', '#fff3d6'] },
  grantre: { name: 'Grantre', colors: ['#010402', '#06281a', '#15803d', '#d4a017', '#fff8e1'] },
  vinternatt: { name: 'Vinternatt', colors: ['#00020a', '#0a1a3f', '#3b6fb6', '#cfe8ff', '#ffffff'] },
  stearinlys: { name: 'Stearinlys', colors: ['#030100', '#2a1002', '#c2410c', '#fbbf24', '#fff4d6'] },
  advent: { name: 'Advent', colors: ['#03010a', '#2e1065', '#6d28d9', '#f5c451', '#fff7e0'] },
  julefarger: { name: 'Julefarger', colors: ['#020203', '#dc2626', '#16a34a', '#f59e0b', '#fff6e0'] },
};

export const SURFACE_TYPES = { quad: 'Firkant', poly: 'Polygon', mesh: 'Mesh' };

// Tekst på en flate, f.eks. «VIPS: 123456». Bakgrunnen er gjennomsiktig, så teksten kan ligge over en annen flate.
export const TEXT_DEFAULTS = {
  text: 'VIPS: 123456', textColor: '#ffffff', textBg: '#000000', textBgOn: false,
  textSize: 0.8, textWeight: 'bold', textFont: 'sans', textAlign: 'center', textGlow: 0.3,
};

export function defaultContent() {
  return {
    kind: 'shader', color: '#ffffff', mediaId: null, fit: 'fill', loop: true, speed: 1,
    shader: 'smoke', palette: 'nordlys', params: { speed: 0.5, scale: 0.5, intensity: 0.7 }, audio: 0,
    ...TEXT_DEFAULTS,
  };
}

export function defaultProject() {
  return {
    version: 1,
    name: 'Uten tittel',
    output: { width: 1920, height: 1080, brightness: 1, blackout: false, calib: 'off', showPoint: true },
    audio: { enabled: false, deviceId: '', gain: 1 },
    media: [],
    surfaces: [],
    cues: [],
    activeCue: null,
    defaultFade: 2,
    customShaders: [], // AI-genererte generatorer: {id, name, prompt, code, palette}
  };
}

export function newSurface(type, p, at) {
  const n = p.surfaces.filter((s) => s.type === type).length + 1;
  const off = (p.surfaces.length % 5) * 0.03;
  const cx = at?.[0] ?? 0.5 + off, cy = at?.[1] ?? 0.5 + off;
  const w = 0.34, h = 0.5;
  const s = {
    id: uid('s'), name: `${SURFACE_TYPES[type]} ${n}`, type, visible: true, opacity: 1, locked: false,
    points: [], mesh: { cols: 3, rows: 3 }, content: defaultContent(), masks: [],
  };
  const quad = [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]];
  if (type === 'quad') s.points = quad;
  else if (type === 'poly') {
    s.points = [];
    for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + i * Math.PI * 2 / 6; s.points.push([cx + Math.cos(a) * w / 2, cy + Math.sin(a) * h / 2]); }
  } else {
    s.points = gridPoints(s.mesh.cols, s.mesh.rows, (u, v) => [quad[0][0] + u * w, quad[0][1] + v * h]);
  }
  if (p.surfaces.length) s.content.shader = GENERATORS[p.surfaces.length % GENERATORS.length].id;
  return s;
}

export const MASK_SHAPES = { rect: 'Rektangel', circle: 'Sirkel', cross: 'Kors', free: 'Fri form' };

export function maskShape(shape) {
  if (shape === 'circle') {
    const pts = []; for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2; pts.push([0.5 + Math.cos(a) * 0.35, 0.5 + Math.sin(a) * 0.35]); }
    return pts;
  }
  if (shape === 'cross') { // latinsk kors
    const a = 0.4, b = 0.6, t = 0.08, arm0 = 0.24, arm1 = 0.40, bot = 0.95;
    return [[a, t], [b, t], [b, arm0], [0.85, arm0], [0.85, arm1], [b, arm1], [b, bot], [a, bot], [a, arm1], [0.15, arm1], [0.15, arm0], [a, arm0]];
  }
  if (shape === 'free') return [[0.3, 0.25], [0.7, 0.25], [0.6, 0.75], [0.4, 0.75]];
  return [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8], [0.2, 0.8]];
}

const findS = (p, id) => p.surfaces.find((s) => s.id === id);

function deepMerge(t, src) {
  for (const k of Object.keys(src)) {
    const v = src[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && t[k] && typeof t[k] === 'object') deepMerge(t[k], v);
    else t[k] = v;
  }
  return t;
}

function getPts(s, mask) {
  if (!mask) return s.points;
  const m = s.masks.find((m) => m.id === mask);
  return m ? m.points : null;
}

// Handlinger som ikke skal i angre-historikken
export const NO_HISTORY = new Set(['media.patch', 'select', 'blackout', 'output.brightness', 'output.calib', 'output.showPoint', 'audio.update']);

// Reducer: muterer p (en klon) og returnerer et valgfritt resultat.
export function reduce(p, a, live) {
  const s = a.sid ? findS(p, a.sid) : null;
  switch (a.type) {
    case 'surface.add': {
      const ns = newSurface(a.kind || 'quad', p, a.at);
      if (a.content) deepMerge(ns.content, a.content);
      p.surfaces.push(ns);
      if (live) live.selection = { sid: ns.id, idx: 0, mask: null };
      return ns.id;
    }
    case 'surface.remove':
      p.surfaces = p.surfaces.filter((x) => x.id !== a.sid);
      for (const c of p.cues) delete c.surfaces[a.sid];
      if (live?.selection?.sid === a.sid) live.selection = { sid: p.surfaces.at(-1)?.id || null, idx: 0, mask: null };
      return;
    case 'surface.duplicate': {
      if (!s) return;
      const d = clone(s); d.id = uid('s'); d.name = s.name + ' kopi';
      d.points = d.points.map(([x, y]) => [x + 0.02, y + 0.02]);
      d.masks.forEach((m) => (m.id = uid('m')));
      p.surfaces.splice(p.surfaces.indexOf(s) + 1, 0, d);
      if (live) live.selection = { sid: d.id, idx: 0, mask: null };
      return d.id;
    }
    case 'surface.update':
      if (s) deepMerge(s, a.patch); return;
    case 'surface.order': {
      if (!s) return;
      const i = p.surfaces.indexOf(s);
      const j = a.to != null ? a.to : i + a.dir;
      if (j < 0 || j >= p.surfaces.length) return;
      p.surfaces.splice(i, 1); p.surfaces.splice(j, 0, s);
      return;
    }
    case 'point.set': {
      const pts = s && getPts(s, a.mask); if (!pts || !pts[a.idx]) return;
      pts[a.idx] = [a.x, a.y]; return;
    }
    case 'points.set': {
      const pts = s && getPts(s, a.mask); if (!pts) return;
      for (const [i, x, y] of a.list) if (pts[i]) pts[i] = [x, y];
      return;
    }
    case 'point.nudge': { // dx/dy i utgangskoordinater
      const pts = s && getPts(s, a.mask); if (!pts || !pts[a.idx]) return;
      if (!a.mask) { pts[a.idx] = [pts[a.idx][0] + a.dx, pts[a.idx][1] + a.dy]; return; }
      const [u, v] = pts[a.idx];
      const [x, y] = surfaceMap(s, u, v);
      pts[a.idx] = surfaceUnmap(s, x + a.dx, y + a.dy, [u, v]);
      return;
    }
    case 'surface.translate':
      if (!s) return;
      s.points = s.points.map(([x, y]) => [x + a.dx, y + a.dy]); return;
    case 'point.insert': {
      const pts = s && getPts(s, a.mask); if (!pts) return;
      pts.splice(a.after + 1, 0, [a.x, a.y]);
      if (live) live.selection = { sid: s.id, idx: a.after + 1, mask: a.mask || null };
      return;
    }
    case 'point.delete': {
      const pts = s && getPts(s, a.mask); if (!pts || pts.length <= 3) return;
      if (!a.mask && s.type !== 'poly') return;
      pts.splice(a.idx, 1); return;
    }
    case 'mesh.resize': {
      if (!s || s.type !== 'mesh') return;
      const cols = Math.max(1, Math.min(16, a.cols)), rows = Math.max(1, Math.min(16, a.rows));
      s.points = gridPoints(cols, rows, (u, v) => surfaceMap(s, u, v));
      s.mesh = { cols, rows };
      return;
    }
    case 'surface.toMesh': {
      if (!s || s.type === 'mesh') return;
      const cols = a.cols || 4, rows = a.rows || 4;
      s.points = gridPoints(cols, rows, (u, v) => surfaceMap(s, u, v));
      s.type = 'mesh'; s.mesh = { cols, rows };
      return;
    }
    case 'surface.resetGeometry': {
      if (!s) return;
      const b = bbox(s.points);
      const q = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
      if (s.type === 'quad') s.points = q;
      else if (s.type === 'mesh') s.points = gridPoints(s.mesh.cols, s.mesh.rows, (u, v) => [b.x0 + u * b.w, b.y0 + v * b.h]);
      return;
    }
    case 'mask.add': {
      if (!s) return;
      const m = { id: uid('m'), name: `${MASK_SHAPES[a.shape] || 'Maske'} ${s.masks.length + 1}`, mode: a.shape === 'rect' ? 'exclude' : 'include', feather: 0, enabled: true, points: maskShape(a.shape) };
      s.masks.push(m);
      if (live) live.selection = { sid: s.id, idx: 0, mask: m.id };
      return m.id;
    }
    case 'mask.update': {
      const m = s?.masks.find((m) => m.id === a.mask); if (m) deepMerge(m, a.patch); return;
    }
    case 'mask.remove':
      if (s) s.masks = s.masks.filter((m) => m.id !== a.mask);
      if (live?.selection?.mask === a.mask) live.selection.mask = null;
      return;
    case 'media.add':
      p.media.push(a.media); return;
    case 'media.patch': // fra serveren: videooptimalisering ferdig osv.
      for (const m of p.media) if (m.file === a.file) Object.assign(m, a.patch);
      return;
    case 'media.remove':
      p.media = p.media.filter((m) => m.id !== a.id);
      for (const x of p.surfaces) if (x.content.mediaId === a.id) x.content.mediaId = null;
      return;
    case 'output.update':
      deepMerge(p.output, a.patch); return;
    case 'output.brightness':
      p.output.brightness = Math.max(0, Math.min(1, a.value)); return;
    case 'output.calib':
      p.output.calib = a.value; return;
    case 'output.showPoint':
      p.output.showPoint = !!a.value; return;
    case 'audio.update':
      deepMerge(p.audio, a.patch); return;
    case 'blackout':
      p.output.blackout = a.value != null ? !!a.value : !p.output.blackout; return;
    case 'project.rename':
      p.name = a.name; return;
    case 'project.update':
      deepMerge(p, a.patch); return;
    case 'cue.save': {
      const c = { id: uid('c'), name: a.name || `Cue ${p.cues.length + 1}`, fade: a.fade ?? p.defaultFade, surfaces: snapshotCue(p) };
      p.cues.push(c); p.activeCue = c.id;
      return c.id;
    }
    case 'cue.overwrite': {
      const c = p.cues.find((c) => c.id === a.id); if (c) { c.surfaces = snapshotCue(p); p.activeCue = c.id; } return;
    }
    case 'cue.update': {
      const c = p.cues.find((c) => c.id === a.id); if (c) deepMerge(c, a.patch); return;
    }
    case 'cue.remove':
      p.cues = p.cues.filter((c) => c.id !== a.id);
      if (p.activeCue === a.id) p.activeCue = null;
      return;
    case 'cue.move': {
      const i = p.cues.findIndex((c) => c.id === a.id), j = i + a.dir;
      if (i < 0 || j < 0 || j >= p.cues.length) return;
      const [c] = p.cues.splice(i, 1); p.cues.splice(j, 0, c); return;
    }
    case 'cue.go': {
      let c = p.cues.find((c) => c.id === a.id);
      if (a.step) {
        const i = p.cues.findIndex((c) => c.id === p.activeCue);
        c = p.cues[Math.max(0, Math.min(p.cues.length - 1, i + a.step))];
        if (i < 0) c = p.cues[0];
      }
      if (!c) return;
      for (const [sid, st] of Object.entries(c.surfaces)) {
        const x = findS(p, sid); if (!x) continue;
        x.visible = st.visible; x.opacity = st.opacity; x.content = clone(st.content);
      }
      p.activeCue = c.id;
      if (live) live.fade = { seq: (live.fade?.seq || 0) + 1, duration: a.fade ?? c.fade };
      return c.id;
    }
    case 'shader.add':
      p.customShaders = (p.customShaders || []).filter((x) => x.id !== a.shader.id);
      p.customShaders.push(a.shader); return a.shader.id;
    case 'shader.update': {
      const sh = (p.customShaders || []).find((x) => x.id === a.id); if (sh) Object.assign(sh, a.patch); return;
    }
    case 'shader.remove':
      p.customShaders = (p.customShaders || []).filter((x) => x.id !== a.id);
      for (const x of p.surfaces) if (x.content.shader === a.id) x.content.shader = 'smoke';
      for (const c of p.cues) for (const st of Object.values(c.surfaces)) if (st.content.shader === a.id) st.content.shader = 'smoke';
      return;
    case 'select':
      if (live) live.selection = { sid: a.sid ?? null, idx: a.idx ?? 0, mask: a.mask ?? null };
      return;
  }
}

function snapshotCue(p) {
  const o = {};
  for (const s of p.surfaces) o[s.id] = { visible: s.visible, opacity: s.opacity, content: clone(s.content) };
  return o;
}

// Migrer/valider innlastet prosjekt
export function normalizeProject(p) {
  const d = defaultProject();
  const out = { ...d, ...p, output: { ...d.output, ...(p.output || {}) }, audio: { ...d.audio, ...(p.audio || {}) } };
  out.surfaces = (p.surfaces || []).map((s) => ({
    visible: true, opacity: 1, locked: false, masks: [], mesh: { cols: 3, rows: 3 }, ...s,
    content: { ...defaultContent(), ...(s.content || {}), params: { ...defaultContent().params, ...(s.content?.params || {}) } },
  }));
  out.media = p.media || []; out.cues = p.cues || []; out.customShaders = p.customShaders || [];
  return out;
}

export { homography, applyH, UNIT };
