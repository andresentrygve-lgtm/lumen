// Lumen – kontrollvindu.
import { connect } from '/web/common/client.js';
import { ICONS, hydrateIcons } from '/web/common/icons.js';
import { uid } from '/shared/model.js';
import { createStage, isTyping } from './stage.js';
import { createInspector, contentLabel } from './inspector.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const native = window.lumen || null; // Electron-bro (preload)

const ctx = {
  project: null, live: null, meta: null, snap: true,
  act: (a) => client.action(a),
  closePop: () => closePop(),
  confirmDelete: (s) => { if (confirm(`Slette «${s.name}»?`)) ctx.act({ type: 'surface.remove', sid: s.id }); },
};
let first = true;

const client = connect({
  role: 'control',
  onState: (m) => {
    ctx.project = m.project; ctx.live = m.live; ctx.meta = m.meta;
    stage.setState(m.project, m.live);
    render();
    if (first) { first = false; loadAppInfo(); if (m.meta.recovered && m.project.surfaces.length) toast('Siste økt er gjenopprettet'); }
  },
  onMessage: (m) => {
    if (m.type === 'meter') meter(m.level, m.beat);
    if (m.type === 'job') onJob(m);
  },
  onStatus: (s) => { $('#conn').hidden = s === 'tilkoblet'; },
});
ctx.client = client;

const stage = createStage(ctx);
ctx.stage = stage;
const inspector = createInspector(ctx);
hydrateIcons();
$('#undo').innerHTML = ICONS.undo; $('#redo').innerHTML = ICONS.redo;

// ---------- Rendering av paneler ----------
let layersKey = '', mediaKey = '', cuesKey = '';
function render() {
  const p = ctx.project, live = ctx.live, meta = ctx.meta;
  if (document.activeElement !== $('#projName')) $('#projName').value = p.name;
  $('#saveState').textContent = meta.dirty ? 'Lagrer…' : `Lagret ${new Date(meta.savedAt).toLocaleTimeString('nb-NO', { hour: '2-digit', minute: '2-digit' })}`;
  $('#undo').disabled = !meta.canUndo; $('#redo').disabled = !meta.canRedo;
  $('#blackout').classList.toggle('on', p.output.blackout);
  $('#calib').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.val === (p.output.calib || 'off')));
  const br = $('#brightness'); if (!br.matches(':active')) { br.value = p.output.brightness; inspector.fill?.(br); }
  $('#fps').textContent = meta.stats.outputs ? `${meta.stats.fps} fps` : '– fps';
  $('#fps').className = 'fps ' + (meta.stats.outputs ? (meta.stats.fps >= 55 ? 'good' : 'bad') : '');
  $('#fps').title = meta.stats.outputs ? 'Bildefrekvens i prosjektorutgangen' : 'Ingen utgang åpen';
  $('#outDot').classList.toggle('ok', meta.stats.outputs > 0);
  $('#mobileCount').textContent = meta.stats.mobiles || '';
  $('#meterMini').parentElement.classList.toggle('on', p.audio.enabled);
  if (document.activeElement !== $('#defFade')) $('#defFade').value = p.defaultFade;
  $('#empty').hidden = p.surfaces.length > 0;
  $('#snap').classList.toggle('on', ctx.snap);

  const lk = JSON.stringify([p.surfaces.map((s) => [s.id, s.name, s.visible, s.type, s.locked, s.content, s.opacity]), live.selection.sid, p.media.length, (p.customShaders || []).map((x) => x.name)]);
  if (lk !== layersKey) { layersKey = lk; renderLayers(); }
  const mk = JSON.stringify([p.media, live.selection.sid && p.surfaces.find((s) => s.id === live.selection.sid)?.content.mediaId]);
  if (mk !== mediaKey) { mediaKey = mk; renderMedia(); }
  const ck = JSON.stringify([p.cues.map((c) => [c.id, c.name, c.fade]), p.activeCue]);
  if (ck !== cuesKey && !$('#cues').contains(document.activeElement)) { cuesKey = ck; renderCues(); }
  inspector.render();
  popRefresh?.();
}

