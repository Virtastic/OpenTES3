// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The plan of s2009: the before/after pictures of the outdoor looks (OT3-1065, play/index.html
// omwOutdoorLooks). Each look has its page switch, the settings.cfg line the switch writes, and the scenes
// that show it: an absolute camera pose (world x, y; the snap finds z), degrees (yaw 0 = north, 90 = east;
// pitch > 0 looks down), a game hour and a weather. Two boots a look, `before` (?switch=0) and `after`
// (?switch=1), everything else as the page ships it. The poses come from the retail LAND, CELL and LTEX
// records. server/test/outdoorplan.test.ts pins the plan and that every switch really writes its line.
// The first two wait for the maintainer's yes and are off by default: they stand first.
import { SPOTS, VIEWS, WEATHER } from './look-ab.mjs';

const BC = 'Bitter Coast Region', AI = 'Ascadian Isles Region', GL = 'Grazelands Region', WG = 'West Gash Region', ASH = 'Ashlands Region', MM = 'Molag Mar Region';
export const SPAWN = { ...SPOTS.spawn, yaw: 0, pitch: 0 };
const from = (view) => ({ ...SPOTS[VIEWS[view].spot], yaw: VIEWS[view].yaw, pitch: VIEWS[view].pitch });
// The point south-west of Seyda Neen's docks with open sea to the horizon (cell -2,-10), and the bank east of it.
const POINT = { x: -14432, y: -76824, z: 400 }, BANK = { x: -9568, y: -76312, z: 400 }, BEACH = { x: -21088, y: -75800, z: 400 };

