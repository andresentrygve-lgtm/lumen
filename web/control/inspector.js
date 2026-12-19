// Lumen – inspektør for valgt flate: innhold, generatorer, media, geometri og masker.
import { GENERATORS, PALETTES, SURFACE_TYPES, MASK_SHAPES, TEXT_DEFAULTS } from '/shared/model.js';
import { ICONS, hydrateIcons } from '/web/common/icons.js';
import { validateShader } from '/web/common/renderer.js';
import { uid } from '/shared/model.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const get = (o, path) => path.split('.').reduce((a, k) => a?.[k], o);
const build = (path, v) => path.split('.').reduceRight((acc, k) => ({ [k]: acc }), v);

export function genStyle(id, palette) {
  const c = (PALETTES[palette] || PALETTES.nordlys).colors;
  const map = {
    smoke: `radial-gradient(circle at 30% 60%, ${c[3]}, transparent 55%), radial-gradient(circle at 75% 30%, ${c[2]}, transparent 50%), ${c[0]}`,
    ink: `conic-gradient(from 40deg at 60% 50%, ${c[1]}, ${c[3]}, ${c[2]}, ${c[4]}, ${c[1]})`,
    particles: `radial-gradient(circle at 20% 30%, ${c[4]} 2px, transparent 3px), radial-gradient(circle at 60% 70%, ${c[3]} 2px, transparent 3px), radial-gradient(circle at 80% 25%, ${c[4]} 1.5px, transparent 2.5px), radial-gradient(circle at 40% 55%, ${c[2]} 3px, transparent 6px), ${c[0]}`,
    waves: `repeating-linear-gradient(170deg, ${c[0]} 0 7px, ${c[3]} 8px, ${c[0]} 10px 15px)`,
    aurora: `linear-gradient(180deg, ${c[0]} 0%, ${c[2]} 55%, ${c[0]} 70%), linear-gradient(90deg, ${c[4]}, ${c[2]})`,
    gradient: `linear-gradient(135deg, ${c[1]}, ${c[2]}, ${c[3]})`,
    rays: `conic-gradient(from 160deg at 50% -20%, ${c[0]}, ${c[3]} 10deg, ${c[0]} 18deg, ${c[3]} 26deg, ${c[0]} 34deg, ${c[4]} 40deg, ${c[0]} 48deg)`,
    pulse: `radial-gradient(circle, ${c[3]}, ${c[1]} 60%, ${c[0]})`,
    snow: `radial-gradient(circle at 20% 30%, #fff 1.5px, transparent 2.5px), radial-gradient(circle at 70% 60%, #fff 2px, transparent 3px), radial-gradient(circle at 45% 80%, #fff 1px, transparent 2px), linear-gradient(${c[0]}, ${c[2]})`,
    stars: `radial-gradient(circle at 50% 35%, #fff 2px, ${c[4]} 4px, transparent 14px), linear-gradient(90deg, transparent 49%, ${c[4]} 50%, transparent 51%), linear-gradient(${c[0]}, ${c[1]})`,
    candles: `radial-gradient(ellipse 6px 12px at 30% 55%, ${c[4]}, transparent), radial-gradient(ellipse 6px 12px at 65% 50%, ${c[4]}, transparent), radial-gradient(circle at 48% 60%, ${c[2]}, transparent 55%), ${c[0]}`,
    fairylights: `radial-gradient(circle at 25% 40%, ${c[1]} 5px, transparent 7px), radial-gradient(circle at 55% 60%, ${c[2]} 6px, transparent 8px), radial-gradient(circle at 80% 35%, ${c[3]} 5px, transparent 7px), ${c[0]}`,
    stainedglass: `conic-gradient(from 20deg at 40% 55%, ${c[1]}, ${c[2]} 25%, ${c[3]} 50%, ${c[4]} 75%, ${c[1]})`,
    ai: `linear-gradient(135deg, ${c[1]}, ${c[3]} 45%, ${c[2]})`,
  };
  return map[id] || map.gradient;
}
export const palGradient = (id) => `linear-gradient(90deg, ${(PALETTES[id] || PALETTES.nordlys).colors.join(', ')})`;

