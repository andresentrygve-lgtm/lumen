// Lumen – GLSL-generatorer for organisk innhold. uv: (0,0) = øverst til venstre på flaten.

export const HEADER = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform float u_time, u_aspect, u_scale, u_intensity, u_audio, u_beat;
uniform vec3 u_pal[5];
out vec4 o;

vec3 pal(float t) {
  t = clamp(t, 0.0, 1.0) * 4.0;
  int i = int(min(floor(t), 3.0));
  float f = t - float(i);
  return mix(u_pal[i], u_pal[i + 1], smoothstep(0.0, 1.0, f));
}
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 hash22(vec2 p) { float n = hash(p); return vec2(n, hash(p + n)); }
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.02 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  return v;
}
float fbm3(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  return v / 0.875;
}
vec3 finish(vec3 c) {
  float I = u_intensity * (1.0 + u_audio * 0.8) + u_beat * 0.25;
  c *= 0.35 + 1.3 * I;
  c += (hash(gl_FragCoord.xy + fract(u_time)) - 0.5) / 255.0; // dithering mot banding
  return c;
}
`;

const body = {
  smoke: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 p = (uv - 0.5) * vec2(u_aspect, 1.0) * mix(0.8, 5.0, u_scale);
  float t = u_time * 0.12;
  vec2 q = vec2(fbm(vec3(p, t)), fbm(vec3(p + 5.2, t)));
  vec2 r = vec2(fbm(vec3(p + 3.5 * q + vec2(1.7, 9.2), t * 1.4)), fbm(vec3(p + 3.5 * q + vec2(8.3, 2.8), t * 1.4)));
  float f = fbm(vec3(p + 3.5 * r, t * 0.8));
  float v = smoothstep(0.15, 0.95, f * f * 1.7 + 0.25 * length(q));
  vec3 c = pal(v * 0.9 + 0.08 * r.x) * smoothstep(0.0, 0.6, v + 0.15);
  o = vec4(finish(c), 1.0);
}`,
  ink: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 p = (uv - 0.5) * vec2(u_aspect, 1.0) * mix(0.7, 4.0, u_scale);
  float t = u_time * 0.25;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    p += 0.45 * vec2(sin(p.y * 1.6 + t + fi * 1.3 + fbm3(vec3(p, t * 0.3)) * 3.0),
                     cos(p.x * 1.4 - t * 0.8 + fi * 2.1));
  }
  float f = fbm(vec3(p * 0.9, t * 0.2));
  float band = 0.5 + 0.5 * sin(f * 12.0 + t * 1.5);
  float v = mix(f, band, 0.45);
  float edge = smoothstep(0.42, 0.5, v) - smoothstep(0.5, 0.62, v);
  vec3 c = pal(0.15 + 0.85 * smoothstep(0.2, 0.9, v)) + pal(0.95) * edge * 0.35;
  o = vec4(finish(c * smoothstep(0.05, 0.4, v)), 1.0);
}`,
  particles: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0);
  float t = u_time;
  vec3 c = pal(0.04) * (1.0 - uv.y * 0.6);
  for (int L = 0; L < 4; L++) {
    float fl = float(L);
    float s = mix(2.0, 9.0, u_scale) * (1.0 + fl * 0.7);
    vec2 g = P * s + vec2(sin(t * 0.1 + fl) * 0.5, t * (0.15 + 0.1 * fl));
    vec2 id = floor(g), f = fract(g) - 0.5;
    vec2 h = hash22(id + fl * 17.0);
    vec2 off = (h - 0.5) * 0.6 + 0.15 * vec2(sin(t * 0.7 + h.x * 6.28), cos(t * 0.9 + h.y * 6.28));
    float d = length(f - off);
    float r = (0.025 + 0.035 * h.y) * (1.0 + u_beat * 0.6);
    float glow = smoothstep(r * 5.0, 0.0, d) * 0.35 + smoothstep(r, r * 0.4, d);
    float tw = 0.55 + 0.45 * sin(t * 2.0 + h.y * 40.0);
    c += pal(0.45 + 0.55 * h.x) * glow * tw * (1.0 - fl * 0.18) * step(0.25, h.x);
  }
  o = vec4(finish(c), 1.0);
}`,
  waves: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0);
  float t = u_time * 0.5;
  float sc = mix(0.6, 3.0, u_scale);
  vec3 c = pal(0.03);
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float y = P.y * sc * 3.0 + fi * 0.55 - 1.4
      + 0.35 * sin(P.x * sc * 2.0 + t + fi * 0.8)
      + 0.18 * sin(P.x * sc * 5.0 - t * 1.3 + fi)
      + 0.6 * (fbm3(vec3(P.x * sc, fi, t * 0.2)) - 0.5);
    float line = 0.012 / (abs(y) + 0.012);
    float glow = exp(-abs(y) * 3.0) * 0.25;
    c += pal(0.35 + fi * 0.1) * (line * 0.6 + glow);
  }
  o = vec4(finish(c), 1.0);
}`,
  aurora: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0);
  float t = u_time * 0.3;
  float sc = mix(0.5, 2.5, u_scale);
  vec3 c = mix(pal(0.08), pal(0.0), uv.y) * 0.8;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float x = P.x * sc + fi * 1.7;
    float center = 0.55 - fi * 0.12 + 0.12 * sin(x * 1.3 + t * 0.6 + fi) + 0.2 * (fbm3(vec3(x * 0.7, fi * 3.0, t * 0.25)) - 0.5);
    float d = uv.y - center;
    float shape = d < 0.0 ? exp(d * (3.0 + fi)) : exp(-d * 30.0);
    float rays = fbm3(vec3(x * 9.0, fi * 5.0, t * 0.6));
    rays = pow(smoothstep(0.25, 0.85, rays), 1.5);
    c += pal(0.5 + 0.18 * fi + 0.2 * rays) * shape * (0.25 + 1.2 * rays) * 0.75;
  }
  o = vec4(finish(c), 1.0);
}`,
  gradient: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0) * mix(0.3, 2.5, u_scale);
  float t = u_time * 0.08;
  vec2 w = vec2(fbm3(vec3(P, t)), fbm3(vec3(P + 7.3, t)));
  float v = fbm(vec3(P * 0.8 + w * 1.2, t * 0.7));
  v = smoothstep(0.2, 0.8, v * 0.85 + (1.0 - uv.y) * 0.25);
  o = vec4(finish(pal(0.1 + 0.85 * v)), 1.0);
}`,
  rays: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0);
  float t = u_time * 0.25;
  vec2 d = P - vec2(0.0, -0.75);
  float ang = atan(d.x, d.y);
  float r = length(d);
  float k = mix(4.0, 18.0, u_scale);
  float rays = fbm3(vec3(ang * k, t, 0.0)) * 0.7 + fbm3(vec3(ang * k * 2.3, t * 1.7, 4.0)) * 0.5;
  rays = smoothstep(0.35, 1.0, rays);
  float fall = smoothstep(2.2, 0.2, r);
  float haze = fbm3(vec3(P * 3.0, t * 0.5)) * 0.25;
  vec3 c = pal(0.02) + pal(0.55 + 0.4 * rays) * (rays * fall + haze * fall * 0.6);
  o = vec4(finish(c), 1.0);
}`,
  pulse: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0);
  float t = u_time;
  float breathe = 0.5 + 0.5 * sin(t * 1.5);
  float v = mix(0.25, 1.0, breathe) + u_beat * 0.8;
  float vign = smoothstep(1.2, 0.1, length(P) * mix(0.4, 1.6, u_scale));
  vec3 c = pal(0.55 + 0.35 * sin(t * 0.17)) * v * mix(1.0, vign, 0.6);
  o = vec4(finish(c), 1.0);
}`,

  snow: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0);
  float t = u_time * 0.6;
  vec3 c = mix(pal(0.03), pal(0.16), uv.y) * 0.9;
  for (int L = 0; L < 5; L++) {
    float fl = float(L);
    float s = mix(3.0, 11.0, u_scale) * (1.0 + fl * 0.55);
    vec2 g = P * s;
    g.y -= t * (0.35 + 0.18 * fl);
    g.x += sin(t * 0.35 + fl * 2.1 + g.y * 0.45) * 0.35;
    vec2 id = floor(g), f = fract(g) - 0.5;
    vec2 h = hash22(id + fl * 31.7);
    vec2 off = (h - 0.5) * 0.7;
    float d = length(f - off);
    float r = (0.025 + 0.05 * h.y) * (1.25 - fl * 0.15);
    float soft = 0.15 + 0.12 * (4.0 - fl);
    float flake = smoothstep(r, r * soft, d) * step(0.3, h.x);
    flake += smoothstep(r * 3.0, 0.0, d) * 0.12 * step(0.3, h.x);
    c += pal(0.85 + 0.15 * h.x) * flake * (0.35 + 0.65 * (1.0 - fl / 5.0)) * (1.0 + u_beat * 0.5);
  }
  o = vec4(finish(c), 1.0);
}`,
  stars: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0);
  float t = u_time;
  vec3 c = mix(pal(0.0), pal(0.14), smoothstep(0.0, 1.0, uv.y)) * 0.9;
  c += pal(0.3) * pow(fbm3(vec3(P * 1.5 + vec2(t * 0.01, 0.0), 2.0)), 3.0) * 0.35;
  for (int L = 0; L < 2; L++) {
    float fl = float(L);
    float s = mix(14.0, 40.0, u_scale) * (1.0 + fl);
    vec2 g = P * s;
    vec2 id = floor(g), f = fract(g) - 0.5;
    vec2 h = hash22(id + fl * 11.0);
    float d = length(f - (h - 0.5) * 0.7);
    float tw = 0.5 + 0.5 * sin(t * (1.5 + 3.0 * h.y) + h.x * 50.0);
    float st = smoothstep(0.06, 0.0, d) * step(0.55, h.x) * (0.35 + 0.65 * tw);
    c += mix(pal(0.8), vec3(1.0), 0.5) * st * (1.0 - fl * 0.4);
  }
  // Betlehemsstjernen
  vec2 q = P - vec2(0.0, -0.18);
  float d = length(q);
  float breathe = 0.85 + 0.15 * sin(t * 0.8) + u_beat * 0.3;
  float core = 0.0022 / (d * d + 0.0012);
  vec2 a = abs(q);
  float rays = exp(-a.x * 160.0) * exp(-a.y * 4.5) + exp(-a.y * 160.0) * exp(-a.x * 6.0);
  vec2 r = abs(mat2(0.7071, -0.7071, 0.7071, 0.7071) * q);
  rays += 0.45 * (exp(-r.x * 200.0) * exp(-r.y * 12.0) + exp(-r.y * 200.0) * exp(-r.x * 12.0));
  float halo = exp(-d * 6.0) * 0.35;
  c += mix(pal(0.92), vec3(1.0), 0.35) * (core + rays * 1.4 + halo) * breathe;
  o = vec4(finish(c), 1.0);
}`,
  candles: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0);
  float t = u_time;
  vec3 c = pal(0.02) * (0.4 + 0.6 * uv.y);
  float n = mix(5.0, 16.0, u_scale);
  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    if (fi >= n) break;
    vec2 h = hash22(vec2(fi, 7.3));
    vec2 pos = vec2((h.x - 0.5) * u_aspect * 0.9, 0.05 + h.y * 0.38);
    float depth = 0.55 + 0.45 * h.y;
    float fl = 0.75 + 0.25 * noise(vec3(fi * 3.1, t * 5.0, 0.0)) + 0.1 * noise(vec3(fi, t * 13.0, 1.0));
    vec2 q = P - pos;
    q.x += 0.004 * sin(t * 7.0 + fi) * depth;
    vec2 fq = q / vec2(0.010, 0.026) / depth;
    float flame = exp(-dot(fq + vec2(0.0, 0.5), fq + vec2(0.0, 0.5)) * 0.9);
    float glow = 0.006 * depth / (dot(q, q) + 0.0025);
    float halo = exp(-length(q) * 4.0 / depth) * 0.22;
    c += pal(0.92) * flame * fl * 1.2 + pal(0.7) * (glow * 0.18 + halo) * fl;
  }
  o = vec4(finish(c), 1.0);
}`,
  fairylights: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0);
  float t = u_time * 0.4;
  vec3 c = pal(0.0);
  for (int L = 0; L < 3; L++) {
    float fl = float(L);
    float s = mix(2.5, 7.0, u_scale) * (1.0 + fl * 0.8);
    vec2 g = P * s + vec2(t * (0.1 + 0.05 * fl), sin(t * 0.3 + fl) * 0.3);
    vec2 id = floor(g), f = fract(g) - 0.5;
    vec2 h = hash22(id + fl * 19.0);
    vec2 off = (h - 0.5) * 0.5;
    float d = length(f - off);
    float r = 0.16 + 0.12 * h.y - fl * 0.03;
    float disc = smoothstep(r, r * 0.8, d) * (0.55 + 0.45 * smoothstep(r * 0.5, r * 0.95, d));
    float tw = 0.6 + 0.4 * sin(t * 4.0 + h.x * 40.0);
    vec3 col = pal(0.25 + floor(h.x * 4.0) * 0.25);
    c += col * disc * tw * (0.5 - fl * 0.12) * step(0.2, h.y) * (1.0 + u_beat * 0.6);
  }
  o = vec4(finish(c), 1.0);
}`,
  stainedglass: `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0) * mix(3.0, 11.0, u_scale);
  float t = u_time * 0.15;
  vec2 ip = floor(P), fp = fract(P);
  float d1 = 9.0, d2 = 9.0; vec2 cid = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 b = vec2(float(x), float(y));
    vec2 pt = hash22(ip + b) * 0.85 + 0.075;
    float d = length(b + pt - fp);
    if (d < d1) { d2 = d1; d1 = d; cid = ip + b; } else if (d < d2) d2 = d;
  }
  vec2 h = hash22(cid * 1.7);
  vec3 col = pal(0.25 + floor(h.x * 4.0) * 0.25);
  float light = 0.45 + 0.75 * smoothstep(0.25, 0.8, fbm3(vec3(cid * 0.25 + P * 0.08, t)));
  float grain = 0.9 + 0.1 * noise(vec3(P * 12.0, 0.0));
  float lead = smoothstep(0.03, 0.07, d2 - d1);
  vec3 c = col * light * grain * lead;
  c += col * 0.25 * exp(-(d2 - d1) * 12.0) * lead * light;
  o = vec4(finish(c), 1.0);
}`,
  test: `
