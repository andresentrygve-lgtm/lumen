// Lumen – WebGL2-renderer. Felles for prosjektorutgang og forhåndsvisning i kontrollvinduet.
import { homography, UNIT, meshMap, triangulate, bbox, surfaceAspect, surfaceMap, surfaceOutline } from '/shared/geometry.js';
import { PALETTES, TEXT_DEFAULTS } from '/shared/model.js';
import { generatorSource } from './shaders.js';

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const VS_WARP = `#version 300 es
in vec3 a_pos; in vec2 a_uv;
uniform vec4 u_view;
out vec2 v_uv;
void main(){ v_uv = a_uv; gl_Position = vec4(a_pos.xy * u_view.xy + u_view.zw * a_pos.z, 0.0, a_pos.z); }`;

const FS_WARP = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_a, u_b, u_mask;
uniform vec4 u_xa, u_xb;
uniform float u_mix, u_opacity, u_hasMask, u_master;
out vec4 o;
vec4 samp(sampler2D t, vec4 x, vec2 uv) {
  vec2 q = (uv - 0.5) * x.xy + 0.5;
  if (x.z > 0.5 && (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0)) return vec4(0.0);
  return texture(t, q);
}
// x.w = 1: teksturen er allerede forhåndsmultiplisert med alfa (bilder og tekst)
vec4 pm(vec4 c, float p) { return p > 0.5 ? c : vec4(c.rgb * c.a, c.a); }
void main() {
  vec4 c = mix(pm(samp(u_b, u_xb, v_uv), u_xb.w), pm(samp(u_a, u_xa, v_uv), u_xa.w), u_mix);
  float m = u_hasMask > 0.5 ? texture(u_mask, v_uv).r : 1.0;
  float k = u_opacity * m;
  o = vec4(c.rgb * k * u_master, c.a * k);
}`;

const VS_LINE = `#version 300 es
in vec2 a_pos; uniform vec4 u_view; uniform vec2 u_px;
void main(){ vec2 c = vec2(a_pos.x * 2.0 - 1.0, 1.0 - a_pos.y * 2.0); gl_Position = vec4(c * u_view.xy + u_view.zw, 0.0, 1.0); }`;
const FS_LINE = `#version 300 es
precision mediump float; uniform vec4 u_color; out vec4 o; void main(){ o = vec4(u_color.rgb * u_color.a, u_color.a); }`;

function hexToRgb(h) {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
}

// ---------- Tekst ----------
// Inter følger med appen (virker uten nett); serif bruker maskinens egne skrifter.
const fontState = { ready: 0 };
function loadFonts() {
  if (fontState.loading || typeof FontFace === 'undefined') return;
  fontState.loading = true;
  const faces = [
    new FontFace('LumenSans', "url('/fonts/inter-latin-wght-normal.woff2') format('woff2')", { weight: '100 900', unicodeRange: 'U+0000-00FF, U+2000-206F, U+20AC, U+2122' }),
    new FontFace('LumenSans', "url('/fonts/inter-latin-ext-wght-normal.woff2') format('woff2')", { weight: '100 900', unicodeRange: 'U+0100-02AF, U+1E00-1EFF' }),
  ];
  Promise.all(faces.map((f) => f.load().then((x) => document.fonts.add(x)).catch(() => {}))).then(() => { fontState.ready++; });
}
const FONTS = {
  sans: "LumenSans, 'Segoe UI', -apple-system, 'Helvetica Neue', Arial, sans-serif",
  serif: "Georgia, 'Times New Roman', Times, serif",
};
export function drawText(g, c, w, h) {
  g.clearRect(0, 0, w, h);
  if (c.textBgOn) { g.fillStyle = c.textBg; g.fillRect(0, 0, w, h); }
  const lines = String(c.text ?? '').split('\n');
  if (!lines.some((l) => l.trim())) return;
  const family = FONTS[c.textFont] || FONTS.sans, weight = c.textWeight === 'normal' ? 400 : 700;
  const lh = 1.2, pad = Math.min(w, h) * 0.06 + Math.min(w, h) * 0.08 * (c.textGlow || 0);
  g.font = `${weight} 100px ${family}`;
  const widest = Math.max(1, ...lines.map((l) => g.measureText(l).width));
  const fit = Math.min(((w - 2 * pad) / widest) * 100, (h - 2 * pad) / (lines.length * lh));
  const fs = Math.max(4, fit * Math.max(0.05, Math.min(1, c.textSize ?? 0.8)));
  g.font = `${weight} ${fs}px ${family}`;
  g.fillStyle = c.textColor || '#ffffff';
  g.textBaseline = 'middle';
  const align = c.textAlign || 'center';
  g.textAlign = align;
  const x = align === 'left' ? pad : align === 'right' ? w - pad : w / 2;
  const y0 = h / 2 - ((lines.length - 1) * fs * lh) / 2;
  const draw = () => lines.forEach((l, i) => g.fillText(l, x, y0 + i * fs * lh));
  if (c.textGlow > 0) {
    g.save(); g.shadowColor = c.textColor || '#ffffff'; g.shadowBlur = fs * 0.5 * c.textGlow;
    g.globalAlpha = Math.min(1, c.textGlow * 1.5); draw(); draw(); g.restore();
  }
  draw();
}

export class Renderer {
  constructor(canvas, { mediaUrl = (f) => '/media/' + encodeURIComponent(f), isOutput = false, onStats } = {}) {
    this.canvas = canvas;
    this.mediaUrl = mediaUrl;
    this.isOutput = isOutput;
    this.onStats = onStats;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, premultipliedAlpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: !isOutput });
    if (!gl) throw new Error('WebGL2 er ikke tilgjengelig');
    this.gl = gl;
    this.project = null; this.live = null;
    this.view = [1, 1, 0, 0];
    this.audio = { level: 0, beat: 0 };
    this.surf = new Map();      // sid -> visningstilstand
    this.images = new Map();    // mediaId -> {tex, w, h, ok}
    this.colorTex = new Map();
    this.genProgs = new Map();
    this.master = 1;
    this.fadeSeq = null;
    this.frames = 0; this.fpsT = performance.now(); this.fps = 0;
    this.quality = 1;
    this.lastT = performance.now();
    this._initGL();
    loadFonts();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { location.reload(); });
  }

  _initGL() {
    const gl = this.gl;
    this.warpProg = this._program(VS_WARP, FS_WARP);
    this.lineProg = this._program(VS_LINE, FS_LINE);
    this.lineBuf = gl.createBuffer();
    this.vao = gl.createVertexArray();
    this.blank = this._tex1([0, 0, 0, 0]);
    this.white = this._tex1([255, 255, 255, 255]);
  }

  _shader(type, src) {
    const gl = this.gl, s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) + '\n' + src.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n'));
    return s;
  }
  _program(vs, fs) {
    const gl = this.gl, p = gl.createProgram();
    gl.attachShader(p, this._shader(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, this._shader(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace('[0]', '')] = gl.getUniformLocation(p, info.name); }
    return { p, u, a_pos: gl.getAttribLocation(p, 'a_pos'), a_uv: gl.getAttribLocation(p, 'a_uv') };
  }
  _tex1(rgba) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(rgba));
    return t;
  }
  _texParams(mip) {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  setView(sx, sy, ox, oy) { this.view = [sx, sy, ox, oy]; }
  setAudio(level, beat) { this.audio.level = level; this.audio.beat = beat; }

  setState(project, live) {
    const now = performance.now();
    const fadeSeq = live?.fade?.seq ?? 0;
    const isFade = this.fadeSeq !== null && fadeSeq !== this.fadeSeq;
    const dur = isFade ? Math.max(0, live.fade.duration || 0) * 1000 : 0;
    this.fadeSeq = fadeSeq;
    this.project = project; this.live = live;
    const seen = new Set();
    for (const s of project.surfaces) {
      seen.add(s.id);
      let st = this.surf.get(s.id);
      const target = s.visible ? s.opacity : 0;
      if (!st) {
        st = { cur: this._layer(s.content), prev: null, mixT0: 0, mixDur: 0, op: target, opFrom: target, opTo: target, opT0: now, opDur: 0, geoKey: '', maskKey: '' };
        this.surf.set(s.id, st);
      } else {
        const key = this._key(s.content);
        if (isFade && dur > 0 && key !== st.cur.key) {
          if (st.prev) this._freeLayer(st.prev);
          st.prev = st.cur; st.cur = this._layer(s.content);
          st.mixT0 = now; st.mixDur = dur;
        } else if (key !== st.cur.key) {
          this._updateLayer(st.cur, s.content);
        }
        if (target !== st.opTo) {
          st.opFrom = st.op; st.opTo = target; st.opT0 = now; st.opDur = isFade ? dur : 0;
        }
      }
      st.s = s;
    }
    for (const [id, st] of this.surf) if (!seen.has(id)) { this._freeLayer(st.cur); if (st.prev) this._freeLayer(st.prev); this._freeGeo(st); this.surf.delete(id); }
    // slett ubrukte bilder
    const used = new Set(project.media.map((m) => m.id));
    for (const [id, im] of this.images) if (!used.has(id)) { this.gl.deleteTexture(im.tex); this.images.delete(id); }
  }

  // ---------- Innholdslag ----------
  _key(content) {
    const f = content.kind === 'media' ? this.project?.media.find((m) => m.id === content.mediaId)?.file : '';
    return JSON.stringify(content) + '|' + (f || '');
  }
  _layer(content) { const L = { key: '', content: null, phase: Math.random() * 100, fbo: null, video: null }; this._updateLayer(L, content); return L; }
  _updateLayer(L, content) {
    L.key = this._key(content);
    L.content = JSON.parse(JSON.stringify(content));
    const media = this.project?.media.find((m) => m.id === content.mediaId);
    if (content.kind === 'media' && media?.type === 'video') {
      if (!L.video || L.video.file !== media.file) { this._freeVideo(L); L.video = this._video(media); }
      L.video.v.loop = content.loop !== false;
      L.video.v.playbackRate = Math.max(0.1, Math.min(4, content.speed || 1));
      if (L.video.v.paused && !(L.video.v.ended && !L.video.v.loop)) L.video.v.play().catch(() => {});
    } else this._freeVideo(L);
  }
  _freeLayer(L) {
    this._freeVideo(L);
    if (L.textTex) { this.gl.deleteTexture(L.textTex); L.textTex = null; }
    if (L.fbo) { this.gl.deleteFramebuffer(L.fbo.fb); this.gl.deleteTexture(L.fbo.tex); L.fbo = null; }
  }
  _video(media) {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    v.src = this.mediaUrl(media.file);
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex); this._texParams(false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    const V = { v, tex, file: media.file, fresh: false, ok: false, w: 0, h: 0, upT: -1e9 };
    if (v.requestVideoFrameCallback) { const cb = () => { V.fresh = true; v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback(cb); }
    v.play().catch(() => {});
    return V;
  }
  _freeVideo(L) {
    if (!L.video) return;
    L.video.v.pause(); L.video.v.removeAttribute('src'); L.video.v.load();
    this.gl.deleteTexture(L.video.tex); L.video = null;
  }
  _image(media) {
    let im = this.images.get(media.id);
    if (im) return im;
    const gl = this.gl, tex = gl.createTexture();
    im = { tex, w: media.w || 1, h: media.h || 1, ok: false };
    this.images.set(media.id, im);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D); this._texParams(true);
      im.w = img.naturalWidth; im.h = img.naturalHeight; im.ok = true;
    };
    img.src = this.mediaUrl(media.file);
    return im;
  }
  _color(hex) {
    let t = this.colorTex.get(hex);
    if (!t) { const [r, g, b] = hexToRgb(hex || '#ffffff'); t = this._tex1([r * 255, g * 255, b * 255, 255]); this.colorTex.set(hex, t); }
    return t;
  }
  _genProg(id) {
    const custom = this.project?.customShaders?.find((x) => x.id === id);
    const key = custom ? `${id}:${strHash(custom.code)}` : id;
    let p = this.genProgs.get(key);
    if (!p) {
      try { p = this._program(VS_FULL, generatorSource(id, custom?.code)); }
      catch (e) { console.warn('Shader feilet, bruker Røyk', e.message); p = this._genProg('smoke'); }
      this.genProgs.set(key, p);
    }
    return p;
  }

  // Returnerer {tex, xf:[sx,sy,clip]} for et lag
  _source(L, s, aspect, dt, calib) {
    const gl = this.gl;
    let c = L.content;
    if (calib === 'grid') c = { kind: 'test' };
    else if (calib === 'white') c = { kind: 'color', color: '#ffffff' };
    else if (calib === 'outline') c = { kind: 'color', color: '#000000' };
    if (c.kind === 'color') return { tex: this._color(c.color), xf: [1, 1, 0, 0] };
    if (c.kind === 'text') return { tex: this._text(L, s, aspect), xf: [1, 1, 0, 0], pm: true };
    if (c.kind === 'media') {
      const media = this.project.media.find((m) => m.id === c.mediaId);
      if (!media) return { tex: this.blank, xf: [1, 1, 0, 0] };
      let tex, w, h;
      if (media.type === 'video') {
        const V = L.video; if (!V) return { tex: this.blank, xf: [1, 1, 0, 0] };
        const v = V.v;
        // Last bare opp nye videobilder. Forhåndsvisningen i kontrollvinduet nøyer seg med ~20 fps,
        // så projektoren får mest mulig av GPU-en.
        const now = performance.now();
        if (v.readyState >= 2 && (V.fresh || !v.requestVideoFrameCallback || !V.ok) && (this.isOutput || now - V.upT > 48)) {
          gl.bindTexture(gl.TEXTURE_2D, V.tex);
          if (V.w !== v.videoWidth || V.h !== v.videoHeight) {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v); // første gang / ny størrelse
            V.w = v.videoWidth; V.h = v.videoHeight;
          } else {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, v); // gjenbruk minnet
          }
          V.fresh = false; V.ok = true; V.upT = now;
        }
        tex = V.tex; w = v.videoWidth || media.w || 16; h = v.videoHeight || media.h || 9;
      } else {
        const im = this._image(media); tex = im.ok ? im.tex : this.blank; w = im.w; h = im.h;
        return { tex, xf: fitXf(c.fit, w / h, aspect), pm: true };
      }
      return { tex, xf: fitXf(c.fit, w / h, aspect) };
    }
    // generator / testbilde
    const audioAmt = c.audio || 0;
    const lvl = this.audio.level * audioAmt, beat = this.audio.beat * audioAmt;
    const spd = c.kind === 'test' ? 0 : (c.params?.speed ?? 0.5) * 2;
    L.phase += dt * spd * (1 + lvl * 1.5);
    const surfPx = this._surfacePx(s);
    const longSide = Math.min(c.kind === 'test' ? 2048 : 1024 * this.quality, Math.max(64, surfPx));
    const w = Math.round(aspect >= 1 ? longSide : longSide * aspect), h = Math.round(aspect >= 1 ? longSide / aspect : longSide);
    if (!L.fbo || L.fbo.w !== w || L.fbo.h !== h) {
      if (L.fbo) { gl.deleteFramebuffer(L.fbo.fb); gl.deleteTexture(L.fbo.tex); }
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); this._texParams(false);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      L.fbo = { tex, fb, w, h };
    }
    const prog = this._genProg(c.kind === 'test' ? 'test' : c.shader);
    gl.bindFramebuffer(gl.FRAMEBUFFER, L.fbo.fb);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(prog.p);
    const u = prog.u;
    gl.uniform2f(u.u_res, w, h);
    gl.uniform1f(u.u_time, L.phase);
    gl.uniform1f(u.u_aspect, aspect);
    if (u.u_scale) gl.uniform1f(u.u_scale, c.params?.scale ?? 0.5);
    if (u.u_intensity) gl.uniform1f(u.u_intensity, c.params?.intensity ?? 0.7);
    if (u.u_audio) gl.uniform1f(u.u_audio, lvl);
    if (u.u_beat) gl.uniform1f(u.u_beat, beat);
    if (u.u_pal) gl.uniform3fv(u.u_pal, (PALETTES[c.palette] || PALETTES.nordlys).colors.flatMap(hexToRgb));
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex: L.fbo.tex, xf: [1, 1, 0, 0] };
  }

  // Tekst tegnes med Canvas 2D og lastes opp som tekstur – bare på nytt når teksten,
  // stilen eller flatens størrelse endres.
  _text(L, s, aspect) {
    const gl = this.gl, c = { ...TEXT_DEFAULTS, ...L.content };
    const longSide = Math.min(2048, Math.max(256, Math.ceil(this._surfacePx(s) / 128) * 128));
    const w = Math.round(aspect >= 1 ? longSide : longSide * aspect), h = Math.round(aspect >= 1 ? longSide / aspect : longSide);
    const key = `${L.key}|${w}x${h}|${fontState.ready}`;
    if (L.textTex && L.textKey === key) return L.textTex;
    L.textKey = key;
    const cv = L.textCv || (L.textCv = document.createElement('canvas'));
    cv.width = w; cv.height = h;
    drawText(cv.getContext('2d'), c, w, h);
    if (!L.textTex) { L.textTex = gl.createTexture(); }
    gl.bindTexture(gl.TEXTURE_2D, L.textTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D); this._texParams(true);
    return L.textTex;
  }

  _surfacePx(s) {
    const o = this.project.output, b = bbox(s.points);
    return Math.max(b.w * o.width, b.h * o.height);
  }

  // ---------- Geometri ----------
  _geometry(st, s) {
    const key = s.type + JSON.stringify(s.points) + (s.type === 'mesh' ? s.mesh.cols + 'x' + s.mesh.rows : '');
    if (st.geoKey === key) return st.geo;
    const gl = this.gl;
    this._freeGeo(st);
    let verts, idx = null, mode = gl.TRIANGLES, count;
    if (s.type === 'quad') {
      const H = homography(UNIT, s.points);
      const v = [];
      if (H) {
        const ws = UNIT.map(([u, vv]) => H[6] * u + H[7] * vv + H[8]);
        const sign = ws.every((w) => w < 0) ? -1 : 1;
        UNIT.forEach(([u, vv], i) => {
          const w = ws[i] * sign;
          const X = (H[0] * u + H[1] * vv + H[2]) / ws[i], Y = (H[3] * u + H[4] * vv + H[5]) / ws[i];
          v.push((2 * X - 1) * w, (1 - 2 * Y) * w, w, u, vv);
        });
      }
      verts = new Float32Array(v); mode = gl.TRIANGLE_FAN; count = v.length / 5;
    } else if (s.type === 'mesh') {
      const { cols, rows } = s.mesh, N = 10, nx = cols * N, ny = rows * N;
      const v = new Float32Array((nx + 1) * (ny + 1) * 5);
      let k = 0;
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
        const u = i / nx, vv = j / ny, [x, y] = meshMap(s.points, cols, rows, u, vv);
        v[k++] = 2 * x - 1; v[k++] = 1 - 2 * y; v[k++] = 1; v[k++] = u; v[k++] = vv;
      }
      const ix = new Uint32Array(nx * ny * 6); k = 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        ix[k++] = a; ix[k++] = b; ix[k++] = d; ix[k++] = a; ix[k++] = d; ix[k++] = c;
      }
      verts = v; idx = ix; count = ix.length;
    } else {
      const b = bbox(s.points), v = [];
      for (const [x, y] of s.points) v.push(2 * x - 1, 1 - 2 * y, 1, (x - b.x0) / b.w, (y - b.y0) / b.h);
      verts = new Float32Array(v); idx = new Uint32Array(triangulate(s.points)); count = idx.length;
    }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    const P = this.warpProg;
    gl.enableVertexAttribArray(P.a_pos); gl.vertexAttribPointer(P.a_pos, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(P.a_uv); gl.vertexAttribPointer(P.a_uv, 2, gl.FLOAT, false, 20, 12);
    let ib = null;
    if (idx) { ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); }
    gl.bindVertexArray(null);
    st.geo = { vao, vb, ib, mode, count, indexed: !!idx };
    st.geoKey = key;
    return st.geo;
  }
  _freeGeo(st) {
    const gl = this.gl;
    if (st.geo) { gl.deleteVertexArray(st.geo.vao); gl.deleteBuffer(st.geo.vb); if (st.geo.ib) gl.deleteBuffer(st.geo.ib); st.geo = null; st.geoKey = ''; }
    if (st.mask) { gl.deleteTexture(st.mask); st.mask = null; st.maskKey = ''; }
  }

  // Masketekstur i flatens uv-rom
  _mask(st, s) {
    const masks = (s.masks || []).filter((m) => m.enabled !== false && m.points.length >= 3);
    if (!masks.length) return null;
    const key = JSON.stringify(masks);
    if (st.maskKey === key) return st.mask;
    const size = 1024;
    const cv = this._maskCanvas || (this._maskCanvas = document.createElement('canvas'));
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    const anyInclude = masks.some((m) => m.mode === 'include');
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.fillStyle = anyInclude ? '#000' : '#fff';
    ctx.fillRect(0, 0, size, size);
    for (const m of [...masks.filter((m) => m.mode === 'include'), ...masks.filter((m) => m.mode !== 'include')]) {
      ctx.filter = m.feather > 0 ? `blur(${m.feather * 60}px)` : 'none';
      ctx.fillStyle = m.mode === 'include' ? '#fff' : '#000';
      ctx.beginPath();
      m.points.forEach(([u, v], i) => (i ? ctx.lineTo(u * size, v * size) : ctx.moveTo(u * size, v * size)));
      ctx.closePath(); ctx.fill();
    }
    const gl = this.gl;
    if (!st.mask) st.mask = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, st.mask);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    this._texParams(false);
    st.maskKey = key;
    return st.mask;
  }

  // ---------- Tegning ----------
  resize() {
    const dpr = this.isOutput ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * (this.isOutput ? window.devicePixelRatio || 1 : dpr)));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * (this.isOutput ? window.devicePixelRatio || 1 : dpr)));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
  }

  frame(now = performance.now()) {
    const gl = this.gl;
    if (this.lost) return;
    const dt = Math.min(0.1, (now - this.lastT) / 1000); this.lastT = now;
    this.resize();
    const W = this.canvas.width, H = this.canvas.height;
    const p = this.project;
    // bakgrunn
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.SCISSOR_TEST);
    const bg = this.isOutput ? [0, 0, 0] : [0.043, 0.047, 0.055];
    gl.clearColor(bg[0], bg[1], bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT);
    if (!p) return;
    const [sx, sy, ox, oy] = this.view;
    // utgangsområdet (svart) + saks
    const rx = Math.round(((ox - sx) * 0.5 + 0.5) * W), ry = Math.round(((oy - sy) * 0.5 + 0.5) * H);
    const rw = Math.round(sx * W), rh = Math.round(sy * H);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(rx, ry, rw, rh);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);

    // master (blackout-fade + lysstyrke)
    const target = p.output.blackout ? 0 : 1;
    const step = dt / 0.35;
    this.master += Math.max(-step, Math.min(step, target - this.master));
    const master = this.master * (p.output.brightness ?? 1);
    const calib = p.output.calib && p.output.calib !== 'off' ? p.output.calib : null;
    const outAspect = p.output.width / p.output.height;

    for (const s of p.surfaces) {
      const st = this.surf.get(s.id); if (!st) continue;
      // opasitets-animasjon
      const ot = st.opDur > 0 ? Math.min(1, (now - st.opT0) / st.opDur) : 1;
      st.op = st.opFrom + (st.opTo - st.opFrom) * ease(ot);
      const op = calib ? (s.visible ? 1 : 0) : st.op;
      if (op <= 0.001 && !(st.prev && !calib)) continue;
      if (s.points.length < 3) continue;
      const aspect = Math.max(0.05, Math.min(20, surfaceAspect(s, outAspect)));
      let mixT = 1;
      if (st.prev) {
        mixT = st.mixDur > 0 ? Math.min(1, (now - st.mixT0) / st.mixDur) : 1;
        if (mixT >= 1) { this._freeLayer(st.prev); st.prev = null; }
      }
      const A = this._source(st.cur, s, aspect, dt, calib);
      const B = st.prev && !calib ? this._source(st.prev, s, aspect, dt, null) : A;
      const geo = this._geometry(st, s);
      const mask = this._mask(st, s);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(rx, ry, rw, rh);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const P = this.warpProg; gl.useProgram(P.p);
      gl.uniform4fv(P.u.u_view, this.view);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.tex); gl.uniform1i(P.u.u_a, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, B.tex); gl.uniform1i(P.u.u_b, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, mask || this.white); gl.uniform1i(P.u.u_mask, 2);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform4f(P.u.u_xa, A.xf[0], A.xf[1], A.xf[2], A.pm ? 1 : 0);
      gl.uniform4f(P.u.u_xb, B.xf[0], B.xf[1], B.xf[2], B.pm ? 1 : 0);
      gl.uniform1f(P.u.u_mix, st.prev ? ease(mixT) : 1);
      gl.uniform1f(P.u.u_opacity, op);
      gl.uniform1f(P.u.u_hasMask, mask ? 1 : 0);
      gl.uniform1f(P.u.u_master, master);
      gl.bindVertexArray(geo.vao);
      if (geo.indexed) gl.drawElements(geo.mode, geo.count, gl.UNSIGNED_INT, 0); else gl.drawArrays(geo.mode, 0, geo.count);
      gl.bindVertexArray(null);
    }

    // Kalibreringshjelp på prosjektoren (kun når kalibrering er på)
    if (calib && this.isOutput && this.master > 0.01) this._calibOverlay(calib, W, H);
    gl.disable(gl.SCISSOR_TEST);

    this.frames++;
    if (now - this.fpsT >= 1000) { this.fps = Math.round(this.frames * 1000 / (now - this.fpsT)); this.frames = 0; this.fpsT = now; this.onStats?.(this.fps); }
  }

  _lines(pts, closed, color, widthPx, W, H) {
    // Tykke linjer som trekanter i normaliserte koordinater
    const gl = this.gl, v = [];
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const dx = (b[0] - a[0]) * W, dy = (b[1] - a[1]) * H, L = Math.hypot(dx, dy) || 1;
      const ax = -dy / L * widthPx / 2 / W, ay = dx / L * widthPx / 2 / H;
      v.push(a[0] - ax, a[1] - ay, a[0] + ax, a[1] + ay, b[0] + ax, b[1] + ay, a[0] - ax, a[1] - ay, b[0] + ax, b[1] + ay, b[0] - ax, b[1] - ay);
    }
    if (!v.length) return;
    const P = this.lineProg; gl.useProgram(P.p);
    gl.uniform4fv(P.u.u_view, this.view);
    gl.uniform4f(P.u.u_color, color[0], color[1], color[2], color[3] ?? 1);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STREAM_DRAW);
    gl.enableVertexAttribArray(P.a_pos); gl.vertexAttribPointer(P.a_pos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, v.length / 2);
    gl.disableVertexAttribArray(P.a_pos);
    gl.bindVertexArray(null);
  }

  _calibOverlay(calib, W, H) {
    const p = this.project, sel = this.live?.selection;
    const gl = this.gl;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (calib === 'outline') {
      for (const s of p.surfaces) {
        if (!s.visible) continue;
        const active = sel?.sid === s.id;
        this._lines(surfaceOutline(s, 24), true, active ? [0.2, 0.85, 1, 1] : [1, 1, 1, 0.8], active ? 3 : 2, W, H);
        for (const m of s.masks || []) if (m.enabled !== false) this._lines(m.points.map(([u, v]) => surfaceMap(s, u, v)), true, [1, 0.75, 0.2, 0.9], 2, W, H);
      }
    }
    if (!p.output.showPoint || !sel?.sid) return;
    const s = p.surfaces.find((x) => x.id === sel.sid); if (!s) return;
    let pt;
    if (sel.mask) { const m = s.masks.find((m) => m.id === sel.mask); const q = m?.points[sel.idx]; if (q) pt = surfaceMap(s, q[0], q[1]); }
    else pt = s.points[sel.idx];
    if (!pt) return;
    const [x, y] = pt, r = 46 / W, rv = 46 / H, g = 6 / W, gv = 6 / H;
    const col = [1, 0.15, 0.35, 1];
    // trådkors med åpning i midten slik at punktet selv er synlig
    this._lines([[x - r, y], [x - g, y]], false, [0, 0, 0, 1], 6, W, H);
    this._lines([[x + g, y], [x + r, y]], false, [0, 0, 0, 1], 6, W, H);
    this._lines([[x, y - rv], [x, y - gv]], false, [0, 0, 0, 1], 6, W, H);
    this._lines([[x, y + gv], [x, y + rv]], false, [0, 0, 0, 1], 6, W, H);
    this._lines([[x - r, y], [x - g, y]], false, col, 2, W, H);
    this._lines([[x + g, y], [x + r, y]], false, col, 2, W, H);
    this._lines([[x, y - rv], [x, y - gv]], false, col, 2, W, H);
    this._lines([[x, y + gv], [x, y + rv]], false, col, 2, W, H);
    const ring = []; for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2; ring.push([x + Math.cos(a) * 22 / W, y + Math.sin(a) * 22 / H]); }
    this._lines(ring, true, col, 2, W, H);
  }

  start() {
    const loop = (t) => { try { this.frame(t); } catch (e) { console.error(e); } this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
}

function strHash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

// Kompilerer og testrendrer en AI-shader. Returnerer { ok, error, brightness }.
export function validateShader(code, paletteColors) {
  const cv = document.createElement('canvas'); cv.width = 96; cv.height = 54;
  const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true });
  if (!gl) return { ok: true };
  const sh = (type, src) => {
    const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x);
    if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x));
    return x;
  };
  try {
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS_FULL));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, generatorSource(null, code)));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    const u = (n) => gl.getUniformLocation(p, n);
    gl.uniform2f(u('u_res'), 96, 54); gl.uniform1f(u('u_aspect'), 16 / 9);
    gl.uniform1f(u('u_scale'), 0.5); gl.uniform1f(u('u_intensity'), 0.7);
    gl.uniform3fv(u('u_pal[0]'), paletteColors.flatMap(hexToRgb));
    let sum = 0;
    const px = new Uint8Array(96 * 54 * 4);
    for (const t of [1.3, 7.9]) {
      gl.uniform1f(u('u_time'), t);
      gl.bindVertexArray(gl.createVertexArray());
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, 96, 54, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { ok: true, brightness: sum / (96 * 54 * 3 * 2 * 255) };
  } catch (e) {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { ok: false, error: String(e.message || e).slice(0, 1500) };
  }
}

function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

function fitXf(fit, ca, sa) {
  if (fit === 'stretch') return [1, 1, 0];
  const r = sa / ca;
  if (fit === 'fit') return ca > sa ? [1, 1 / r, 1] : [r, 1, 1];
  return r < 1 ? [r, 1, 0] : [1, 1 / r, 0]; // fill
}
