// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-3771: the pictures of dark, coloured rooms without and with ?roomcolour=1 (s2482); pinned by server/test/roomcolour3771.test.ts.
// The places are points of the rooms' own path grids, chosen by drawings from the game's files; no view was looked at in the game before the first run.
export const LINE = 'web room colour = true';
/** `rec`: a thing that stands in the room and nowhere near it twice; the way to the next room and the camera go through it. `actors`: somebody is there; `foe`: and attacks, so it dies first. */
export const ROOMS = [
  { name: 'propylon', cell: 'Falasmaryon, Propylon Chamber', rec: 'active_port_beran', x: 303, y: 504, z: -440, yaw: 271, pitch: 2, what: 'a stronghold chamber with a faint yellow light: stone, and not green slime' },
  { name: 'azura', cell: 'Shrine of Azura', rec: 'active_dae_azura', x: 900, y: 5120, z: 10, yaw: 271, pitch: 2, what: 'the faint blue most caves and shrines have: next to no difference' },
  { name: 'udok', cell: 'Sotha Sil, Dome of Udok', rec: 'door_sotha_load', x: 3968, y: 3200, z: 12296, yaw: 0, pitch: 2, actors: true, foe: 'fabricant_verminous', what: "Sotha Sil's purple dome: it stays purple, and glows a little less (red 0.61 to 0.54 of the light): do not expect much" },
  { name: 'delirium', cell: 'Sotha Sil, Hall of Delirium', rec: 'door_sotha_load', x: -1411, y: 2470, z: 648, yaw: 180, pitch: 2, actors: true, foe: 'fabricant_verminous', what: 'the hall of the great gear hall, red brown: the same brown, next to no difference' },
  { name: 'maze', cell: 'Solstheim, Mortrag Glacier: Inner Ring', rec: 'bm_mazegate_02', x: -1087, y: -1541, z: -237, yaw: 76, pitch: 2, actors: true, foe: 'bm_werewolf_maze1', what: "Hircine's maze, blue as a lamp today: snow and stone by a faint blue light, and still light enough to play in" },
];
export const START = ROOMS[0].cell;
export const queryOf = (tier, on) => `&tier=${tier}&roomcolour=${on ? 1 : 0}`;
export const shotName = (tier, room, on) => `${tier}-${room}-${on ? 'on' : 'off'}.png`;

/** The mean of a picture (image-diff.mjs decodePng), and how blue it is against red. */
export function castOf({ width, height, data }) {
  const n = data.length / (width * height), sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += n) for (let k = 0; k < 3; k++) sum[k] += data[i + k];
  const [r, g, b] = sum.map((s) => s / (width * height));
  return { r, g, b, light: 0.2126 * r + 0.7152 * g + 0.0722 * b, blue: b / Math.max(r, 1) };
}
/** In the maze the blue against the red falls by a fifth and more by count (2.13 to 1.64), and the picture is as light as it was. Less than 8 % says the
 *  switch did nothing; a loss of light says the lift is broken. Elsewhere the numbers are only printed. */
export const mazeWrong = (off, on) => (on.blue > 0.92 * off.blue ? `the maze is as blue as before (blue against red ${off.blue.toFixed(2)} and ${on.blue.toFixed(2)})`
  : on.light < 0.8 * off.light ? `the maze got darker (${off.light.toFixed(0)} to ${on.light.toFixed(0)} of 255)` : null);
export const sheet = (rows, renderer) => `<!doctype html><meta charset="utf-8"><title>Dark rooms</title><style>body{background:#222;color:#ddd;font:14px sans-serif}img{width:48vw}</style>
<h1>Dark, coloured rooms (OT3-3771, ?roomcolour=1), ${renderer}: left as it is, right with the faint colour kept faint</h1>
${rows.map((r) => `<h2>${r.room}, ${r.tier}${r.off && r.on ? `: light ${r.off.light.toFixed(0)} and ${r.on.light.toFixed(0)} of 255, blue against red ${r.off.blue.toFixed(2)} and ${r.on.blue.toFixed(2)}` : ': no pair'}</h2><p>${ROOMS.find((v) => v.name === r.room).what}</p>
<img src="${shotName(r.tier, r.room, false)}"> <img src="${shotName(r.tier, r.room, true)}">`).join('\n')}\n`;
