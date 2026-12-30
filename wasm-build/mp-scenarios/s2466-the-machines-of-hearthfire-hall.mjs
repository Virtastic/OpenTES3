// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2466: THE MACHINES OF THE HEARTHFIRE HALL (Bamz-Amschend; PICTURES 13a, 13b, 13d), one page. For the eye and for the measure: it says that the pictures are there and nothing about how they look.
//   3693  looks (OT3-3693), high: a steam centurion, a furry fabricant and a hulking one, each from arm's length and a half, four pictures. Taken on the build before the mend and on the one with it, and laid side by side.
//         GOOD after it: the centurion shines like the wall behind it, the furry one does not glint. BAD: a mirror, rivets doubled. S2466_ONLY=3693.
//   3694  draws (OT3-3694), low: the hall with its fourteen, 20 s: draws and pictures a second from the page's own numbers, and how many are alive. A MEASUREMENT: only with MEASURE_ON=1 and S2466_ONLY=3694, in a run of its own:
//         the machines fight each other as soon as somebody comes in, and the server remembers the dead.
// THEY DO NOT HOLD STILL: centurions and fabricants go for each other and for the player from the first second. So everything is made ready in Arrille's shop, the way in is a jump, and the camera follows whom it photographs.
// NOT JUDGED: whoever is wanted is dead, not there or farther than 600 units in fewer than two of the four pictures; the player died.
// NOT CHECKED: whether a pillar or a wall stands between, for only the distance is known. Look at the four pictures before two builds are laid side by side.
// No lamp in the hand: the hall is dark, and it has to be the same dark on both builds. LOOK: harness-out/s2466/<renderer>-<tier>/<part>.html.
// SEAMS (logged): PositionCell, more health, snapto:, face:. RETAIL DATA with Tribunal + managed peer + TEST_HOOKS. About 5 minutes a part, a guess. Unrun at commit time. Pinned by server/test/s2466plan.test.ts.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { filmSheet } from '../film.mjs';
import { GUI_CELL } from '../webgpu-accept.mjs';
import { poseOf, snapTo } from './_dayone.mjs';
import { measuring } from './_measure.mjs';
import { Unjudged, runParts } from './_parts.mjs';
import { rowOf } from './_phase.mjs';
import { RENDERER, RULES, flat, look, players } from './_shore.mjs';
import { TRIBUNAL, jump } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 26 * 60_000;
export const windowSize = '1920,1080';
export const serverRules = RULES;
/** A dark hall. */
export const allowFlatPictures = 'the walls of the hall are dark';
export const CLAIMS = { 3693: 'a steam centurion and two fabricants are photographed close by', 3694: 'the draws of a hall full of machines are counted' };
export const NEEDS = {};
export const ORDER = [3693], EXTRA = [3694];
export const LIMIT_MS = { 3693: 12 * 60_000, 3694: 12 * 60_000 };
export const LOOKS = { 3693: [[], [], /player\.death/], 3694: [[], [], /player\.death/] };
export const HALL = 'Bamz-Amschend, Hearthfire Hall', DOOR = { x: 5312, y: 2136, z: 12368 }, MIDDLE = { x: 5850, y: 4100, z: 12330 };
/** Who is photographed, where they stand in the file, how high the camera aims, and what to look for. */
export const WHO = [
  { rec: 'centurion_steam_c_l', at: { x: 6411, y: 2861, z: 12305 }, up: 90, look: 'After the mend it shines like the wall; before it, it is dull like clay. A mirror, or rivets doubled, is bad.' },
  { rec: 'fabricant_verminous_c', at: { x: 6552, y: 3892, z: 12295 }, up: 45, look: 'Fur without shine. Before the mend it glints like metal.' },
  { rec: 'fabricant_hulking_c', at: { x: 5479, y: 4932, z: 12303 }, up: 90, look: 'No shine, before and after.' },
];
export const NEAR = 170, FAR = 600, TAKES = 4, SECONDS = 20;
const TIER = { 3693: 'high', 3694: 'low' };

/** The nearer side of `at` as seen from the middle of the hall, NEAR units off: there is floor between them. */
export function before(at) {
  const d = Math.hypot(MIDDLE.x - at.x, MIDDLE.y - at.y) || 1;
  return { x: at.x + (MIDDLE.x - at.x) / d * NEAR, y: at.y + (MIDDLE.y - at.y) / d * NEAR, z: at.z + 20 };
}
/** Whoever was in fewer than two pictures is not told. `takes` = [distance or null]. */
export const missing = (takes) => takes.filter((d) => d !== null && d <= FAR).length < 2;

