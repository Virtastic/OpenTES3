// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-3706: the pictures of Mournhold's squares without and with the original's own fog (s2469); pinned by server/test/cityfog3706.test.ts.
// The places are doors of the game, from Tribunal.esm (docs/graphics-overhaul/mournhold-shots.md); no view was looked at before the first run.
export const REGION = 'Mournhold Region', NEAR_BY = 'ex_mh_pavillion_gate_02', LINE = 'web original city fog = true', FRAMES = 2;
/** `far`: where the picture ends without the switch (the far plane in effect, units): at the view distance in clear weather (8192 on low, more above),
 *  just past the fog in the others (2756 and 3929). Clouds and people alone make two pictures differ, so this tells whether the switch works. */
export const WEATHERS = [{ name: 'clear', far: [8100, 1e6] }, { name: 'ash', far: [2700, 2800] }, { name: 'foggy', far: [3880, 3980] }];
/** With the switch it ends just past the original's fog, at 7987, in every weather. */
export const FAR_ON = [7960, 8020];
export const farWrong = (weather, on, far) => {
  const [lo, hi] = on ? FAR_ON : WEATHERS.find((w) => w.name === weather).far;
  return Number.isFinite(far) && far >= lo && far <= hi ? null : `the picture ends at ${far ?? 'an unknown distance'}, not between ${lo} and ${hi}: ${on ? "the original's fog is not there" : 'this is not the fog of today'}`;
};
export const VIEWS = [
  { name: 'godsreach', cell: 'Mournhold, Godsreach', x: -2504, y: -232, z: 160, yaw: 76, pitch: 3, what: 'the long street, gate to gate 71 m: in clear weather the far houses are pale and the street is longer' },
  { name: 'plaza', cell: 'Mournhold, Plaza Brindisi Dorom', x: 0, y: 3178, z: 265, yaw: 180, pitch: 3, what: 'from the gate over the plaza, the statue 46 m ahead: in the ash storm it was gone and is a shape now' },
  { name: 'temple', cell: 'Mournhold, Temple Courtyard', x: 0, y: -4704, z: 220, yaw: 0, pitch: -3, what: 'the park, the temple 44 m ahead and trees far off: is it still a storm in the ash' },
];
export const START = VIEWS[0].cell;
export const queryOf = (tier, on) => `&tier=${tier}&cityfog=${on ? 1 : 0}`;
export const shotName = (tier, view, weather, on, i = 0) => `${tier}-${view}-${weather}-${on ? 'on' : 'off'}${i ? `-${i + 1}` : ''}.png`;
export const sheet = (rows, renderer) => `<!doctype html><meta charset="utf-8"><title>Mournhold's fog</title><style>body{background:#222;color:#ddd;font:14px sans-serif}img{width:48vw}</style>
<h1>Mournhold's squares (OT3-3706, ?cityfog=1), ${renderer}, noon: left as it is, right with the original's fog</h1>
${rows.map((r) => `<h2>${r.view}, ${r.weather}, ${r.tier}: ${r.differs === null ? 'no pair' : `${(100 * r.differs).toFixed(1)}% of the pixels differ`}</h2><p>${VIEWS.find((v) => v.name === r.view).what}</p>
<img src="${shotName(r.tier, r.view, r.weather, false)}"> <img src="${shotName(r.tier, r.view, r.weather, true)}">`).join('\n')}\n`;