export const LOOKS = {
  seastate: {
    ticket: 'OT3-2066', decides: true, line: { mid: 'web sea state = 2', high: 'web sea state = 2', low: 'web sea state = 1' }, off: 'web sea state = 0',
    what: 'the open sea follows the wind (flat water in fog, taller and faster waves in a storm) and keeps its waves in the distance',
    scenes: [
      { name: 'sea-storm', ...POINT, yaw: 210, pitch: 5, hour: 12, weather: 'thunder', region: BC, frames: 3, what: 'Seyda Neen, the point past the docks: open sea in a thunderstorm; three frames 0.7 s apart' },
      { name: 'sea-ashwind', ...POINT, yaw: 210, pitch: 12, hour: 12, weather: 'ash', region: BC, frames: 3, what: 'the same place looking a little down, in the wind of an ash storm (the strongest sea)' },
      { name: 'sea-clear', ...POINT, yaw: 210, pitch: 5, hour: 12, weather: 'clear', region: BC, what: 'the same place at noon under a clear sky: near today\'s sea close by, waves kept further out' },
      { name: 'sea-far', ...from('hill-coast'), hour: 12, weather: 'clear', region: AI, what: 'from the hill north-east of Seyda Neen over the coast: the far sea' },
      { name: 'sea-fog', ...POINT, yaw: 210, pitch: 5, hour: 12, weather: 'foggy', region: BC, what: 'the same place in fog, no wind: the flattest sea' },
    ],
  },
  grasstint: {
    ticket: 'OT3-2070', decides: true, base: '&grass=1', line: 'web ground tint = true',
    what: 'grass as dark as the ground it stands on (both pictures have ?grass=1; grass itself stays off by default)',
    scenes: [
      { name: 'grass-isles', x: -9088, y: -43648, z: 2000, yaw: 120, pitch: 8, hour: 12, weather: 'clear', region: AI, what: 'Ascadian Isles, cell -2,-6: grass across bright and dark ground' },
      { name: 'grass-isles-hill', x: 23936, y: -31104, z: 3000, yaw: 240, pitch: 8, hour: 12, weather: 'clear', region: AI, what: 'Ascadian Isles, cell 2,-4, the darkest grassland there' },
      { name: 'grass-grazelands', x: 100224, y: 71808, z: 3000, yaw: 60, pitch: 8, hour: 12, weather: 'clear', region: GL, what: 'Grazelands, cell 12,8' },
      { name: 'grass-grazelands-dusk', x: 100224, y: 71808, z: 3000, yaw: 60, pitch: 8, hour: 18, weather: 'clear', region: GL, what: 'the same place at 18:00' },
    ],
  },
  wind: {
    ticket: 'OT3-1253', decides: true, line: 'web wind sway = true', what: 'trees, shrubs, reeds and flowers bend in the wind of the weather (it moves: three frames 0.7 s apart; before, they are alike)',
    scenes: [
      { name: 'wind-isles-storm', ...from('isles-paddy'), hour: 12, weather: 'thunder', region: AI, frames: 3, what: 'the Ascadian Isles saltrice paddy in a thunderstorm' },
      { name: 'wind-trees-storm', ...from('isles-trees'), hour: 12, weather: 'thunder', region: AI, frames: 3, what: 'up the hillside there: the tree crowns' },
      { name: 'wind-isles-clear', ...from('isles-paddy'), hour: 12, weather: 'clear', region: AI, frames: 3, what: 'the paddy under a clear sky: a light breeze' },
      { name: 'wind-coast-clear', ...from('bc-ferns'), hour: 12, weather: 'clear', region: BC, frames: 3, what: 'the Bitter Coast ferns and trees under a clear sky' },
      { name: 'wind-fog', ...from('bc-ferns'), hour: 12, weather: 'foggy', region: BC, frames: 2, what: 'the same place in fog: no wind, nothing moves' },
    ],
  },
  shore: {
    ticket: 'OT3-2067', line: 'web shore tint = true', what: 'shallow water turns light and sandy and the waterline is soft',
    scenes: [
      { name: 'shore-point', ...POINT, yaw: 240, pitch: 24, hour: 12, weather: 'clear', region: BC, what: 'Seyda Neen, the point past the docks: down at the waterline' },
      { name: 'shore-bank', ...BANK, yaw: 210, pitch: 16, hour: 12, weather: 'clear', region: BC, what: 'the bank east of the docks, a long shallow shelf' },
      { name: 'shore-bay', ...from('bay'), hour: 12, weather: 'clear', region: BC, what: 'from the Seyda Neen street south onto the bay' },
      { name: 'shore-dusk', ...BEACH, yaw: 180, pitch: 14, hour: 18, weather: 'clear', region: BC, what: 'the beach west of Seyda Neen (cell -3,-10) at 18:00: the tint must not glow' },
    ],
  },
  stars: {
    ticket: 'OT3-2068', line: 'web star field = true', what: 'many small stars and a faint Milky Way on clear nights',
    scenes: [
      { name: 'stars-way', ...SPAWN, yaw: -142.6, pitch: -36, hour: 0, weather: 'clear', region: BC, sky: true, what: 'Seyda Neen at midnight, up along the Milky Way' },
      { name: 'stars-sea', ...POINT, yaw: 210, pitch: -14, hour: 0, weather: 'clear', region: BC, sky: true, what: 'over the sea at midnight: stars down to the horizon' },
      { name: 'stars-dusk', ...POINT, yaw: 210, pitch: -14, hour: 20.5, weather: 'clear', region: BC, sky: true, what: 'the same at 20:30, as they come out' },
      { name: 'stars-cloudy', ...SPAWN, yaw: -142.6, pitch: -36, hour: 0, weather: 'overcast', region: BC, sky: true, what: 'midnight under an overcast sky: no stars, in both' },
    ],
  },
  distland: {
    ticket: 'OT3-2065', line: 'composite map resolution = 1024', off: 'composite map resolution = 512', what: 'sharper distant ground, distant hills with more shape, small distant objects kept longer (high tier)',
    scenes: [
      { name: 'far-isles', ...from('hill-isles'), hour: 12, weather: 'clear', region: AI, what: 'from the hill near Seyda Neen, east over the Ascadian Isles' },
      { name: 'far-coast', ...from('hill-coast'), hour: 12, weather: 'clear', region: AI, what: 'from the hill, south-west over Seyda Neen and the Bitter Coast' },
      { name: 'far-ash', ...from('ash-vista'), hour: 12, weather: 'clear', region: ASH, what: 'from the slope of Red Mountain west over the Ashlands' },
      { name: 'far-street', ...from('inland'), hour: 12, weather: 'clear', region: BC, what: 'from the Seyda Neen street inland to the horizon' },
    ],
  },
  ownstage: {
    ticket: 'OT3-2064', line: 'object paging script state = true', what: 'a stronghold or Raven Rock is seen from afar only as far as this character has built it (a new character: bare ground, not every stage at once)',
    scenes: [
      { name: 'stage-odai', x: -24295, y: -36772, z: 1700, yaw: 269, pitch: -4, hour: 12, weather: 'clear', region: AI, what: 'from the Ascadian Isles (cell -3,-5) west to the Odai Plateau, 11,300 units: the Hlaalu stronghold no one has built' },
      { name: 'stage-balisra', x: -24241, y: 78992, z: 5700, yaw: 272, pitch: 15, hour: 12, weather: 'clear', region: ASH, what: 'from the hill east of Bal Isra (cell -3,9), 11,300 units: the Redoran stronghold' },
      { name: 'stage-uvirith', x: 85302, y: -707, z: 1100, yaw: 13, pitch: -8, hour: 12, weather: 'clear', region: MM, what: "from the south of Uvirith's Grave (cell 10,-1), 11,000 units: the Telvanni tower" },
    ],
  },
};
export const REGIONS = [BC, AI, GL, WG, ASH, MM];

