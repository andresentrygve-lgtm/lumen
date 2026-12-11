// Lumen – ferdige maler. Bygges med reduceren slik at de alltid følger gjeldende modell.
import { reduce, defaultProject } from './model.js';

const sh = (shader, palette, params = {}, audio = 0) => ({ kind: 'shader', shader, palette, params: { speed: 0.4, scale: 0.5, intensity: 0.75, ...params }, audio });
const off = { visible: false };

export function christmasTemplate() {
  const p = defaultProject();
  p.name = 'Julekonsert';
  p.defaultFade = 4;
  const add = (kind, name, points, content, at) => {
    const sid = reduce(p, { type: 'surface.add', kind, content, at });
    reduce(p, { type: 'surface.update', sid, patch: { name } });
    if (points) reduce(p, { type: 'points.set', sid, list: points.map((q, i) => [i, ...q]) });
    return sid;
  };
  const wall = add('quad', 'Bakvegg', [[0.04, 0.05], [0.96, 0.05], [0.96, 0.95], [0.04, 0.95]], sh('candles', 'stearinlys'));
  const cross = add('quad', 'Alterkors', [[0.42, 0.12], [0.58, 0.12], [0.58, 0.62], [0.42, 0.62]], sh('rays', 'gull', { intensity: 0.9 }));
  const mask = reduce(p, { type: 'mask.add', sid: cross, shape: 'cross' });
  reduce(p, { type: 'mask.update', sid: cross, mask, patch: { feather: 0.02 } });
  const win = add('mesh', 'Vindu', null, sh('stainedglass', 'julefarger'), [0.8, 0.42]);
  reduce(p, { type: 'surface.update', sid: win, patch: { visible: false } });

  // [navn, fade, {flate: innstilling}]
  const cues = [
    ['Før konserten', 3, { [wall]: sh('candles', 'stearinlys', { speed: 0.3, intensity: 0.6 }), [cross]: off, [win]: off }],
    ['Advent', 5, { [wall]: sh('stars', 'advent', { speed: 0.3 }), [cross]: sh('rays', 'gull', { intensity: 0.85 }), [win]: off }],
    ['O helga natt', 6, { [wall]: sh('stars', 'vinternatt', { speed: 0.25, intensity: 0.85 }), [cross]: sh('rays', 'gull', { intensity: 1, speed: 0.25 }), [win]: off }],
    ['Stille natt', 6, { [wall]: sh('snow', 'vinternatt', { speed: 0.3, scale: 0.55 }), [cross]: sh('pulse', 'is', { intensity: 0.55, speed: 0.2 }), [win]: off }],
    ['Deilig er jorden', 5, { [wall]: sh('aurora', 'grantre', { speed: 0.3 }), [cross]: sh('rays', 'gull'), [win]: sh('stainedglass', 'julefarger') }],
    ['Glade jul', 3, { [wall]: sh('fairylights', 'julefarger', { speed: 0.55 }, 0.6), [cross]: sh('pulse', 'julerod', { speed: 0.5 }, 0.7), [win]: sh('stainedglass', 'julefarger', { speed: 0.5 }) }],
    ['Etterspill', 8, { [wall]: sh('snow', 'is', { speed: 0.2, intensity: 0.5 }), [cross]: sh('rays', 'gull', { intensity: 0.5, speed: 0.15 }), [win]: off }],
  ];
  for (const [name, fade, set] of cues) {
    for (const s of p.surfaces) {
      const v = set[s.id];
      const patch = v.kind ? { visible: true, content: v } : { visible: false };
      reduce(p, { type: 'surface.update', sid: s.id, patch });
    }
    reduce(p, { type: 'cue.save', name, fade });
  }
  // start på første cue
  reduce(p, { type: 'cue.go', id: p.cues[0].id }, { fade: null, selection: {} });
  return p;
}