function renderLayers() {
  const p = ctx.project, sel = ctx.live.selection.sid;
  $('#layers').innerHTML = [...p.surfaces].reverse().map((s) => `
    <li class="layer ${s.id === sel ? 'sel' : ''}" data-sid="${s.id}">
      <span class="thumb"><i data-i="${s.type}"></i></span>
      <span class="nm"><b>${esc(s.name)}</b><small>${esc(contentLabel(s.content, p.media, p.customShaders))}</small></span>
      ${s.locked ? `<span style="color:var(--text-3);width:14px;display:inline-flex">${ICONS.lock}</span>` : ''}
      <button class="eye ${s.visible ? '' : 'off'}" data-eye="${s.id}" title="${s.visible ? 'Skjul' : 'Vis'}">${s.visible ? ICONS.eye : ICONS.eyeOff}</button>
    </li>`).join('');
  hydrateIcons($('#layers'));
}
$('#layers').addEventListener('click', (e) => {
  const eye = e.target.closest('[data-eye]');
  if (eye) { const s = ctx.project.surfaces.find((x) => x.id === eye.dataset.eye); ctx.act({ type: 'surface.update', sid: s.id, patch: { visible: !s.visible } }); return; }
  const li = e.target.closest('[data-sid]'); if (li) ctx.act({ type: 'select', sid: li.dataset.sid, idx: 0, mask: null });
});
// Dra for å endre rekkefølge på lag
let dragLayer = null;
$('#layers').addEventListener('pointerdown', (e) => { const li = e.target.closest('[data-sid]'); if (li && !e.target.closest('button')) dragLayer = { sid: li.dataset.sid, y: e.clientY }; });
window.addEventListener('pointerup', (e) => {
  if (!dragLayer) return;
  const dy = e.clientY - dragLayer.y;
  if (Math.abs(dy) > 18) {
    const steps = -Math.round(dy / 46); // listen vises øverste lag først
    const i = ctx.project.surfaces.findIndex((s) => s.id === dragLayer.sid);
    ctx.act({ type: 'surface.order', sid: dragLayer.sid, to: Math.max(0, Math.min(ctx.project.surfaces.length - 1, i + steps)) });
  }
  dragLayer = null;
});

document.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => ctx.act({ type: 'surface.add', kind: b.dataset.add })));

// ---------- Media ----------
function renderMedia() {
  const p = ctx.project;
  const cur = p.surfaces.find((s) => s.id === ctx.live.selection.sid)?.content.mediaId;
  $('#media').innerHTML = p.media.map((m) => {
    const src = '/media/' + encodeURIComponent(m.file);
    const job = jobs.get(m.file);
    return `<div class="media-item ${m.id === cur ? 'sel' : ''}" draggable="true" data-media="${m.id}" data-file="${esc(m.file)}" title="Klikk for å bruke på valgt flate · dra til en flate">
      ${mediaThumb(m)}
      ${job !== undefined ? `<div class="job" style="--p:${Math.round(job * 100)}"><span>Optimaliserer</span><b>${Math.round(job * 100)} %</b></div>` : ''}
      <span class="kind">${m.type === 'video' ? 'VIDEO' : 'BILDE'}</span><span class="cap">${esc(m.name)}</span>
      <button class="del" data-del-media="${m.id}" title="Fjern">×</button></div>`;
  }).join('') + uploads.map((u) => `<div class="media-item uploading">${esc(u)}…</div>`).join('');
}
const uploads = [];
// Videooptimalisering på serveren: vis fremdrift på mediekortet
const jobs = new Map();
function onJob(m) {
  if (m.state === 'running') {
    if (!jobs.has(m.file)) toast('Optimaliserer video for jevn avspilling …');
    jobs.set(m.file, m.progress);
  } else {
    jobs.delete(m.file);
    toast(m.state === 'done' ? 'Videoen er optimalisert ✓' : 'Kunne ikke optimalisere videoen – den brukes som den er');
  }
  const el = document.querySelector(`#media [data-file="${CSS.escape(m.file)}"] .job`);
  if (el && m.state === 'running') el.style.setProperty('--p', Math.round(m.progress * 100)), el.querySelector('b').textContent = Math.round(m.progress * 100) + ' %';
  else { mediaKey = ''; render(); }
}
$('#media').addEventListener('click', (e) => {
  const del = e.target.closest('[data-del-media]');
  if (del) { e.stopPropagation(); if (confirm('Fjerne media fra biblioteket?')) ctx.act({ type: 'media.remove', id: del.dataset.delMedia }); return; }
  const it = e.target.closest('[data-media]'); if (!it) return;
  const sid = ctx.live.selection.sid;
  if (sid) ctx.act({ type: 'surface.update', sid, patch: { content: { kind: 'media', mediaId: it.dataset.media } } });
  else toast('Velg en flate først');
});
$('#media').addEventListener('dragstart', (e) => { const it = e.target.closest('[data-media]'); if (it) e.dataTransfer.setData('lumen/media', it.dataset.media); });
$('#fileInput').addEventListener('change', async (e) => { for (const f of e.target.files) await upload(f); e.target.value = ''; });

async function upload(file, targetSid) {
  if (!/\.(jpe?g|png|webp|gif|mp4|mov|m4v|webm)$/i.test(file.name)) { toast(`«${file.name}» støttes ikke`); return; }
  uploads.push(file.name); renderMedia();
  try {
    const r = await fetch('/api/upload', { method: 'POST', headers: { 'x-filename': encodeURIComponent(file.name) }, body: file });
    if (!r.ok) throw new Error(await r.text());
    const info = await r.json();
    const dims = await measure(info);
    const media = { id: uid('media'), name: file.name, file: info.file, type: info.type, ...dims };
    ctx.act({ type: 'media.add', media });
    if (dims.error && info.type !== 'video') toast(`«${file.name}» kunne ikke leses.`);
    const sid = targetSid || ctx.live.selection.sid;
    if (sid) ctx.act({ type: 'surface.update', sid, patch: { content: { kind: 'media', mediaId: media.id } } });
    toast(`${info.type === 'video' ? 'Video' : 'Bilde'} lagt til`);
  } catch (err) { toast('Opplasting feilet: ' + err.message); }
  uploads.splice(uploads.indexOf(file.name), 1); mediaKey = ''; render();
}
// Stillbilde i stedet for <video> i biblioteket: sparer videodekodere i kontrollvinduet
function mediaThumb(m) {
  const src = '/media/' + encodeURIComponent(m.file);
  return m.type === 'video'
    ? `<img src="/api/poster?file=${encodeURIComponent(m.file)}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('video'),{src:'${src}#t=0.5',muted:true,preload:'metadata'}))">`
    : `<img src="${src}" loading="lazy">`;
}
function measure(info) {
  const src = '/media/' + encodeURIComponent(info.file);
  return new Promise((res) => {
    if (info.type === 'video') {
      const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true;
      v.onloadedmetadata = () => res({ w: v.videoWidth, h: v.videoHeight, duration: v.duration });
      v.onerror = () => res({ w: 1920, h: 1080, error: true }); v.src = src;
    } else {
      const i = new Image(); i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => res({ w: 1, h: 1, error: true }); i.src = src;
    }
  });
}

