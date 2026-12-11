// Lumen – videooptimalisering med ffmpeg (følger med via ffmpeg-static).
// Tunge videoer (4K, HEVC/ProRes .mov, høy bitrate, 10-bit) gjøres om til lett H.264 i
// projektorens oppløsning, med hyppige nøkkelbilder. Da spiller de jevnt, også i loop.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

let bin;
export async function ffmpegPath() {
  if (bin !== undefined) return bin;
  bin = null;
  try {
    const m = await import('ffmpeg-static');
    const p = String(m.default || '').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
    if (p && fs.existsSync(p)) bin = p;
  } catch {}
  return bin;
}

function run(args, onLine) {
  return new Promise((resolve, reject) => {
    const pr = spawn(bin, args, { windowsHide: true });
    let err = '';
    pr.stderr.on('data', (d) => { err += d; if (err.length > 200000) err = err.slice(-100000); });
    if (onLine) { let buf = ''; pr.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } }); }
    pr.on('error', reject);
    pr.on('close', (code) => resolve({ code, err }));
  });
}

// Les ut kodek, oppløsning, bildefrekvens osv. fra «ffmpeg -i».
export async function probe(file) {
  if (!(await ffmpegPath())) return null;
  const { err } = await run(['-hide_banner', '-i', file]);
  const v = err.match(/Stream #\d+:\d+[^:]*: Video: (\w+)[^,]*, (\w+)[^,]*?(?:\([^)]*\))?, (\d{2,5})x(\d{2,5})[^\n]*/);
  if (!v) return null;
  const line = v[0];
  const dur = err.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const br = err.match(/Duration:[^\n]*bitrate: (\d+) kb\/s/);
  const fps = line.match(/([\d.]+) fps/) || line.match(/([\d.]+) tbr/);
  const rot = err.match(/rotation of (-?[\d.]+)/) || err.match(/rotate\s*:\s*(-?\d+)/);
  let w = +v[3], h = +v[4];
  const rotation = rot ? Math.round(+rot[1]) % 360 : 0;
  if (Math.abs(rotation) === 90 || Math.abs(rotation) === 270) [w, h] = [h, w];
  return {
    codec: v[1], pix: v[2], w, h, rotation,
    fps: fps ? +fps[1] : 30,
    duration: dur ? +dur[1] * 3600 + +dur[2] * 60 + +dur[3] : 0,
    kbps: br ? +br[1] : 0,
  };
}

// Trenger videoen optimalisering for å spille jevnt?
export function needsOptimize(info, maxW = 1920, maxH = 1080) {
  if (!info) return false;
  const big = Math.max(info.w, info.h) > Math.max(maxW, maxH) * 1.05 || Math.min(info.w, info.h) > Math.min(maxW, maxH) * 1.05;
  return info.codec !== 'h264' || info.pix !== 'yuv420p' || big || info.fps > 61 || info.kbps > 30000;
}

export async function optimize(src, dst, info, { maxW = 1920, maxH = 1080, onProgress } = {}) {
  const fps = Math.min(60, info.fps || 30);
  const gop = Math.max(1, Math.round(fps)); // nøkkelbilde hvert sekund: rask og jevn loop
  // Stående video får maks-størrelsen snudd
  const [W, H] = info.h > info.w ? [maxH, maxW] : [maxW, maxH];
  const tmp = dst + '.tmp.mp4';
  const { code, err } = await run([
    '-y', '-hide_banner', '-nostats', '-i', src,
    '-map', '0:v:0', '-an', '-sn', '-dn',
    '-vf', `scale=w='min(${W},iw)':h='min(${H},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p`,
    '-fpsmax', '60',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-profile:v', 'high',
    '-g', String(gop), '-keyint_min', String(gop), '-sc_threshold', '0',
    '-movflags', '+faststart', '-progress', 'pipe:1', tmp,
  ], (line) => {
    const m = line.match(/^out_time_us=(\d+)/);
    if (m && info.duration > 0) onProgress?.(Math.min(0.99, +m[1] / 1e6 / info.duration));
  });
  if (code !== 0) { await fsp.unlink(tmp).catch(() => {}); throw new Error(err.split('\n').filter(Boolean).slice(-2).join(' ')); }
  await fsp.rename(tmp, dst);
}

export async function poster(src, dst, duration = 1) {
  if (!(await ffmpegPath())) return false;
  const t = Math.min(0.5, Math.max(0, duration / 2));
  const { code } = await run(['-y', '-hide_banner', '-ss', String(t), '-i', src, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', dst]);
  return code === 0 && fs.existsSync(dst);
}
