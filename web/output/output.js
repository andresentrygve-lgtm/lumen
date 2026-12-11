// Lumen – prosjektorutgang. Ingen UI – bare bildet.
import { Renderer } from '/web/common/renderer.js';
import { connect } from '/web/common/client.js';

const canvas = document.getElementById('c');
const r = new Renderer(canvas, { isOutput: true, onStats: (fps) => { client.raw({ type: 'stats', fps }); adapt(fps); } });

// Adaptiv kvalitet: senk oppløsningen på generatorene hvis bildefrekvensen faller, øk igjen når det er luft.
const target = () => Math.min(60, Math.round((window.screen?.refreshRate || 60)));
let low = 0, high = 0;
function adapt(fps) {
  if (fps < target() * 0.9) { low++; high = 0; } else if (fps >= target() - 2) { high++; low = 0; }
  if (low >= 2 && r.quality > 0.35) { r.quality = Math.max(0.35, r.quality * 0.8); low = 0; }
  if (high >= 8 && r.quality < 1) { r.quality = Math.min(1, r.quality * 1.15); high = 0; }
}
const client = connect({ role: 'output', onState: (m) => { r.setState(m.project, m.live); audio.configure(m.project.audio); } });
r.start();
window.__lumen = r; // for feilsøking i utviklerverktøy

// ---------- Lydreaktivitet (mikrofon / linje inn) ----------
const audio = {
  cfg: null, ctx: null, an: null, stream: null, buf: null, level: 0, avg: 0, beat: 0, lastBeat: 0,
  async configure(cfg) {
    const key = JSON.stringify({ e: cfg.enabled, d: cfg.deviceId });
    this.gain = cfg.gain ?? 1;
    if (key === this.key) return; this.key = key;
    this.stop();
    if (!cfg.enabled) return;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: cfg.deviceId ? { exact: cfg.deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      this.ctx = new AudioContext();
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.an = this.ctx.createAnalyser(); this.an.fftSize = 1024; this.an.smoothingTimeConstant = 0.3;
      src.connect(this.an);
      this.buf = new Float32Array(this.an.fftSize);
      this.freq = new Uint8Array(this.an.frequencyBinCount);
    } catch (e) { console.warn('Lyd utilgjengelig', e); }
  },
  stop() { this.stream?.getTracks().forEach((t) => t.stop()); this.ctx?.close(); this.ctx = this.an = this.stream = null; this.level = this.beat = 0; },
  tick() {
    if (!this.an) { r.setAudio(0, 0); return; }
    this.an.getFloatTimeDomainData(this.buf);
    let sum = 0; for (const x of this.buf) sum += x * x;
    const rms = Math.min(1, Math.sqrt(sum / this.buf.length) * 4 * this.gain);
    this.level += (rms - this.level) * (rms > this.level ? 0.5 : 0.08);
    // Beat: energi i bassen mot glidende snitt
    this.an.getByteFrequencyData(this.freq);
    let bass = 0; for (let i = 1; i < 12; i++) bass += this.freq[i]; bass /= 11 * 255;
    this.avg += (bass - this.avg) * 0.05;
    const now = performance.now();
    if (bass > this.avg * 1.35 && bass > 0.25 && now - this.lastBeat > 180) { this.beat = 1; this.lastBeat = now; }
    this.beat *= 0.9;
    r.setAudio(this.level, this.beat);
  },
};
let meterT = 0;
(function audioLoop(t) {
  audio.tick();
  if (t - meterT > 60 && audio.an) { meterT = t; client.raw({ type: 'meter', level: audio.level, beat: audio.beat }); }
  requestAnimationFrame(audioLoop);
})(0);

// Dobbeltklikk = fullskjerm (når kjørt i vanlig nettleser)
window.addEventListener('dblclick', () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); });