// Dra-og-slipp av filer og media
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if (e.dataTransfer.types.includes('Files')) { dragDepth++; $('#drop').hidden = false; } });
window.addEventListener('dragleave', (e) => { if (e.dataTransfer.types.includes('Files') && --dragDepth <= 0) { dragDepth = 0; $('#drop').hidden = true; } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault(); dragDepth = 0; $('#drop').hidden = true;
  const r = $('#stage').getBoundingClientRect();
  const inStage = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  const hit = inStage ? stage.hitSurface(e.clientX - r.left, e.clientY - r.top) : null;
  const mediaId = e.dataTransfer.getData('lumen/media');
  if (mediaId) {
    const sid = hit?.id || ctx.live.selection.sid;
    if (sid) { ctx.act({ type: 'surface.update', sid, patch: { content: { kind: 'media', mediaId } } }); ctx.act({ type: 'select', sid, idx: 0, mask: null }); }
    return;
  }
  for (const f of e.dataTransfer.files) await upload(f, hit?.id);
});

// ---------- Cues ----------
function renderCues() {
  const p = ctx.project;
  $('#cues').innerHTML = p.cues.map((c, i) => `
    <div class="cue ${c.id === p.activeCue ? 'on' : ''}" data-cue="${c.id}">
      <div style="display:flex;justify-content:space-between;align-items:center"><span class="num">CUE ${i + 1}</span>
        <span class="cact">
          <button data-cmove="-1" title="Flytt venstre">${ICONS.left}</button>
          <button data-cmove="1" title="Flytt høyre">${ICONS.right}</button>
          <button data-cup title="Oppdater med nåværende oppsett">${ICONS.save}</button>
          <button data-cdel title="Slett">${ICONS.trash}</button></span></div>
      <div class="cname" data-cname title="Dobbeltklikk for å gi nytt navn">${esc(c.name)}</div>
      <div class="cfoot"><span>Overgang</span><span><input type="number" min="0" max="60" step="0.5" value="${c.fade}" data-cfade> s</span></div>
      <div class="bar"></div>
    </div>`).join('');
}
$('#cues').addEventListener('click', (e) => {
  const card = e.target.closest('[data-cue]'); if (!card) return;
  const id = card.dataset.cue;
  if (e.target.closest('[data-cdel]')) { if (confirm('Slette cue?')) ctx.act({ type: 'cue.remove', id }); return; }
  if (e.target.closest('[data-cup]')) { ctx.act({ type: 'cue.overwrite', id }); toast('Cue oppdatert'); return; }
  const mv = e.target.closest('[data-cmove]'); if (mv) { ctx.act({ type: 'cue.move', id, dir: +mv.dataset.cmove }); return; }
  if (e.target.closest('input') || e.target.closest('[contenteditable=true]')) return;
  goCue({ id });
});
$('#cues').addEventListener('dblclick', (e) => {
  const n = e.target.closest('[data-cname]'); if (!n) return;
  n.contentEditable = 'true'; n.focus();
  document.getSelection().selectAllChildren(n);
  const done = () => { n.contentEditable = 'false'; ctx.act({ type: 'cue.update', id: n.closest('[data-cue]').dataset.cue, patch: { name: n.textContent.trim() || 'Cue' } }); };
  n.addEventListener('blur', done, { once: true });
  n.addEventListener('keydown', (k) => { if (k.key === 'Enter') { k.preventDefault(); n.blur(); } });
});
$('#cues').addEventListener('change', (e) => {
  if (e.target.matches('[data-cfade]')) ctx.act({ type: 'cue.update', id: e.target.closest('[data-cue]').dataset.cue, patch: { fade: Math.max(0, +e.target.value || 0) } });
});
function goCue(a) {
  client.dispatch({ type: 'cue.go', ...a }).then((id) => {
    if (!id) return;
    const c = ctx.project.cues.find((x) => x.id === id);
    requestAnimationFrame(() => {
      const bar = document.querySelector(`[data-cue="${id}"] .bar`); if (!bar || !c) return;
      bar.style.transition = 'none'; bar.style.width = '0';
      requestAnimationFrame(() => { bar.style.transition = `width ${c.fade}s linear`; bar.style.width = '100%'; });
      document.querySelector(`[data-cue="${id}"]`)?.scrollIntoView({ inline: 'nearest', behavior: 'smooth' });
    });
  });
}
$('#cueGo').addEventListener('click', () => goCue({ step: 1 }));
$('#cuePrev').addEventListener('click', () => goCue({ step: -1 }));
$('#cueSave').addEventListener('click', () => { ctx.act({ type: 'cue.save', name: `Cue ${ctx.project.cues.length + 1}` }); toast('Cue lagret'); });
$('#defFade').addEventListener('change', (e) => ctx.act({ type: 'project.update', patch: { defaultFade: Math.max(0, +e.target.value || 0) } }));