float gridLine(vec2 p, vec2 n, float px) {
  vec2 g = abs(fract(p * n + 0.5) - 0.5) / n;   // avstand i uv til nærmeste linje
  vec2 w = px / u_res;
  vec2 l = 1.0 - smoothstep(w * 0.5, w * 1.5, g);
  return max(l.x, l.y);
}
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 n = vec2(floor(8.0 * u_aspect + 0.5), 8.0);
  vec3 c = vec3(0.06);
  // sjakkbrett-tone
  vec2 cell = floor(uv * n);
  c += 0.03 * mod(cell.x + cell.y, 2.0);
  float minor = gridLine(uv, n * 4.0, 1.0);
  float major = gridLine(uv, n, 2.0);
  c = mix(c, vec3(0.28), minor * 0.6);
  c = mix(c, vec3(0.95), major);
  // ramme
  vec2 bw = 4.0 / u_res;
  float border = 1.0 - step(bw.x, uv.x) * step(bw.y, uv.y) * step(uv.x, 1.0 - bw.x) * step(uv.y, 1.0 - bw.y);
  c = mix(c, vec3(1.0), border);
  // sirkel og diagonaler
  vec2 P = (uv - 0.5) * vec2(u_aspect, 1.0);
  float pxu = 1.0 / u_res.y;
  float circ = 1.0 - smoothstep(pxu, pxu * 2.5, abs(length(P) - 0.45));
  vec2 q = uv - 0.5;
  float d1 = abs(q.x - q.y) * u_res.x, d2 = abs(q.x + q.y) * u_res.x;
  float diag = (1.0 - smoothstep(0.5, 1.5, d1)) + (1.0 - smoothstep(0.5, 1.5, d2));
  c = mix(c, vec3(0.2, 0.9, 1.0), circ);
  c = mix(c, vec3(0.55), clamp(diag, 0.0, 1.0) * 0.6);
  // senterkors
  vec2 cd = abs(uv - 0.5) * u_res;
  float cross = step(cd.x, 1.5) * step(cd.y, 40.0) + step(cd.y, 1.5) * step(cd.x, 40.0);
  c = mix(c, vec3(1.0, 0.2, 0.3), clamp(cross, 0.0, 1.0));
  // hjørnemarkører: VØ rød, HØ grønn, HN blå, VN gul
  float s = 0.07;
  vec2 a = vec2(s / u_aspect * 1.0, s);
  if (uv.x < a.x && uv.y < a.y) c = vec3(0.95, 0.2, 0.25);
  if (uv.x > 1.0 - a.x && uv.y < a.y) c = vec3(0.2, 0.9, 0.35);
  if (uv.x > 1.0 - a.x && uv.y > 1.0 - a.y) c = vec3(0.25, 0.45, 1.0);
  if (uv.x < a.x && uv.y > 1.0 - a.y) c = vec3(1.0, 0.85, 0.2);
  o = vec4(c, 1.0);
}`,
};

export function generatorSource(id, customBody) {
  return HEADER + (customBody || body[id] || body.smoke);
}
export const GENERATOR_IDS = Object.keys(body);