/** The boots of a run: [{ look, side: 'before' | 'after', tier, query, line, wants, groups: [{ hour, weather, scenes }] }], in LOOKS' order. */
export function outdoorPlan({ looks = [], tiers = ['high'] } = {}) {
  for (const l of looks) if (!LOOKS[l]) throw new Error(`unknown look "${l}" (${Object.keys(LOOKS).join(', ')})`);
  for (const t of tiers) if (!/^(low|mid|high)$/.test(t)) throw new Error(`unknown tier "${t}"`);
  const boots = [];
  for (const [look, l] of Object.entries(LOOKS)) {
    if (looks.length && !looks.includes(look)) continue;
    const groups = [];
    for (const s of l.scenes) {
      if (!(s.weather in WEATHER)) throw new Error(`${s.name}: unknown weather ${s.weather}`);
      let g = groups.find((x) => x.hour === s.hour && x.weather === s.weather);
      if (!g) groups.push(g = { hour: s.hour, weather: s.weather, scenes: [] });
      g.scenes.push(s);
    }
    for (const tier of tiers) for (const side of ['before', 'after']) {
      boots.push({ look, side, tier, line: typeof l.line === 'string' ? l.line : l.line[tier], wants: side === 'after',
        query: `&tier=${tier}${l.base ?? ''}&${look}=${side === 'after' ? 1 : 0}`, groups });
    }
  }
  return boots;
}

/** Minutes a plan may take: a boot, then per group the rest and the weather, then per scene the way there and the shot. */
export const outdoorMinutes = (boots) => Math.ceil(boots.reduce((t, b) => t + 7 + b.groups.reduce((u, g) => u + 3.5 + g.scenes.length * 3, 0), 10));
export const shotName = (b, scene, frame = 0) => `${b.look}-${b.tier}-${scene.name}-${b.side}${frame ? `-f${frame + 1}` : ''}.png`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** The page for the maintainer: a row a scene, before beside after, the difference, the cost. */
export function outdoorSheet(rows, renderer) {
  const img = (f) => (f ? `<a href="${esc(f)}"><img src="${esc(f)}" alt="${esc(f)}"></a>` : '-');
  let last = '';
  const body = rows.map((r) => {
    const head = r.look === last ? '' : `<tr><th colspan="4" class="h">${esc(r.look)} (${esc(r.ticket)})${r.decides ? ': off until you say yes' : ''}<div class="w">${esc(r.lookWhat)}</div></th></tr>`;
    last = r.look;
    const cost = (s) => (s ? `${s.p50} ms a frame${s.draws ? `, ${s.draws} draws` : ''}` : 'no measure');
    return `${head}<tr><th>${esc(r.scene)} (${esc(r.tier)})<div class="w">${esc(r.what)}</div><div class="w">${esc(r.hour)}:00, ${esc(r.weather)}. Before ${cost(r.before)}; after ${cost(r.after)}.${r.problem ? ` <b>${esc(r.problem)}</b>` : ''}</div></th>`
      + `<td>${img(r.before?.file)}</td><td>${img(r.after?.file)}</td><td>${img(r.diff)}</td></tr>`;
  }).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>Outdoor looks, before and after</title>
<style>:root{color-scheme:light dark}body{font:14px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}
table{border-collapse:collapse}th,td{border:1px solid #8884;padding:6px;vertical-align:top}th{text-align:left;width:16em}
.h{font-size:18px;background:#8882}.w{font-weight:normal;font-size:13px;opacity:.85;margin:4px 0}img{width:480px;max-width:28vw;height:auto;display:block}</style>
<h1>Outdoor looks, before and after (${esc(renderer)})</h1>
<table><tr><th>scene</th><th>before</th><th>after</th><th>what changed (heat map)</th></tr>
${body}
</table>
`;
}