// ---------- Toppfelt ----------
$('#projName').addEventListener('change', (e) => ctx.act({ type: 'project.rename', name: e.target.value.trim() || 'Uten tittel' }));
$('#undo').addEventListener('click', () => ctx.act({ type: 'undo' }));
$('#redo').addEventListener('click', () => ctx.act({ type: 'redo' }));
$('#blackout').addEventListener('click', () => ctx.act({ type: 'blackout' }));
$('#calib').addEventListener('click', (e) => { const b = e.target.closest('[data-val]'); if (b) ctx.act({ type: 'output.calib', value: b.dataset.val }); });
$('#brightness').addEventListener('input', (e) => { inspector.fill(e.target); ctx.act({ type: 'output.brightness', value: +e.target.value }); });
$('#snap').addEventListener('click', () => { ctx.snap = !ctx.snap; render(); });
$('#zoomIn').addEventListener('click', () => stage.zoomTo(stage.view.zoom * 1.25));
$('#zoomOut').addEventListener('click', () => stage.zoomTo(stage.view.zoom / 1.25));
$('#zoomFit').addEventListener('click', () => stage.fit());
document.addEventListener('input', (e) => { if (e.target.type === 'range' && !e.target.closest('#inspector')) inspector.fill(e.target); });

// ---------- Popovers ----------
let popRefresh = null, popAnchor = null;
function openPop(anchor, fn) {
  const pop = $('#pop');
  if (popAnchor === anchor && !pop.hidden) return closePop();
  closePop();
  popAnchor = anchor; anchor.classList.add('on');
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  pop.style.top = r.bottom + 10 + 'px';
  pop.className = 'pop glass';
  fn(pop);
  const w = pop.offsetWidth || 340;
  pop.style.left = Math.min(window.innerWidth - w - 16, Math.max(10, r.left + r.width / 2 - w / 2)) + 'px';
}
function closePop() { $('#pop').hidden = true; popAnchor?.classList.remove('on'); popAnchor = null; popRefresh = null; }
document.addEventListener('pointerdown', (e) => { if (!$('#pop').hidden && !$('#pop').contains(e.target) && !popAnchor?.contains(e.target)) closePop(); });

$('#btnMobile').addEventListener('click', (e) => openPop(e.currentTarget, (pop) => {
  const m = ctx.meta;
  pop.innerHTML = `<h2>Fjernstyring fra mobil</h2>
    <div class="sub">Skann koden med mobilkameraet. Mobilen må være på samme nettverk som denne maskinen.</div>
    <div class="qr"><img src="/api/qr?t=${Date.now()}" alt="QR-kode"></div>
    <div class="url">${esc(m.mobileUrl)}</div>
    <div class="pin">${m.pin.split('').map((d) => `<span>${d}</span>`).join('')}</div>
    <div style="display:flex;justify-content:space-between;align-items:center">
      <span class="muted" id="mobConn"></span><button class="chip" id="newPin"><i data-i="refresh"></i>Ny PIN</button></div>
    ${m.lan.length > 1 ? `<div class="muted" style="margin-top:10px">Andre adresser: ${m.lan.slice(1).map((a) => `${a.address}`).join(', ')}</div>` : ''}
    ${!m.lan.length ? `<div class="muted" style="margin-top:10px;color:var(--warn)">Fant ikke noe nettverk. Koble maskinen til Wi-Fi eller kabel.</div>` : ''}`;
  hydrateIcons(pop);
  pop.querySelector('#newPin').onclick = async () => { await client.request('pin.reset'); closePop(); $('#btnMobile').click(); };
  popRefresh = () => { const el = pop.querySelector('#mobConn'); if (el) el.textContent = ctx.meta.stats.mobiles ? `${ctx.meta.stats.mobiles} mobil tilkoblet` : 'Ingen mobil tilkoblet'; };
  popRefresh();
}));

