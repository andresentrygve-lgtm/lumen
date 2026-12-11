// Lumen – geometri: homografi, mesh-interpolasjon, triangulering, mapping/invers mapping.
// Alle punkter er normaliserte utgangskoordinater [0..1], y nedover.

export function homography(src, dst) {
  // Løs 8x8 for H slik at dst ~ H * src
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

function solve(A, b) {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

export const UNIT = [[0, 0], [1, 0], [1, 1], [0, 1]];

export function applyH(H, u, v) {
  const x = H[0] * u + H[1] * v + H[2];
  const y = H[3] * u + H[4] * v + H[5];
  const w = H[6] * u + H[7] * v + H[8];
  return [x / w, y / w, w];
}

// ---------- Mesh (Catmull-Rom bikubisk gjennom kontrollpunktene) ----------
function cr(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function meshGet(pts, cols, rows, c, r) {
  // Ekstrapoler utenfor kantene for jevn kurve
  const cc = Math.max(0, Math.min(cols, c)), rc = Math.max(0, Math.min(rows, r));
  let p = pts[rc * (cols + 1) + cc];
  if (c !== cc || r !== rc) {
    const ci = c < 0 ? 1 : c > cols ? cols - 1 : cc;
    const ri = r < 0 ? 1 : r > rows ? rows - 1 : rc;
    const q = pts[ri * (cols + 1) + ci];
    p = [2 * p[0] - q[0], 2 * p[1] - q[1]];
  }
  return p;
}

export function meshMap(pts, cols, rows, u, v) {
  const gu = Math.max(0, Math.min(1, u)) * cols, gv = Math.max(0, Math.min(1, v)) * rows;
  const i = Math.min(cols - 1, Math.floor(gu)), j = Math.min(rows - 1, Math.floor(gv));
  const tu = gu - i, tv = gv - j;
  const out = [0, 0];
  for (let k = 0; k < 2; k++) {
    const col = [];
    for (let r = -1; r <= 2; r++) {
      col.push(cr(
        meshGet(pts, cols, rows, i - 1, j + r)[k], meshGet(pts, cols, rows, i, j + r)[k],
        meshGet(pts, cols, rows, i + 1, j + r)[k], meshGet(pts, cols, rows, i + 2, j + r)[k], tu));
    }
    out[k] = cr(col[0], col[1], col[2], col[3], tv);
  }
  return out;
}

export function gridPoints(cols, rows, mapFn) {
  const pts = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) pts.push(mapFn(c / cols, r / rows));
  return pts;
}

// ---------- Polygon ----------
export function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: Math.max(1e-6, x1 - x0), h: Math.max(1e-6, y1 - y0) };
}

function area(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

// Øre-klipping – returnerer indekstriplett-liste
export function triangulate(pts) {
  const n = pts.length;
  if (n < 3) return [];
  const idx = [...Array(n).keys()];
  if (area(pts) < 0) idx.reverse();
  const tris = [];
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 5000) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      if (cross(a, b, c) <= 1e-12) continue;
      let ok = true;
      for (const j of idx) {
        if (j === ia || j === ib || j === ic) continue;
        if (inside(pts[j], a, b, c)) { ok = false; break; }
      }
      if (!ok) continue;
      tris.push(ia, ib, ic);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) { // selvkryssende – fall tilbake til vifte
      for (let i = 1; i < idx.length - 1; i++) tris.push(idx[0], idx[i], idx[i + 1]);
      return tris;
    }
  }
  if (idx.length === 3) tris.push(idx[0], idx[1], idx[2]);
  return tris;
}

export function pointInPoly(p, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

// ---------- Flate-mapping (uv -> utgang) ----------
const hCache = new WeakMap();
export function surfaceH(s) {
  const key = s.points.flat().join(',');
  let e = hCache.get(s.points);
  if (!e || e.key !== key) { e = { key, H: homography(UNIT, s.points), Hi: homography(s.points, UNIT) }; hCache.set(s.points, e); }
  return e;
}

export function surfaceMap(s, u, v) {
  if (s.type === 'quad') {
    const { H } = surfaceH(s);
    if (!H) return [s.points[0][0], s.points[0][1]];
    const [x, y] = applyH(H, u, v); return [x, y];
  }
  if (s.type === 'mesh') return meshMap(s.points, s.mesh.cols, s.mesh.rows, u, v);
  const b = bbox(s.points);
  return [b.x0 + u * b.w, b.y0 + v * b.h];
}

export function surfaceUnmap(s, x, y, guess = [0.5, 0.5]) {
  if (s.type === 'poly') { const b = bbox(s.points); return [(x - b.x0) / b.w, (y - b.y0) / b.h]; }
  if (s.type === 'quad') {
    const { Hi } = surfaceH(s);
    if (Hi) { const [u, v] = applyH(Hi, x, y); return [u, v]; }
  }
  // Newton-iterasjon (mesh)
  let [u, v] = guess;
  const e = 1e-4;
  for (let it = 0; it < 30; it++) {
    const [fx, fy] = surfaceMap(s, u, v);
    const rx = fx - x, ry = fy - y;
    if (Math.abs(rx) + Math.abs(ry) < 1e-7) break;
    const [ax, ay] = surfaceMap(s, u + e, v), [bx, by] = surfaceMap(s, u, v + e);
    const j00 = (ax - fx) / e, j10 = (ay - fy) / e, j01 = (bx - fx) / e, j11 = (by - fy) / e;
    const det = j00 * j11 - j01 * j10;
    if (Math.abs(det) < 1e-12) break;
    u -= (j11 * rx - j01 * ry) / det;
    v -= (-j10 * rx + j00 * ry) / det;
    u = Math.max(-0.5, Math.min(1.5, u)); v = Math.max(-0.5, Math.min(1.5, v));
  }
  return [u, v];
}

// Omriss av flaten i utgangskoordinater (for tegning og treff)
export function surfaceOutline(s, seg = 12) {
  if (s.type === 'poly') return s.points;
  const n = s.type === 'quad' ? 1 : seg;
  const out = [];
  const edge = (u0, v0, u1, v1) => { for (let i = 0; i < n; i++) { const t = i / n; out.push(surfaceMap(s, u0 + (u1 - u0) * t, v0 + (v1 - v0) * t)); } };
  edge(0, 0, 1, 0); edge(1, 0, 1, 1); edge(1, 1, 0, 1); edge(0, 1, 0, 0);
  return out;
}

// Omtrentlig sideforhold for flaten (bredde/høyde i piksler)
export function surfaceAspect(s, outAspect) {
  const d = (a, b) => Math.hypot((b[0] - a[0]) * outAspect, b[1] - a[1]);
  const p = (u, v) => surfaceMap(s, u, v);
  const w = (d(p(0, 0), p(1, 0)) + d(p(0, 1), p(1, 1))) / 2 || 1e-3;
  const h = (d(p(0, 0), p(0, 1)) + d(p(1, 0), p(1, 1))) / 2 || 1e-3;
  return w / h;
}
