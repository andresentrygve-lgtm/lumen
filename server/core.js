// Lumen – kjerne: tilstand, angre/gjør om, autolagring, HTTP + WebSocket for kontroll, utgang og mobil.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { createAI } from './ai.js';
import { ffmpegPath, probe, needsOptimize, optimize, poster } from './video.js';
import { christmasTemplate } from '../shared/templates.js';
import { reduce, defaultProject, normalizeProject, NO_HISTORY, clone, uid } from '../shared/model.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')); } catch { return {}; } })();
export const APP_INFO = { version: PKG.version || '0', channel: PKG.lumen?.channel || '', feedbackEmail: PKG.lumen?.feedbackEmail || '' };
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.webm': 'video/webm',
  '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon',
};
const MOBILE_ACTIONS = new Set(['select', 'point.nudge', 'point.set', 'surface.translate', 'cue.go', 'blackout',
  'output.brightness', 'output.calib', 'output.showPoint', 'surface.update', 'undo', 'redo']);

const isLoopback = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

export function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address });
  }
  // Foretrekk vanlige private nett
  out.sort((a, b) => score(b.address) - score(a.address));
  return out;
  function score(ip) { return ip.startsWith('192.168.') ? 3 : ip.startsWith('10.') ? 2 : ip.startsWith('172.') ? 1 : 0; }
}

async function writeAtomic(file, data) {
  const tmp = file + '.tmp';
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}