$('#btnOutput').addEventListener('click', (e) => openPop(e.currentTarget, async (pop) => {
  const p = ctx.project;
  let displays = [], info = {};
  if (native) { displays = await native.displays(); info = await native.outputInfo(); }
  const draw = () => {
    pop.innerHTML = `<h2>Prosjektorutgang</h2>
      <div class="sub">${native ? 'Velg skjermen prosjektoren er koblet til. Utgangen åpnes i fullskjerm uten noe brukergrensesnitt.' : 'Åpne utgangen i et eget vindu og dra det til prosjektoren. Dobbeltklikk i vinduet for fullskjerm.'}</div>
      ${native ? `<div class="disp-list">${displays.map((d) => `<button class="disp ${info.displayId === d.id && info.open ? 'on' : ''}" data-disp="${d.id}"><span class="scr"></span><span><b>${esc(d.label)}</b><small>${d.width} × ${d.height}${d.primary ? ' · hovedskjerm' : ''}</small></span></button>`).join('')}</div>` : ''}
      <div class="btn-row" style="margin:10px 0 14px">
        ${native ? `<button class="chip" id="outClose">Lukk utgang</button><button class="chip" id="outFs">Fullskjerm av/på</button>` : `<button class="chip on" id="outOpen"><i data-i="display"></i>Åpne utgangsvindu</button>`}
      </div>
      <h3 style="margin-bottom:8px">Oppløsning</h3>
      <div style="display:flex;gap:8px;align-items:center"><input type="number" id="ow" value="${p.output.width}" style="width:80px"> × <input type="number" id="oh" value="${p.output.height}" style="width:80px"> px</div>
      <p class="muted">Brukes til pikselpresis justering og sideforhold. Sett den lik prosjektorens oppløsning.</p>
      <div class="row2"><label>Vis punkt</label><div class="ctl"><label class="switch"><input type="checkbox" id="showPt" ${p.output.showPoint ? 'checked' : ''}><span></span></label><span class="muted">Trådkors på valgt punkt når kalibrering er på</span></div></div>
      <div class="muted" style="margin-top:8px">${ctx.meta.stats.outputs ? `Utgang aktiv · ${ctx.meta.stats.fps} fps` : 'Ingen utgang åpen'}</div>`;
    hydrateIcons(pop);
    pop.querySelectorAll('[data-disp]').forEach((b) => b.onclick = async () => {
      const d = displays.find((x) => String(x.id) === b.dataset.disp);
      await native.openOutput(d.id);
      ctx.act({ type: 'output.update', patch: { width: d.width * (d.scaleFactor || 1), height: d.height * (d.scaleFactor || 1) } });
      info = await native.outputInfo(); draw();
    });
    pop.querySelector('#outClose')?.addEventListener('click', async () => { await native.closeOutput(); info = await native.outputInfo(); draw(); });
    pop.querySelector('#outFs')?.addEventListener('click', () => native.toggleFullscreen());
    pop.querySelector('#outOpen')?.addEventListener('click', () => window.open('/output', 'lumen-output', 'popup,width=960,height=540'));
    const res = () => ctx.act({ type: 'output.update', patch: { width: Math.max(16, +pop.querySelector('#ow').value), height: Math.max(16, +pop.querySelector('#oh').value) } });
    pop.querySelector('#ow').onchange = res; pop.querySelector('#oh').onchange = res;
    pop.querySelector('#showPt').onchange = (e) => ctx.act({ type: 'output.showPoint', value: e.target.checked });
  };
  draw();
}));

let meterEls = null;
function meter(level, beat) {
  $('#meterMini').style.width = Math.round(level * 100) + '%';
  if (meterEls) { meterEls[0].style.width = Math.round(level * 100) + '%'; meterEls[1].classList.toggle('on', beat > 0.5); }
  stage.renderer.setAudio(level, beat);
}
$('#btnAudio').addEventListener('click', (e) => openPop(e.currentTarget, async (pop) => {
  const a = ctx.project.audio;
  let devices = [];
  try { devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'); } catch {}
  pop.innerHTML = `<h2>Lydreaktivitet</h2>
    <div class="sub">Innhold kan pulsere med musikken via mikrofon eller linje inn. Styr hvor mye per flate med «Lydreaktiv».</div>
    <div class="row2"><label>Aktiver</label><div class="ctl"><label class="switch"><input type="checkbox" id="aOn" ${a.enabled ? 'checked' : ''}><span></span></label></div></div>
    <div class="row2"><label>Inngang</label><div class="ctl"><select id="aDev"><option value="">Standard</option>${devices.map((d, i) => `<option value="${d.deviceId}" ${d.deviceId === a.deviceId ? 'selected' : ''}>${esc(d.label || 'Inngang ' + (i + 1))}</option>`).join('')}</select></div></div>
    <div class="row2"><label>Følsomhet</label><div class="ctl"><input type="range" id="aGain" min="0.2" max="4" step="0.05" value="${a.gain}"></div></div>
    <div class="row2"><label>Nivå</label><div class="ctl"><div class="big-meter" style="flex:1"><span></span></div><span class="beat" title="Beat"></span></div></div>
    <p class="muted">Lyden analyseres i utgangsvinduet – en utgang må være åpen.</p>`;
  meterEls = [pop.querySelector('.big-meter span'), pop.querySelector('.beat')];
  inspector.fill(pop.querySelector('#aGain'));
  pop.querySelector('#aOn').onchange = async (e) => {
    if (e.target.checked && !devices.some((d) => d.label)) { try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); } catch {} }
    ctx.act({ type: 'audio.update', patch: { enabled: e.target.checked } });
  };
  pop.querySelector('#aDev').onchange = (e) => ctx.act({ type: 'audio.update', patch: { deviceId: e.target.value } });
  pop.querySelector('#aGain').oninput = (e) => { inspector.fill(e.target); ctx.act({ type: 'audio.update', patch: { gain: +e.target.value } }); };
}));