async function inside(ctx, P, n) {
  if (!TRIBUNAL) throw new Unjudged('no Tribunal.esm');
  const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2466', `${RENDERER}-${TIER[n]}`);
  mkdirSync(out, { recursive: true });
  const [c] = await players(ctx, P, `s66m${n}`, ['a'], { tier: TIER[n], steps: 5, cell: GUI_CELL });
  await P.setup('into the hall', async () => { await c.cmd(`sethp:${c.top}`); await jump(ctx, c, 'arrille', HALL, DOOR, 'the ruins under Mournhold are s1741\'s'); });
  return { c, out };
}
const alive = async (c) => { if (String(await c.eval('window.omw.state.cell||""')).toLowerCase() !== HALL.toLowerCase()) throw new Unjudged(`${c.name} is no longer in the hall: dead, most likely`); };

async function looks(ctx, P) {
  const { c, out } = await inside(ctx, P, 3693), sheet = [], none = [];
  for (const W of WHO) {
    const takes = [], frames = [];
    await P.setup(`before ${W.rec}`, () => snapTo(ctx, c, before(W.at), { within: 120, what: W.rec }));
    for (let i = 0; i < TAKES; i++) {
      await c.cmd(`sethp:${c.top}`);
      const r = await rowOf(c, W.rec), me = await poseOf(c), d = r && !r.dead ? flat(r, me) : null;
      if (d !== null) await look(c, r, W.up);
      await ctx.sleep(700);
      const file = `${W.rec}-${i + 1}.png`;
      await c.screenshot(join(out, file));
      frames.push({ file, ms: i });
      takes.push(d);
    }
    await alive(c);
    ctx.log(`   ${W.rec}: ${takes.map((d) => (d === null ? 'dead or gone' : `${Math.round(d)} units`)).join(', ')}`);
    if (missing(takes)) none.push(W.rec);
    sheet.push({ name: W.rec, what: `${RENDERER}, ${TIER[3693]}`, look: W.look, frames });
    writeFileSync(join(out, '3693.html'), filmSheet(`s2466: ${CLAIMS[3693]}`, sheet));
  }
  if (none.length) throw new Unjudged(`not close by in two pictures: ${none.join(', ')}`);
}

/** Pictures a second and the mean of the page's own counters. */
const COUNT = `(async function(){var n=0,d=[],g=[],t0=performance.now(),end=t0+${SECONDS * 1000};
  var t=setInterval(function(){var p=globalThis.__omwWgpuPerf||window.__omwGlPerf||{};if(typeof p.draws==='number')d.push(p.draws);if(typeof p.gpuMs==='number')g.push(p.gpuMs);},1000);
  await new Promise(function(done){requestAnimationFrame(function k(now){n++;if(now<end)requestAnimationFrame(k);else done();});});
  clearInterval(t);var m=function(a){return a.length?a.reduce(function(x,y){return x+y;},0)/a.length:null;};
  return JSON.stringify({fps:n*1000/(performance.now()-t0),draws:m(d.slice(5)),gpuMs:m(g.slice(5))});})()`;
async function draws(ctx, P) {
  if (!measuring()) throw new Unjudged('a measurement: only with MEASURE_ON=1');
  const { c, out } = await inside(ctx, P, 3694);
  const count = async () => { const p = JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"')), kinds = Object.entries(p).filter(([k]) => /centurion|fabricant/.test(k)); return `${kinds.filter(([, r]) => !r.dead).length} of ${kinds.length} kinds have somebody alive, ${await c.eval('Number(window.omw.state.puppetedActors||0)')} bodies are drawn`; };
  await c.cmd(`sethp:${c.top}`);
  await look(c, MIDDLE, 60);
  await ctx.sleep(1_000);
  const first = await count(), r = JSON.parse(await c.evalAsync(COUNT));
  await c.screenshot(join(out, '3694.png'));
  await alive(c);
  if (r.draws === null) throw new Unjudged('the page counts no draws');
  ctx.log(`   MEASURED (${RENDERER}, ${TIER[3694]}): ${Math.round(r.draws)} draws, ${r.fps.toFixed(1)} pictures a second, the card ${r.gpuMs === null ? '-' : r.gpuMs.toFixed(2)} ms; at the beginning ${first}, at the end ${await count()}. Reckoned from the files: 486 draws for all fourteen`);
}

export const PARTS = { 3693: looks, 3694: draws };
export default (ctx) => runParts(ctx, GUI_CELL, { id: 's2466', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2466_ONLY);