export function contentLabel(c, media, custom = []) {
  if (c.kind === 'shader') return `${GENERATORS.find((g) => g.id === c.shader)?.name || (custom.find((x) => x.id === c.shader) ? '✦ ' + custom.find((x) => x.id === c.shader).name : 'Generator')} · ${PALETTES[c.palette]?.name || ''}`;
  if (c.kind === 'media') return media.find((m) => m.id === c.mediaId)?.name || 'Media (ingen valgt)';
  if (c.kind === 'color') return `Farge ${c.color}`;
  if (c.kind === 'text') return `Tekst: ${String(c.text ?? '').split('\n')[0].slice(0, 40)}`;
  return 'Testbilde';
}

const range = (label, path, min, max, step, fmt = 'pct', extra = '') =>
  `<div class="row2"><label>${label}</label><div class="ctl"><input type="range" data-b="${path}" min="${min}" max="${max}" step="${step}" data-fmt="${fmt}" ${extra}><span class="val"></span></div></div>`;
const sw = (path, extra = '') => `<label class="switch"><input type="checkbox" data-b="${path}" ${extra}><span></span></label>`;

export function createInspector(ctx) {
  const root = document.getElementById('inspector');
  let key = null;

  function surface() { return ctx.project?.surfaces.find((s) => s.id === ctx.live?.selection?.sid); }

  function render() {
    const s = surface(), p = ctx.project;
    const k = s ? JSON.stringify([s.id, s.type, s.content.kind, s.content.palette, s.content.shader, (p.customShaders || []).map((x) => [x.id, x.name]), ai.busy, ai.msg, ai.hasKey, ai.editKey, p.media.map((m) => m.id), s.masks.map((m) => m.id), ctx.live.selection.mask, s.mesh, s.locked]) : 'none';
    if (k !== key) { key = k; build_(s, p); }
    sync(s);
  }

  function build_(s, p) {
    if (!s) {
      root.innerHTML = `<div class="insp-empty"><div style="font-size:15px;color:var(--text-2);margin-bottom:6px">Ingen flate valgt</div>Velg en flate i scenen eller i listen til venstre.<br><br><span style="font-size:12px">Tips: bruk <b>Rutenett</b> eller <b>Hvit</b> øverst for å treffe objektet med prosjektoren.</span></div>`;
      return;
    }
    const c = s.content;
    const kinds = [['shader', 'Generator'], ['media', 'Media'], ['text', 'Tekst'], ['color', 'Farge'], ['test', 'Testbilde']];
    let content = '';
    if (c.kind === 'shader') {
      content = `
        <div data-b="content.shader" data-choice>
          <div class="gen-grid">${GENERATORS.filter((g) => !g.xmas).map((g) => `<button class="gen" data-val="${g.id}" style="--g:${genStyle(g.id, c.palette)}"><span>${g.name}</span></button>`).join('')}</div>
          <h3 class="gen-sub">Jul</h3>
          <div class="gen-grid">${GENERATORS.filter((g) => g.xmas).map((g) => `<button class="gen" data-val="${g.id}" style="--g:${genStyle(g.id, c.palette)}"><span>${g.name}</span></button>`).join('')}</div>
          ${(p.customShaders || []).length ? `<h3 class="gen-sub">Laget med AI</h3><div class="gen-grid">${p.customShaders.map((g) => `<button class="gen ai" data-val="${g.id}" style="--g:${genStyle('ai', c.palette)}" title="${esc(g.description || g.prompt)}"><span>✦ ${esc(g.name)}</span></button>`).join('')}</div>` : ''}
        </div>
        ${aiBox(s, p)}
        <h3 style="margin:16px 0 8px">Palett</h3>
        <div class="pal-grid" data-b="content.palette" data-choice>${Object.entries(PALETTES).map(([id, pl]) => `<div><div class="pal" data-val="${id}" style="--g:${palGradient(id)}" title="${pl.name}"></div><div class="pal-name">${pl.name}</div></div>`).join('')}</div>
        <div style="height:6px"></div>
        ${range('Hastighet', 'content.params.speed', 0, 1, 0.01)}
        ${range('Skala', 'content.params.scale', 0, 1, 0.01)}
        ${range('Intensitet', 'content.params.intensity', 0, 1, 0.01)}
        ${range('Lydreaktiv', 'content.audio', 0, 1, 0.01, 'pct', 'title="Hvor mye innholdet reagerer på lyd (slå på Lyd øverst)"')}`;
    } else if (c.kind === 'media') {
      content = p.media.length
        ? `<div class="media-pick" data-b="content.mediaId" data-choice>${p.media.map((m) => `<div class="media-item" data-val="${m.id}" title="${esc(m.name)}">${thumb(m)}<span class="kind">${m.type === 'video' ? 'VIDEO' : 'BILDE'}</span></div>`).join('')}</div>`
        : `<p class="muted">Ingen media ennå. Dra bilder eller video inn i vinduet, eller bruk «Legg til» i Media-panelet.</p>`;
      content += `
        <div class="row2"><label>Tilpasning</label><div class="ctl"><div class="seg full" data-b="content.fit" data-choice style="flex:1"><button data-val="fill">Fyll</button><button data-val="fit">Tilpass</button><button data-val="stretch">Strekk</button></div></div></div>
        <div class="row2"><label>Loop</label><div class="ctl">${sw('content.loop')}</div></div>
        ${range('Hastighet', 'content.speed', 0.1, 2, 0.05, 'x')}`;
    } else if (c.kind === 'text') {
      const tsw = ['#ffffff', '#fff4e0', '#ffd400', '#f5c451', '#ff3b4f', '#34d399', '#22d3ee', '#000000'];
      content = `
        <textarea class="text-in" data-b="content.text" rows="3" spellcheck="false" placeholder="Skriv teksten her, f.eks. VIPS: 123456"></textarea>
        <p class="muted" style="margin:6px 0 12px">Enter gir ny linje. Teksten tilpasses flaten automatisk.</p>
        <div class="row2"><label>Skrift</label><div class="ctl"><div class="seg full" data-b="content.textFont" data-choice style="flex:1"><button data-val="sans">Moderne</button><button data-val="serif">Klassisk</button></div></div></div>
        <div class="row2"><label>Tykkelse</label><div class="ctl"><div class="seg full" data-b="content.textWeight" data-choice style="flex:1"><button data-val="normal">Normal</button><button data-val="bold">Fet</button></div></div></div>
        <div class="row2"><label>Justering</label><div class="ctl"><div class="seg full" data-b="content.textAlign" data-choice style="flex:1"><button data-val="left">Venstre</button><button data-val="center">Midten</button><button data-val="right">Høyre</button></div></div></div>
        ${range('Størrelse', 'content.textSize', 0.1, 1, 0.01)}
        ${range('Glød', 'content.textGlow', 0, 1, 0.01)}
        <div class="row2"><label>Tekstfarge</label><div class="ctl"><input type="color" data-b="content.textColor"><span class="val mono" style="width:auto"></span></div></div>
        <div class="swatches">${tsw.map((x) => `<div class="swatch" data-color="${x}" data-path="content.textColor" style="background:${x}" title="${x}"></div>`).join('')}</div>
        <div class="row2" style="margin-top:12px"><label>Bakgrunn</label><div class="ctl">${sw('content.textBgOn')}<input type="color" data-b="content.textBg" style="margin-left:10px"><span class="val mono" style="width:auto"></span></div></div>
        <p class="muted">Uten bakgrunn er teksten gjennomsiktig rundt bokstavene, så den kan ligge oppå en annen flate (legg tekstflaten øverst i listen).</p>`;
    } else if (c.kind === 'color') {
      const sws = ['#ffffff', '#fff4e0', '#ffd9a8', '#ff3b4f', '#ff8a00', '#ffd400', '#34d399', '#22d3ee', '#3b82f6', '#8b5cf6', '#f472b6', '#000000'];
      content = `<div class="row2"><label>Farge</label><div class="ctl"><input type="color" data-b="content.color"><span class="val mono" style="width:auto"></span></div></div>
        <div class="swatches">${sws.map((x) => `<div class="swatch" data-color="${x}" style="background:${x}" title="${x}"></div>`).join('')}</div>`;
    } else {
      content = `<p class="muted">Rutenett med sirkel, diagonaler, senterkors og fargede hjørner (rød = øverst venstre, grønn = øverst høyre, blå = nederst høyre, gul = nederst venstre). Bruk det til å treffe kantene og sjekke perspektivet.</p>`;
    }

    const geo = s.type === 'mesh'
      ? `<div class="row2"><label>Kolonner</label><div class="ctl"><input type="number" min="1" max="16" value="${s.mesh.cols}" data-mesh="cols"></div></div>
         <div class="row2"><label>Rader</label><div class="ctl"><input type="number" min="1" max="16" value="${s.mesh.rows}" data-mesh="rows"></div></div>
         <p class="muted">Dra kontrollpunktene for å bøye bildet over buede flater. Flaten interpoleres mykt mellom punktene.</p>`
      : s.type === 'poly' ? `<p class="muted">Dobbeltklikk på en kant for å legge til et punkt. Høyreklikk på et punkt for å slette det.</p>`
      : `<p class="muted">Dra de fire hjørnene til objektets hjørner. Perspektivet korrigeres automatisk.</p>`;

    const sel = ctx.live.selection;
    const masks = s.masks.map((m) => `
      <div class="mask-item ${sel.mask === m.id ? 'edit' : ''}">
        <div class="mh">${sw('enabled', `data-mask="${m.id}"`)}<input type="text" data-b="name" data-mask="${m.id}">
          <button class="chip ${sel.mask === m.id ? 'on' : ''}" data-mask-edit="${m.id}"><i data-i="edit"></i>${sel.mask === m.id ? 'Ferdig' : 'Rediger'}</button>
          <button class="chip danger" data-mask-del="${m.id}" title="Slett maske"><i data-i="trash"></i></button></div>
        <div class="row2"><div class="ctl"><div class="seg full" data-b="mode" data-mask="${m.id}" data-choice style="flex:1"><button data-val="include">Vis kun innenfor</button><button data-val="exclude">Skjul innenfor</button></div></div></div>
        ${range('Myk kant', 'feather', 0, 0.3, 0.005, 'pct', `data-mask="${m.id}"`)}
      </div>`).join('');

    root.innerHTML = `
      <div class="insp-head">
        <input class="name" data-b="name" spellcheck="false">
        <div class="meta"><span class="tag">${SURFACE_TYPES[s.type]}</span><span class="tag">${s.points.length} punkter</span>${s.masks.length ? `<span class="tag">${s.masks.length} maske${s.masks.length > 1 ? 'r' : ''}</span>` : ''}</div>
        <div class="btn-row" style="margin-top:12px">
          <button class="chip" data-do="duplicate"><i data-i="copy"></i>Dupliser</button>
          <button class="chip ${s.locked ? 'on' : ''}" data-do="lock"><i data-i="${s.locked ? 'lock' : 'unlock'}"></i>${s.locked ? 'Låst' : 'Lås'}</button>
          <button class="chip danger" data-do="delete"><i data-i="trash"></i>Slett</button>
        </div>
      </div>
      <div class="insp-sec">
        <h3>Utseende</h3>
        <div class="row2"><label>Synlig</label><div class="ctl">${sw('visible')}</div></div>
        ${range('Opasitet', 'opacity', 0, 1, 0.01)}
      </div>
      <div class="insp-sec">
        <h3>Innhold</h3>
        <div class="seg full" data-b="content.kind" data-choice style="margin-bottom:14px">${kinds.map(([v, l]) => `<button data-val="${v}">${l}</button>`).join('')}</div>
        ${content}
      </div>
      <div class="insp-sec">
        <h3>Geometri</h3>
        ${geo}
        <div class="btn-row">
          <button class="chip" data-do="reset"><i data-i="refresh"></i>Rett opp form</button>
          ${s.type !== 'mesh' ? `<button class="chip" data-do="toMesh"><i data-i="mesh"></i>Gjør om til mesh</button>` : ''}
          <button class="chip" data-do="zoomPoint"><i data-i="plus"></i>Zoom på punkt</button>
        </div>
      </div>
      <div class="insp-sec">
        <h3>Masker</h3>
        ${masks || '<p class="muted" style="margin-top:0">Masker klipper bort det som ikke skal lyses – f.eks. alt utenfor et kors, eller vindusrammer.</p>'}
        <div class="btn-row">${Object.entries(MASK_SHAPES).map(([k, n]) => `<button class="chip" data-mask-add="${k}"><i data-i="plus"></i>${n}</button>`).join('')}</div>
      </div>`;
    hydrateIcons(root);
  }

  function aiBox(s, p) {
    const custom = (p.customShaders || []).find((x) => x.id === s.content.shader);
    if (!ai.hasKey || ai.editKey) {
      return `<div class="ai-box"><div class="ai-head">✦ Lag med AI</div>
        <p class="muted" style="margin:0 0 10px">Claude kan skrive nye generatorer ut fra en beskrivelse. Det krever en API-nøkkel fra <b>console.anthropic.com</b> (betaling etter bruk, noen øre per generator). Nøkkelen lagres bare på denne maskinen.</p>
        <div style="display:flex;gap:6px"><input type="password" id="aiKey" placeholder="sk-ant-…" style="flex:1" autocomplete="off"><button class="chip on" data-ai="saveKey">Lagre</button></div>
        ${ai.editKey ? '<button class="chip" data-ai="cancelKey" style="margin-top:8px">Avbryt</button>' : ''}</div>`;
    }
    return `<div class="ai-box ${ai.busy ? 'busy' : ''}"><div class="ai-head">✦ Lag med AI <button class="link" data-ai="editKey">Nøkkel</button></div>
      <textarea id="aiPrompt" rows="3" placeholder="Beskriv stemningen – f.eks. «sakte fallende gullstøv i varmt stearinlys, rolig som en salme»" ${ai.busy ? 'disabled' : ''}>${esc(ai.draft)}</textarea>
      <div class="btn-row" style="margin-top:8px">
        <button class="chip on" data-ai="new" ${ai.busy ? 'disabled' : ''}>✦ Lag ny generator</button>
        ${custom ? `<button class="chip" data-ai="refine" ${ai.busy ? 'disabled' : ''} title="Bruk teksten over til å endre «${esc(custom.name)}»">Juster «${esc(custom.name)}»</button><button class="chip danger" data-ai="delete" title="Slett AI-generatoren"><i data-i="trash"></i></button>` : ''}
      </div>
      ${ai.msg ? `<div class="ai-status ${ai.err ? 'err' : ''}">${ai.busy ? '<span class="spin"></span>' : ''}${esc(ai.msg)}</div>` : ''}
      ${custom && !ai.busy ? `<p class="muted" style="margin:8px 0 0">«${esc(custom.description || custom.prompt)}»</p>` : ''}
    </div>`;
  }

  // ---------- AI ----------
  const ai = { hasKey: false, busy: false, msg: '', err: false, draft: '', editKey: false };
  ctx.client.request('ai.status').then((r) => { ai.hasKey = r.hasKey; render(); });
  function aiState(patch) { Object.assign(ai, patch); render(); }

  const gen = (data) => Promise.race([ctx.client.request('ai.generate', data),
    new Promise((res) => setTimeout(() => res({ ok: false, error: 'Fikk ikke svar i tide. Sjekk internett og prøv igjen.' }), 240000))]);
  async function runAI(prompt, base) {
    let r = await gen({ prompt, base });
    for (let attempt = 0; ; attempt++) {
      if (!r.ok) throw new Error(r.error);
      const pal = (PALETTES[r.shader.palette] || PALETTES.nordlys).colors;
      const v = validateShader(r.shader.code, pal);
      if (v.ok) return { ...r.shader, dark: v.brightness !== undefined && v.brightness < 0.003 };
      if (attempt >= 2) throw new Error('Claude klarte ikke å lage en gyldig shader. Prøv å beskrive det litt annerledes.');
      aiState({ msg: 'Retter en feil i shaderen…' });
      r = await gen({ prompt, base: r.shader, error: v.error });
    }
  }

  async function aiAction(kind) {
    const s = surface(); if (!s) return;
    if (kind === 'saveKey') {
      const key = root.querySelector('#aiKey').value.trim();
      if (!key) return;
      await ctx.client.request('ai.setKey', { key });
      return aiState({ hasKey: true, editKey: false, msg: 'Nøkkel lagret', err: false });
    }
    if (kind === 'editKey') return aiState({ editKey: true });
    if (kind === 'cancelKey') return aiState({ editKey: false });
    const custom = (ctx.project.customShaders || []).find((x) => x.id === s.content.shader);
    if (kind === 'delete') {
      if (custom && confirm(`Slette AI-generatoren «${custom.name}»?`)) ctx.act({ type: 'shader.remove', id: custom.id });
      return;
    }
    const prompt = (root.querySelector('#aiPrompt')?.value || '').trim();
    if (!prompt) { aiState({ msg: 'Skriv en beskrivelse først.', err: true }); return; }
    aiState({ draft: prompt, busy: true, err: false, msg: kind === 'refine' ? `Claude justerer «${custom.name}»… (ca. 20–60 s)` : 'Claude lager generatoren… (ca. 20–60 s)' });
    try {
      const sh = await runAI(prompt, kind === 'refine' ? custom : undefined);
      if (kind === 'refine') {
        ctx.act({ type: 'shader.update', id: custom.id, patch: { code: sh.code, description: sh.description, prompt: `${custom.prompt} → ${prompt}` } });
      } else {
        const id = 'ai_' + uid();
        ctx.act({ type: 'shader.add', shader: { id, name: sh.name.slice(0, 28), prompt, description: sh.description, code: sh.code, palette: sh.palette } });
        ctx.act({ type: 'surface.update', sid: s.id, patch: { content: { kind: 'shader', shader: id, palette: sh.palette } } });
      }
      aiState({ busy: false, draft: '', err: false, msg: sh.dark ? 'Ferdig – men bildet ser veldig mørkt ut. Prøv å skru opp Intensitet, eller juster.' : `Ferdig: «${sh.name}»` });
    } catch (e) {
      aiState({ busy: false, err: true, msg: e.message });
    }
  }

  function thumb(m) {
    const src = '/media/' + encodeURIComponent(m.file);
    return m.type === 'video' ? `<img src="/api/poster?file=${encodeURIComponent(m.file)}" loading="lazy">` : `<img src="${src}" loading="lazy">`;
  }

  function sync(s) {
    if (!s) return;
    root.querySelectorAll('[data-b]').forEach((el) => {
      const obj = el.dataset.mask ? s.masks.find((m) => m.id === el.dataset.mask) : s;
      if (!obj) return;
      const v = get(obj, el.dataset.b);
      if (el.hasAttribute('data-choice')) {
        el.querySelectorAll('[data-val]').forEach((b) => b.classList.toggle('on', b.dataset.val === String(v)));
        return;
      }
      if (el === document.activeElement && el.type !== 'checkbox') return;
      if (el.type === 'checkbox') el.checked = v !== false && !!v;
      else if (el.type === 'range') { if (el.matches(':active')) return; el.value = v ?? 0; fill(el); }
      else el.value = v ?? '';
      if (el.type === 'color') el.nextElementSibling.textContent = v;
    });
  }

  function fill(el) {
    const p = ((el.value - el.min) / (el.max - el.min)) * 100;
    el.style.setProperty('--p', p + '%');
    const val = el.parentElement.querySelector('.val');
    if (val) val.textContent = el.dataset.fmt === 'x' ? (+el.value).toFixed(2) + '×' : Math.round(p) + '%';
  }

  function patch(path, v, mask) {
    const s = surface(); if (!s) return;
    if (mask) ctx.act({ type: 'mask.update', sid: s.id, mask, patch: build(path, v), coalesce: `${s.id}:${mask}:${path}` });
    else ctx.act({ type: 'surface.update', sid: s.id, patch: build(path, v), coalesce: `${s.id}:${path}` });
  }

  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.mesh) return;
    if (!el.dataset.b) return;
    let v = el.type === 'checkbox' ? el.checked : el.type === 'range' || el.type === 'number' ? parseFloat(el.value) : el.value;
    if (el.type === 'range') fill(el);
    if (el.type === 'color') el.nextElementSibling.textContent = v;
    patch(el.dataset.b, v, el.dataset.mask);
  });
  root.addEventListener('change', (e) => {
    const el = e.target, s = surface();
    if (el.dataset.mesh && s) {
      const cols = el.dataset.mesh === 'cols' ? +el.value : s.mesh.cols, rows = el.dataset.mesh === 'rows' ? +el.value : s.mesh.rows;
      ctx.act({ type: 'mesh.resize', sid: s.id, cols, rows });
    }
  });
  root.addEventListener('input', (e) => { if (e.target.id === 'aiPrompt') ai.draft = e.target.value; });
  root.addEventListener('keydown', (e) => { if (e.target.id === 'aiPrompt' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) aiAction('new'); });
  root.addEventListener('click', (e) => {
    const s = surface(); if (!s) return;
    const aiBtn = e.target.closest('[data-ai]');
    if (aiBtn) { aiAction(aiBtn.dataset.ai); return; }
    const choice = e.target.closest('[data-choice] [data-val]');
    if (choice) {
      const grp = choice.closest('[data-choice]');
      let v = choice.dataset.val;
      if (grp.dataset.b === 'content.kind' && v === 'text' && s.content.text == null) {
        const miss = Object.fromEntries(Object.entries(TEXT_DEFAULTS).filter(([k]) => s.content[k] == null));
        ctx.act({ type: 'surface.update', sid: s.id, patch: { content: { ...miss, kind: 'text' } } });
        return;
      }
      if (grp.dataset.b === 'content.kind' && v === 'media' && !s.content.mediaId && ctx.project.media.length) {
        ctx.act({ type: 'surface.update', sid: s.id, patch: { content: { kind: 'media', mediaId: ctx.project.media.at(-1).id } } });
        return;
      }
      patch(grp.dataset.b, v, grp.dataset.mask);
      return;
    }
    const swc = e.target.closest('[data-color]');
    if (swc) return patch(swc.dataset.path || 'content.color', swc.dataset.color);
    const d = e.target.closest('[data-do]')?.dataset.do;
    if (d === 'duplicate') ctx.act({ type: 'surface.duplicate', sid: s.id });
    if (d === 'lock') ctx.act({ type: 'surface.update', sid: s.id, patch: { locked: !s.locked } });
    if (d === 'delete') ctx.confirmDelete(s);
    if (d === 'reset') ctx.act({ type: 'surface.resetGeometry', sid: s.id });
    if (d === 'toMesh') ctx.act({ type: 'surface.toMesh', sid: s.id });
    if (d === 'zoomPoint') ctx.stage.zoomToPoint();
    const ma = e.target.closest('[data-mask-add]')?.dataset.maskAdd;
    if (ma) ctx.act({ type: 'mask.add', sid: s.id, shape: ma });
    const me = e.target.closest('[data-mask-edit]')?.dataset.maskEdit;
    if (me) ctx.act({ type: 'select', sid: s.id, idx: 0, mask: ctx.live.selection.mask === me ? null : me });
    const md = e.target.closest('[data-mask-del]')?.dataset.maskDel;
    if (md) ctx.act({ type: 'mask.remove', sid: s.id, mask: md });
  });

  return { render, fill };
}