$('#btnProject').addEventListener('click', (e) => openPop(e.currentTarget, async (pop) => {
  const draw = async () => {
    const { list = [] } = await client.request('project.list');
    pop.innerHTML = `<h2>Prosjekt</h2>
      <div class="sub">Alt lagres automatisk og gjenopprettes hvis programmet krasjer.</div>
      <div style="display:flex;gap:8px"><input type="text" id="pName" value="${esc(ctx.project.name)}" style="flex:1"><button class="chip on" id="pSave"><i data-i="save"></i>Lagre som</button></div>
      <div class="btn-row" style="margin-top:10px"><button class="chip" id="pNew"><i data-i="plus"></i>Nytt prosjekt</button></div>
      <h3 style="margin:16px 0 4px">Lagrede prosjekter</h3>
      <div class="proj-list">${list.map((x) => `<div class="proj-item" data-file="${esc(x.file)}"><span>${esc(x.name)}${ctx.meta.projectFile === x.file ? ' <small>· åpent</small>' : ''}</span><small>${new Date(x.mtime).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short' })}</small><button data-pdel title="Slett">×</button></div>`).join('') || '<div class="muted">Ingen lagrede prosjekter</div>'}</div>`;
    hydrateIcons(pop);
    pop.querySelector('#pSave').onclick = async () => { const r = await client.request('project.save', { name: pop.querySelector('#pName').value.trim() || 'Prosjekt' }); toast(r.error ? 'Kunne ikke lagre' : 'Prosjekt lagret'); draw(); };
    pop.querySelector('#pNew').onclick = async () => { if (confirm('Starte et nytt, tomt prosjekt? Det gjeldende ligger i angre-historikken.')) { await client.request('project.new'); closePop(); } };
    pop.querySelectorAll('[data-file]').forEach((it) => it.onclick = async (ev) => {
      if (ev.target.closest('[data-pdel]')) { if (confirm('Slette prosjektfilen?')) { await client.request('project.delete', { file: it.dataset.file }); draw(); } return; }
      await client.request('project.open', { file: it.dataset.file }); toast('Prosjekt åpnet'); closePop();
    });
  };
  draw();
}));

// ---------- Tastatur ----------
window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); ctx.act({ type: 'blackout' }); return; }
  if (isTyping()) return;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); ctx.act({ type: e.shiftKey ? 'redo' : 'undo' }); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); ctx.act({ type: 'redo' }); return; }
  const sel = ctx.live?.selection, s = ctx.project?.surfaces.find((x) => x.id === sel?.sid);
  if (mod && e.key.toLowerCase() === 'd' && s) { e.preventDefault(); ctx.act({ type: 'surface.duplicate', sid: s.id }); return; }
  if (e.key === 'Escape') { closePop(); if (sel?.mask) ctx.act({ type: 'select', sid: sel.sid, idx: 0, mask: null }); return; }
  if (e.code === 'Space') { e.preventDefault(); goCue({ step: 1 }); return; }
  if (e.key === 'f' || e.key === 'F') { if (e.shiftKey) stage.fit(); else stage.zoomToPoint(); return; }
  if (e.key === '0') { stage.fit(); return; }
  if (!s) return;
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[e.key]) {
    e.preventDefault();
    if (s.locked) { toast('Flaten er låst'); return; }
    const step = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
    const dx = arrows[e.key][0] * step / ctx.project.output.width, dy = arrows[e.key][1] * step / ctx.project.output.height;
    if (mod) ctx.act({ type: 'surface.translate', sid: s.id, dx, dy, coalesce: 'key-move-' + s.id });
    else ctx.act({ type: 'point.nudge', sid: s.id, idx: sel.idx, mask: sel.mask, dx, dy, coalesce: `nudge-${s.id}-${sel.mask}-${sel.idx}` });
    return;
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    const n = sel.mask ? s.masks.find((m) => m.id === sel.mask)?.points.length : s.points.length;
    if (n) ctx.act({ type: 'select', sid: s.id, mask: sel.mask, idx: (sel.idx + (e.shiftKey ? n - 1 : 1)) % n });
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && (sel.mask || s.type === 'poly')) {
    ctx.act({ type: 'point.delete', sid: s.id, mask: sel.mask, idx: sel.idx });
  }
});

// ---------- Toast ----------
// ---------- Versjon, beta og oppdateringer ----------
const L = window.lumen; // finnes bare i Electron-appen
if (L?.platform === 'darwin') document.documentElement.classList.add('mac');
let appInfo = null, upd = { state: L ? 'idle' : 'dev' };
async function loadAppInfo() {
  const a = ctx.meta?.app || {};
  appInfo = { version: a.version, channel: a.channel, feedbackEmail: a.feedbackEmail, os: navigator.platform, chrome: (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1] };
  if (L?.appInfo) Object.assign(appInfo, await L.appInfo());
  if (L?.updateState) upd = await L.updateState();
  drawVersion();
}
function drawVersion() {
  if (!appInfo) return;
  $('#verTag').textContent = 'v' + appInfo.version;
  $('#betaTag').hidden = appInfo.channel !== 'beta';
  const t = $('#updTag');
  t.hidden = upd.state !== 'ready' && upd.state !== 'manual';
  t.textContent = upd.state === 'manual' ? `Ny versjon ${upd.version || ''}` : `Ny versjon ${upd.version || ''} klar`;
  if (popRefresh && popAnchor === $('#btnAbout')) popRefresh();
}
L?.onUpdate?.((u) => {
  const was = upd.state; upd = u; drawVersion();
  if (u.state === 'ready' && was !== 'ready') toast(`Lumen ${u.version} er lastet ned – installeres når du lukker programmet`);
  if (u.state === 'manual' && was !== 'manual') toast(`Lumen ${u.version} er ute – klikk versjonsnummeret for å laste ned`);
});