export async function startCore({ dataDir, port = 7400, log = console.log } = {}) {
  dataDir = path.resolve(dataDir);
  const mediaDir = path.join(dataDir, 'media');
  const projDir = path.join(dataDir, 'projects');
  for (const d of [dataDir, mediaDir, projDir]) fs.mkdirSync(d, { recursive: true });
  // Ferdige maler legges i prosjektmappen hvis de mangler
  try {
    const f = path.join(projDir, 'Mal – Julekonsert.lumen.json');
    if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify(christmasTemplate(), null, 1));
  } catch (e) { log('Kunne ikke lage julemal', e.message); }
  const settingsFile = path.join(dataDir, 'settings.json');
  const autosaveFile = path.join(dataDir, 'autosave.json');

  let settings = {};
  try { settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch {}
  if (!settings.pin) settings.pin = String(Math.floor(1000 + Math.random() * 9000));
  const ai = createAI(() => settings.anthropicKey || '');
  const saveSettings = () => writeAtomic(settingsFile, JSON.stringify(settings, null, 2)).catch(() => {});
  saveSettings();

  // ---------- Tilstand ----------
  let project = defaultProject();
  let recovered = false;
  for (const f of [autosaveFile, autosaveFile + '.bak']) {
    try { project = normalizeProject(JSON.parse(fs.readFileSync(f, 'utf8'))); recovered = true; break; } catch {}
  }
  const live = { selection: { sid: project.surfaces[0]?.id || null, idx: 0, mask: null }, fade: { seq: 0, duration: 0 } };
  const undo = [], redo = [];
  let lastKey = null, lastTime = 0, dirty = false, savedAt = Date.now(), projectFile = settings.lastProjectFile || null;
  const stats = { fps: 0, outputs: 0, mobiles: 0 };

  function dispatch(a) {
    if (a.type === 'undo' || a.type === 'redo') {
      const [from, to] = a.type === 'undo' ? [undo, redo] : [redo, undo];
      if (!from.length) return;
      to.push(JSON.stringify(project));
      project = JSON.parse(from.pop());
      lastKey = null;
      changed();
      return;
    }
    if (!NO_HISTORY.has(a.type)) {
      const now = Date.now();
      if (!(a.coalesce && a.coalesce === lastKey && now - lastTime < 2500)) {
        undo.push(JSON.stringify(project));
        if (undo.length > 300) undo.shift();
        redo.length = 0;
      }
      lastKey = a.coalesce || null; lastTime = now;
    }
    let result;
    try { result = reduce(project, a, live); } catch (e) { log('Feil i handling', a.type, e); }
    changed(a.type === 'select');
    return result;
  }

  let saveTimer = null;
  function changed(selectOnly) {
    if (!selectOnly) {
      dirty = true;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(autosave, 400);
    }
    scheduleBroadcast();
    queueMicrotask(scanMedia);
  }
  async function autosave() {
    try {
      const json = JSON.stringify(project);
      if (fs.existsSync(autosaveFile)) await fsp.copyFile(autosaveFile, autosaveFile + '.bak').catch(() => {});
      await writeAtomic(autosaveFile, json);
      if (projectFile) await writeAtomic(path.join(projDir, projectFile), json).catch(() => {});
      dirty = false; savedAt = Date.now();
      scheduleBroadcast();
    } catch (e) { log('Autolagring feilet', e); }
  }

  // ---------- Videooptimalisering ----------
  const optName = (f) => f.endsWith('.opt.mp4') ? f : f.replace(/\.[^.]+$/, '') + '.opt.mp4';
  // Finn filen på disk – en video som er optimalisert, finnes under .opt.mp4-navnet
  function mediaPath(name) {
    const f = safeJoin(mediaDir, name); if (!f) return null;
    if (fs.existsSync(f)) return f;
    const o = safeJoin(mediaDir, optName(name));
    return o && fs.existsSync(o) ? o : null;
  }
  const jobs = new Map(); // fil -> { progress }
  let jobChain = Promise.resolve();
  const jobMsg = (file, data) => sendTo((c) => c.role === 'control', { type: 'job', file, ...data });
  const patchMedia = (file, patch) => dispatch({ type: 'media.patch', file, patch });
  function scanMedia() {
    for (const m of project.media) {
      if (m.type !== 'video' || m.opt || jobs.has(m.file)) continue;
      jobs.set(m.file, { progress: 0 });
      jobChain = jobChain.then(() => checkVideo(m.file)).catch((e) => log('Video', e.message)).finally(() => jobs.delete(m.file));
    }
  }
  async function checkVideo(file) {
    if (!(await ffmpegPath())) { patchMedia(file, { opt: 'none' }); return; }
    const src = mediaPath(file);
    if (!src) { patchMedia(file, { opt: 'missing' }); return; }
    if (path.basename(src) !== file) { patchMedia(file, { file: path.basename(src), opt: 'ok' }); return; }
    const info = await probe(src);
    if (!info) { patchMedia(file, { opt: 'unknown' }); return; }
    const maxW = Math.max(1280, project.output.width || 1920), maxH = Math.max(720, project.output.height || 1080);
    if (!needsOptimize(info, maxW, maxH)) { patchMedia(file, { opt: 'ok', w: info.w, h: info.h, duration: info.duration }); return; }
    const out = optName(file);
    log(`Optimaliserer ${file} (${info.codec} ${info.w}x${info.h} ${info.fps} fps ${info.kbps} kb/s)`);
    jobMsg(file, { state: 'running', progress: 0 });
    let last = 0;
    try {
      await optimize(src, path.join(mediaDir, out), info, { maxW, maxH, onProgress: (p) => { if (p - last > 0.02) { last = p; jobMsg(file, { state: 'running', progress: p }); } } });
    } catch (e) {
      log('Optimalisering feilet', file, e.message);
      patchMedia(file, { opt: 'failed' }); jobMsg(file, { state: 'failed', error: e.message }); return;
    }
    const o = await probe(path.join(mediaDir, out));
    patchMedia(file, { file: out, opt: 'ok', ...(o ? { w: o.w, h: o.h, duration: o.duration } : {}) });
    jobMsg(file, { state: 'done', to: out });
    await fsp.unlink(src).catch(() => {}); // originalen trengs ikke lenger – /media/ finner .opt.mp4
    log('Ferdig:', out);
  }

  // ---------- HTTP ----------
  const send = (res, code, body, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };

  async function serveFile(req, res, file) {
    let st;
    try { st = await fsp.stat(file); if (!st.isFile()) throw 0; } catch { return send(res, 404, 'Ikke funnet'); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
    if (range) {
      let start = range[1] ? +range[1] : 0, end = range[2] ? +range[2] : st.size - 1;
      if (!range[1] && range[2]) { start = st.size - +range[2]; end = st.size - 1; }
      end = Math.min(end, st.size - 1);
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes' });
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': type.startsWith('text/') ? 'no-cache' : 'max-age=3600' });
      fs.createReadStream(file).pipe(res);
    }
  }

  const safeJoin = (base, rel) => {
    const f = path.resolve(base, '.' + path.sep + decodeURIComponent(rel));
    return f.startsWith(base + path.sep) ? f : null;
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const local = isLoopback(req);
    try {
      if (p === '/' || p === '/m' || p === '/mobil') return serveFile(req, res, path.join(ROOT, 'web/mobile/index.html'));
      if (p === '/control' || p === '/output') {
        if (!local) return send(res, 403, 'Kun tilgjengelig på denne maskinen');
        return serveFile(req, res, path.join(ROOT, `web${p}/index.html`));
      }
      if (p.startsWith('/web/')) { const f = safeJoin(path.join(ROOT, 'web'), p.slice(5)); return f ? serveFile(req, res, f) : send(res, 404, ''); }
      if (p.startsWith('/shared/')) { const f = safeJoin(path.join(ROOT, 'shared'), p.slice(8)); return f ? serveFile(req, res, f) : send(res, 404, ''); }
      if (p.startsWith('/fonts/')) { const f = safeJoin(path.join(ROOT, 'node_modules/@fontsource-variable/inter/files'), p.slice(7)); return f ? serveFile(req, res, f) : send(res, 404, ''); }
      if (!local) return send(res, 403, 'Ingen tilgang');
      // ---- kun lokalt ----
      if (p.startsWith('/media/')) { const f = mediaPath(p.slice(7)); return f ? serveFile(req, res, f) : send(res, 404, ''); }
      if (p === '/api/poster') {
        const name = path.basename(url.searchParams.get('file') || '');
        const src = mediaPath(name); if (!src) return send(res, 404, '');
        const dir = path.join(mediaDir, '.posters'); fs.mkdirSync(dir, { recursive: true });
        const jpg = path.join(dir, path.basename(src) + '.jpg');
        if (!fs.existsSync(jpg) && !(await poster(src, jpg))) return send(res, 404, '');
        return serveFile(req, res, jpg);
      }
      if (p === '/api/upload' && req.method === 'POST') {
        const orig = decodeURIComponent(req.headers['x-filename'] || 'fil');
        const ext = path.extname(orig).toLowerCase();
        if (!['.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.mov', '.m4v', '.webm'].includes(ext)) return send(res, 415, 'Filtypen støttes ikke');
        const name = `${uid()}-${path.basename(orig, ext).replace(/[^\wæøåÆØÅ.-]+/g, '_').slice(0, 60)}${ext}`;
        const out = fs.createWriteStream(path.join(mediaDir, name));
        req.pipe(out);
        out.on('finish', () => send(res, 200, JSON.stringify({ file: name, name: orig, type: ['.mp4', '.mov', '.m4v', '.webm'].includes(ext) ? 'video' : 'image' }), 'application/json'));
        out.on('error', (e) => send(res, 500, String(e)));
        return;
      }
      if (p === '/api/qr') {
        const svg = await QRCode.toString(mobileUrl(), { type: 'svg', margin: 1, color: { dark: '#000000', light: '#ffffff' } });
        return send(res, 200, svg, 'image/svg+xml');
      }
      send(res, 404, 'Ikke funnet');
    } catch (e) { log(e); send(res, 500, 'Serverfeil'); }
  });

  // ---------- WebSocket ----------
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4 * 1024 * 1024 });
  const clients = new Set();
  const failures = new Map();

  function meta() {
    return {
      canUndo: undo.length > 0, canRedo: redo.length > 0, dirty, savedAt, recovered, projectFile,
      mobileUrl: mobileUrl(), lan: lanAddresses(), pin: settings.pin, port: actualPort, stats, app: APP_INFO,
    };
  }
  const stateMsg = (role) => {
    const m = { type: 'state', project, live, meta: meta() };
    if (role === 'mobile') m.meta = { ...m.meta, pin: undefined, lan: undefined };
    return JSON.stringify(m);
  };
  let bcPending = false;
  function scheduleBroadcast() {
    if (bcPending) return; bcPending = true;
    setImmediate(() => {
      bcPending = false;
      const full = stateMsg('control'), mob = stateMsg('mobile');
      for (const c of clients) if (c.authed && c.ws.readyState === 1) c.ws.send(c.role === 'mobile' ? mob : full);
    });
  }
  const sendTo = (pred, msg) => { const s = JSON.stringify(msg); for (const c of clients) if (c.authed && pred(c) && c.ws.readyState === 1) c.ws.send(s); };
  function countRoles() {
    stats.outputs = [...clients].filter((c) => c.authed && c.role === 'output').length;
    stats.mobiles = [...clients].filter((c) => c.authed && c.role === 'mobile').length;
  }

  wss.on('connection', (ws, req) => {
    const c = { ws, role: null, authed: false, local: isLoopback(req), ip: req.socket.remoteAddress };
    clients.add(c);
    ws.on('close', () => { clients.delete(c); countRoles(); scheduleBroadcast(); });
    ws.on('message', async (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.type === 'hello') {
        c.role = ['control', 'output', 'mobile'].includes(m.role) ? m.role : 'mobile';
        if (c.role !== 'mobile' && !c.local) { ws.close(); return; }
        if (c.role === 'mobile') {
          const f = failures.get(c.ip) || { n: 0, until: 0 };
          if (Date.now() < f.until) return ws.send(JSON.stringify({ type: 'auth', ok: false, reason: 'Låst i 30 sekunder etter for mange forsøk' }));
          if (String(m.pin) !== settings.pin) {
            f.n++; if (f.n >= 5) { f.n = 0; f.until = Date.now() + 30000; }
            failures.set(c.ip, f);
            return ws.send(JSON.stringify({ type: 'auth', ok: false, reason: 'Feil PIN' }));
          }
          failures.delete(c.ip);
        }
        c.authed = true; countRoles();
        ws.send(JSON.stringify({ type: 'auth', ok: true, role: c.role }));
        ws.send(stateMsg(c.role));
        scheduleBroadcast();
        return;
      }
      if (!c.authed) return;
      const reply = (data) => ws.send(JSON.stringify({ type: 'reply', id: m.id, ...data }));
      switch (m.type) {
        case 'action': {
          const a = m.action;
          if (!a || typeof a.type !== 'string') return;
          if (c.role === 'mobile' && !MOBILE_ACTIONS.has(a.type)) return;
          if (c.role === 'mobile' && a.type === 'surface.update') {
            const ok = Object.keys(a.patch || {}).every((k) => k === 'visible' || k === 'opacity');
            if (!ok) return;
          }
          const result = dispatch(a);
          if (m.id) reply({ result });
          return;
        }
        case 'stats': if (c.role === 'output') { stats.fps = m.fps; scheduleBroadcast(); } return;
        case 'meter': if (c.role === 'output') sendTo((x) => x.role === 'control', { type: 'meter', level: m.level, beat: m.beat }); return;
      }
      if (c.role !== 'control') return;
      // ---- prosjektfiler (kun kontroll) ----
      try {
        switch (m.type) {
          case 'project.list': {
            const files = (await fsp.readdir(projDir)).filter((f) => f.endsWith('.lumen.json'));
            const list = await Promise.all(files.map(async (f) => ({ file: f, name: f.replace('.lumen.json', ''), mtime: (await fsp.stat(path.join(projDir, f))).mtimeMs })));
            list.sort((a, b) => b.mtime - a.mtime);
            return reply({ list });
          }
          case 'project.save': {
            const name = (m.name || project.name || 'Prosjekt').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
            project.name = m.name || project.name;
            projectFile = name + '.lumen.json';
            await writeAtomic(path.join(projDir, projectFile), JSON.stringify(project, null, 1));
            settings.lastProjectFile = projectFile; saveSettings();
            changed();
            return reply({ ok: true, file: projectFile });
          }
          case 'project.open': {
            const f = safeJoin(projDir, m.file);
            const data = normalizeProject(JSON.parse(await fsp.readFile(f, 'utf8')));
            undo.push(JSON.stringify(project)); redo.length = 0;
            project = data; projectFile = m.file; settings.lastProjectFile = m.file; saveSettings();
            live.selection = { sid: project.surfaces[0]?.id || null, idx: 0, mask: null };
            changed();
            return reply({ ok: true });
          }
          case 'project.new': {
            undo.push(JSON.stringify(project)); redo.length = 0;
            const keep = { output: project.output, media: project.media };
            project = defaultProject(); project.output = { ...keep.output, blackout: false, calib: 'off' }; project.media = keep.media;
            projectFile = null; live.selection = { sid: null, idx: 0, mask: null };
            changed();
            return reply({ ok: true });
          }
          case 'project.delete': {
            const f = safeJoin(projDir, m.file); if (f) await fsp.unlink(f);
            return reply({ ok: true });
          }
          case 'feedback.save': { // kopi av tilbakemeldingen lagres lokalt, i tilfelle e-posten ikke blir sendt
            if (c.role !== 'control') return;
            const dir = path.join(dataDir, 'tilbakemeldinger'); await fsp.mkdir(dir, { recursive: true });
            const f = path.join(dir, new Date().toISOString().replace(/[:.]/g, '-') + '.txt');
            await fsp.writeFile(f, String(m.text || '').slice(0, 20000));
            return reply({ ok: true, file: f });
          }
          case 'ai.status':
            return reply({ hasKey: !!(settings.anthropicKey || process.env.ANTHROPIC_API_KEY), stored: !!settings.anthropicKey });
          case 'ai.setKey':
            settings.anthropicKey = String(m.key || '').trim(); saveSettings();
            return reply({ ok: true });
          case 'ai.generate':
            try { return reply({ ok: true, shader: await ai.generate(m) }); }
            catch (e) { log('AI-feil', e?.message); return reply({ ok: false, error: ai.explain(e) }); }
          case 'pin.reset':
            settings.pin = String(Math.floor(1000 + Math.random() * 9000)); saveSettings();
            for (const x of clients) if (x.role === 'mobile') x.ws.close();
            scheduleBroadcast();
            return reply({ pin: settings.pin });
        }
      } catch (e) { reply({ error: String(e.message || e) }); }
    });
  });

  // ---------- Start ----------
  let actualPort = port;
  await new Promise((resolve, reject) => {
    const tryListen = (p, n) => {
      server.once('error', (e) => { if (e.code === 'EADDRINUSE' && n < 20) tryListen(p + 1, n + 1); else reject(e); });
      server.listen(p, '0.0.0.0', () => { actualPort = p; resolve(); });
    };
    tryListen(port, 0);
  });
  function mobileUrl() { const ip = lanAddresses()[0]?.address || '127.0.0.1'; return `http://${ip}:${actualPort}/`; }

  scanMedia(); // sjekk/optimaliser videoer i prosjektet som er åpent
  ffmpegPath().then((b) => { if (!b) log('ffmpeg mangler – videoer brukes uten optimalisering'); });
  log(`Lumen kjører på http://127.0.0.1:${actualPort}/control  ·  mobil: ${mobileUrl()}  ·  PIN ${settings.pin}`);
  return {
    port: actualPort, dataDir, settings, saveSettings, dispatch,
    get project() { return project; },
    flush: autosave,
    broadcast: (msg) => sendTo(() => true, msg),
    close: async () => { clearTimeout(saveTimer); if (dirty) await autosave(); wss.close(); server.close(); },
  };
}