function updateText() {
  const pct = Math.round((upd.progress || 0) * 100);
  switch (upd.state) {
    case 'dev': return 'Startet fra kildekode (npm start). Oppdater ved å laste ned ny versjon.';
    case 'checking': case 'idle': return 'Ser etter oppdateringer …';
    case 'current': return 'Du har nyeste versjon ✓';
    case 'downloading': return `Laster ned versjon ${upd.version} … ${pct} %<div class="bar"><i style="width:${pct}%"></i></div>`;
    case 'manual': return `<b>Versjon ${esc(upd.version)} er ute.</b> På Mac lastes nye versjoner ned og installeres manuelt: last ned, åpne filen og dra Lumen til Programmer.`;
    case 'ready': return `<b>Versjon ${esc(upd.version)} er klar.</b> Den installeres automatisk neste gang du lukker Lumen.`;
    case 'error': return 'Fant ikke oppdateringsserveren (ingen internett?). Lumen virker som før.';
    default: return '';
  }
}
$('#btnAbout').addEventListener('click', (e) => openPop(e.currentTarget, (pop) => {
  const draw = () => {
    const a = appInfo || {};
    pop.innerHTML = `<h2 style="display:flex;align-items:center;gap:8px">Lumen ${a.channel === 'beta' ? '<span class="beta">BETA</span>' : ''}</h2>
      <div class="sub">Projeksjonsmapping for konserter.${a.channel === 'beta' ? ' Dette er en testversjon – si gjerne fra om alt som virker rart.' : ''}</div>
      <div class="kv"><span>Versjon</span><span>${esc(a.version || '?')}${a.channel ? ' ' + esc(a.channel) : ''}</span>
        ${a.electron ? `<span>Electron</span><span>${esc(a.electron)}</span>` : ''}<span>Chrome</span><span>${esc(a.chrome || '?')}</span>
        <span>System</span><span>${esc(a.os || '')}</span></div>
      <div class="upbox ${upd.state === 'ready' ? 'ready' : ''}">${updateText()}</div>
      <div class="full-row">
        ${upd.state === 'manual' ? '<button class="chip on" id="uGet">Last ned</button>' : upd.state === 'ready' ? '<button class="chip on" id="uNow">Oppdater nå</button>' : `<button class="chip" id="uCheck" ${L?.checkUpdate && upd.state !== 'dev' ? '' : 'disabled'}><i data-i="refresh"></i>Se etter oppdatering</button>`}
        <button class="chip" id="uFb"><i data-i="chat"></i>Tilbakemelding</button>
      </div>`;
    hydrateIcons(pop);
    pop.querySelector('#uCheck')?.addEventListener('click', async () => { upd = await L.checkUpdate(); upd.state = 'checking'; draw(); });
    pop.querySelector('#uGet')?.addEventListener('click', () => L.openExternal(upd.url));
    pop.querySelector('#uNow')?.addEventListener('click', () => {
      if (ctx.meta?.stats?.outputs && !confirm('Lumen starter på nytt, og projektoren blir svart et par sekunder. Fortsette?')) return;
      L.installUpdate();
    });
    pop.querySelector('#uFb').addEventListener('click', () => { closePop(); $('#btnFeedback').click(); });
  };
  popRefresh = draw; draw();
}));

// ---------- Tilbakemelding ----------
const FB_TYPES = { bug: ['Feil', 'Hva skjedde, og hva gjorde du rett før? Jo mer konkret, jo lettere å rette.'], wish: ['Ønske', 'Hva ønsker du at Lumen skal kunne? Hvorfor ville det hjulpet deg?'], other: ['Ros / annet', 'Alt annet du vil si – også hva som fungerer bra!'] };
let fbDraft = { type: 'bug', text: '' };
function gpuName() {
  try { const gl = document.createElement('canvas').getContext('webgl2'); const x = gl.getExtension('WEBGL_debug_renderer_info'); return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch { return 'ukjent'; }
}
async function techInfo() {
  const a = appInfo || {}, p = ctx.project, m = ctx.meta || {};
  const disp = L?.displays ? (await L.displays()).map((d) => `${d.width}×${d.height}${d.primary ? ' (hoved)' : ''}`).join(', ') : `${screen.width}×${screen.height}`;
  return [
    `Lumen ${a.version} ${a.channel || ''}`.trim(),
    `System: ${a.os || navigator.platform}${a.electron ? ` · Electron ${a.electron}` : ''} · Chrome ${a.chrome || '?'}`,
    `Skjermkort: ${gpuName()}`,
    `Skjermer: ${disp}`,
    `Utgang: ${m.stats?.outputs ? `åpen, ${m.stats.fps || '?'} fps` : 'ikke åpen'} · mobiler tilkoblet: ${m.stats?.mobiles || 0}`,
    `Prosjekt: ${p.surfaces.length} flater, ${p.media.filter((x) => x.type === 'video').length} videoer, ${p.media.filter((x) => x.type !== 'video').length} bilder, ${p.cues.length} cues, ${(p.customShaders || []).length} AI-generatorer`,
  ].join('\n');
}
$('#btnFeedback').addEventListener('click', (e) => openPop(e.currentTarget, async (pop) => {
  pop.classList.add('wide');
  const info = await techInfo();
  const email = appInfo?.feedbackEmail || '';
  pop.innerHTML = `<h2>Send tilbakemelding</h2>
    <div class="sub">Fant du en feil, eller har du et ønske? Alt hjelper – skriv fritt.</div>
    <div class="seg full" id="fbType" style="margin-bottom:10px">${Object.entries(FB_TYPES).map(([k, [l]]) => `<button data-v="${k}" class="${k === fbDraft.type ? 'on' : ''}">${l}</button>`).join('')}</div>
    <textarea id="fbText" placeholder="${FB_TYPES[fbDraft.type][1]}">${esc(fbDraft.text)}</textarea>
    <input type="text" id="fbName" placeholder="Navnet ditt (valgfritt)" value="${esc(localStorage.getItem('lumen.fbName') || '')}" style="width:100%;margin-top:8px">
    <label class="check"><input type="checkbox" id="fbInfo" checked> Legg ved teknisk info (versjon, PC, skjermer) – gjør det mye lettere å finne feil</label>
    <details><summary>Se hva som legges ved</summary><pre>${esc(info)}</pre></details>
    <div class="full-row"><button class="chip on" id="fbMail"><i data-i="chat"></i>Åpne e-post</button><button class="chip" id="fbCopy"><i data-i="copy"></i>Kopier tekst</button></div>
    <div class="note">Sendes til <b>${esc(email)}</b>. «Åpne e-post» lager en ferdig utfylt e-post i e-postprogrammet ditt – trykk Send der. Bruker du Gmail eller Outlook i nettleseren: trykk «Kopier tekst» og lim inn i en ny e-post.</div>`;
  hydrateIcons(pop);
  const $p = (s) => pop.querySelector(s);
  $p('#fbType').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-v]'); if (!b) return;
    fbDraft.type = b.dataset.v;
    pop.querySelectorAll('#fbType button').forEach((x) => x.classList.toggle('on', x === b));
    $p('#fbText').placeholder = FB_TYPES[fbDraft.type][1];
  });
  $p('#fbText').addEventListener('input', (ev) => { fbDraft.text = ev.target.value; });
  $p('#fbText').focus();
  const compose = () => {
    const text = $p('#fbText').value.trim(), name = $p('#fbName').value.trim();
    localStorage.setItem('lumen.fbName', name);
    const kind = FB_TYPES[fbDraft.type][0];
    const subject = `Lumen ${appInfo?.version || ''} ${appInfo?.channel || ''} – ${kind}: ${text.split('\n')[0].slice(0, 60)}`.replace(/\s+/g, ' ');
    const body = `${kind}${name ? ' fra ' + name : ''}\n\n${text}\n${$p('#fbInfo').checked ? '\n-- Teknisk info --\n' + info + '\n' : ''}`;
    return { text, subject, body };
  };
  const done = async (fb, how) => {
    await client.request('feedback.save', { text: `Til: ${email}\nEmne: ${fb.subject}\n\n${fb.body}` });
    fbDraft = { type: fbDraft.type, text: '' };
    closePop();
    toast(how === 'mail' ? 'Takk! E-posten er åpnet – husk å trykke Send.' : `Kopiert! Lim inn i en e-post til ${email}.`);
  };
  $p('#fbMail').addEventListener('click', async () => {
    const fb = compose(); if (!fb.text) { $p('#fbText').focus(); return toast('Skriv noen ord først'); }
    const url = `mailto:${email}?subject=${encodeURIComponent(fb.subject)}&body=${encodeURIComponent(fb.body.replace(/\n/g, '\r\n'))}`;
    if (L?.openExternal) await L.openExternal(url); else window.location.href = url;
    done(fb, 'mail');
  });
  $p('#fbCopy').addEventListener('click', async () => {
    const fb = compose(); if (!fb.text) { $p('#fbText').focus(); return toast('Skriv noen ord først'); }
    const all = `Til: ${email}\nEmne: ${fb.subject}\n\n${fb.body}`;
    try { await navigator.clipboard.writeText(all); } catch { const t = document.createElement('textarea'); t.value = all; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
    done(fb, 'copy');
  });
}));

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 2200);
}
ctx.toast = toast;
native?.onDisplays?.(() => { if (popAnchor === $('#btnOutput')) { closePop(); $('#btnOutput').click(); } toast('Skjermoppsett endret'); });
