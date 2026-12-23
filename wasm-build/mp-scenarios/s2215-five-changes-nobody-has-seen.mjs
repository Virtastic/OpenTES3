// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2215 (OT3-1065): PICTURES OF FIVE CHANGES NOBODY HAS SEEN, FOR THE EYE. All are in the noon build of 23 December 2026:
//   arms    OT3-2942              own arms and weapon no longer put a dark rim on a wall close by (mid, high)
//   sun     OT3-2699              the sun is back on the water of Mournhold's open places
//   clouds  OT3-1292              clouds near the horizon are no longer blurred
//   seabed  OT3-2556              the floor of the sea stays dry in rain (mid, high)
//   figure  OT3-2527 -1519 -2871  the figure in the inventory: armour does not mirror the hour's sky, no stairs for edges, and
//                                 with ?peoplecap=1 a torch in its hand does not burn it out
// Only the last has a switch of its own. The others stand beside a CONTROL (ROWS says which): the wall without the weapon and without
// the shading that made the rim, the seabed in clear weather, the figure at midnight, the clouds with the weakest filter the page can ask for.
// WebGPU, tier high, one client at a time, three boots, about 20 minutes (a guess).
//
// Judged: that every picture was taken, where it should be and in its weather, and is not empty. NOT judged: how it looks.
// Out, in wasm-build/harness-out/s2215/: index.html (written again after every boot: a run cut short keeps what it has), <boot>-<shot>.png.
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2215 ... bash ci/jenkins/run-harness.sh
//   S2215_BOOTS=now,mournhold: only these.   S2215_BOOTS=dive: under water alone (OT3-3301), 9:00, noon and rain, one boot; it plays only when it is named.
//    -e S2215_MINUTES=12: no boot is begun later than that.
// RETAIL DATA + managed peer + TEST_HOOKS. WRITTEN, NOT RUN (2026-12-23): server/test/s2215plan.test.ts has the plan.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RETAIL, ROOT } from './_phase.mjs';
import { measuring } from './_measure.mjs';
import { bootClient, comparePngs, errMsg, faultLines, shoot } from './_abrun.mjs';
import { closeWindows } from './_dayone.mjs';
import { forceWeather, pinHour, pinViewDistance, reachPose, settleScene, setupCamera, snapToSpot } from './_fixedpose.mjs';
import { awaitSky } from './_webgpuab.mjs';
import { SERVER_RULES, SPOTS, WEATHER, poseOf } from '../look-ab.mjs';
import { HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1920,1080';

const BC = 'Bitter Coast Region', WG = 'West Gash Region', MH = 'Mournhold Region';
const CUIRASS = ['steel_cuirass', 1], TORCH = ['torch', 17], SWORD = 'iron claymore'; // record, inventory slot
// outdoor-looks.mjs POINT and BANK: the point past the docks with open sea ahead, and the bank with a long shallow shelf.
const SEA = { x: -14432, y: -76824, z: 400, yaw: 210, pitch: -12 }, BANK = { x: -9568, y: -76312, z: 400, yaw: 210, pitch: 16 };
// Balmora, 41 units from the wall of a house (OT3-1185): the rim reached 72.
const WALL = poseOf('fp-wall-claymore'), START = SPOTS.spawn;
// OT3-3301: dive-floor lies in nearly clear water and shows only how light it is. Here the water is all swamp (share 1.00), the floor 208 units down, 1,435 from the dock.
const CREEK = { x: -8848, y: -72480, z: 0, yaw: 180, pitch: 10 };
// Plaza Brindisi Dorom: its water stands at 0 between the ring walk (46 up) and the middle. At 08:00 the sun is 21 degrees up in the east-south-east.
const POOL = { x: -1727, y: 621, z: 60, yaw: 105, pitch: 12 };

/** `wear`: on the body for the picture. `hold`: drawn in the right hand. `open`: the inventory. `wet`: wait until the ground has soaked. */
const SHOTS = {
  'figure-midnight': { open: true, wear: [CUIRASS] },
  'figure-noon': { open: true, wear: [CUIRASS] },
  'figure-torch': { open: true, wear: [CUIRASS, TORCH] },
  'wall-bare': { pose: WALL },
  'wall-weapon': { pose: WALL, hold: SWORD },
  clouds: { pose: SEA },
  'bank-clear': { pose: BANK },
  'dive-clear': { pose: poseOf('dive-floor'), dive: true },
  'bank-rain': { pose: BANK, wet: true },
  'dive-rain': { pose: poseOf('dive-floor'), dive: true, wet: true },
  'dive-nine': { pose: poseOf('dive-floor'), dive: true },
  'creek-clear': { pose: CREEK, dive: true },
  'creek-rain': { pose: CREEK, dive: true, wet: true },
  'pool-sun': { pose: POOL },
  'pool-away': { pose: { ...POOL, x: 1731, y: 684, yaw: 285 } },
};

/** One client each, in this order; the hour only goes on. `lines`: what the page must have written into settings.cfg. */
export const BOOTS = [
  { name: 'now', query: '&tier=high&wind=0&peoplecap=0', lines: ['anisotropy = 16'], rec: 'fargoth', regions: [BC, WG], groups: [
    { hour: 0, weather: 'clear', shots: ['figure-midnight'] },
    { hour: 12, weather: 'clear', shots: ['figure-noon', 'figure-torch', 'bank-clear', 'dive-clear', 'wall-bare', 'wall-weapon'] },
    { hour: 12, weather: 'cloudy', shots: ['clouds'] },
    { hour: 12, weather: 'rain', shots: ['bank-rain', 'dive-rain'] },
  ] },
  { name: 'mournhold', query: '&tier=high&wind=0', lines: [], rec: 'ex_mh_almalexia_statue', regions: [MH], startCell: 'Mournhold, Plaza Brindisi Dorom', groups: [
    { hour: 8, weather: 'clear', shots: ['pool-sun', 'pool-away'] },
  ] },
  { name: 'other', query: '&tier=high&wind=0&aniso=2&peoplecap=1&ssao=0', lines: ['anisotropy = 2', 'web people cap = true'], rec: 'fargoth', regions: [BC, WG], groups: [
    { hour: 12, weather: 'clear', shots: ['figure-torch', 'wall-bare', 'wall-weapon'] },
    { hour: 12, weather: 'cloudy', shots: ['clouds'] },
  ] },
  // OT3-3301: is the water of Seyda Neen rust-brown from below, and too dark at 9:00 and in rain? Only when asked for by name.
  { name: 'dive', asked: true, query: '&tier=high&wind=0&daycolour=0', /* the limits its pictures are held to were worked out without it */ lines: [], rec: 'fargoth', regions: [BC], groups: [
    { hour: 9, weather: 'clear', shots: ['dive-nine'] },
    { hour: 12, weather: 'clear', shots: ['creek-clear', 'dive-clear'] },
    { hour: 12, weather: 'rain', shots: ['creek-rain', 'dive-rain'] },
  ] },
];
export { SHOTS };

/** The page: one row a question, the pictures beside each other as [boot, shot, caption]. */
export const ROWS = [
  { change: 'arms', ticket: 'OT3-2942', good: 'the wall beside the blade and the hands is as light as without them', bad: 'a dark rim round the blade or the hands on the wall. The shadow of the weapon itself, sharp and to one side, is right',
    pictures: [['now', 'wall-bare', 'no weapon'], ['now', 'wall-weapon', 'as it is now'], ['other', 'wall-weapon', 'the control: without the shading that made the rim']] },
  { change: 'sun', ticket: 'OT3-2699', good: 'toward the sun the water glitters', bad: 'dull water without any glint, as in a cellar',
    pictures: [['mournhold', 'pool-sun', 'Mournhold at 08:00, toward the sun'], ['mournhold', 'pool-away', 'the other side of the pool, the sun behind']] },
  { change: 'clouds', ticket: 'OT3-1292', good: 'the clouds just above the sea have edges and shape', bad: 'a smear near the horizon; or clouds that flicker or show lines',
    pictures: [['now', 'clouds', 'as it is now'], ['other', 'clouds', 'the control: the weakest filter there is (the old picture was a little softer still; the clouds have drifted)']] },
  { change: 'seabed', ticket: 'OT3-2556', good: 'the floor is as light and as dull in rain as in clear weather, allowing for the darker day', bad: 'a floor that shines like wet stone, or is much darker',
    pictures: [['now', 'dive-clear', 'diving, clear'], ['now', 'dive-rain', 'diving, rain'], ['now', 'bank-clear', 'from the bank, clear'], ['now', 'bank-rain', 'from the bank, rain']] },
  { change: 'under water', ticket: 'OT3-3301', good: 'blue-green or olive water, and at 9:00 nearly as light as at noon', bad: 'rust-brown water; or 9:00 and rain so dark that the floor is lost',
    pictures: [['dive', 'creek-clear', 'swamp water by the docks, noon, clear: the colour'], ['dive', 'creek-rain', 'the same in rain'],
      ['dive', 'dive-clear', 'nearly clear water off the harbour, noon: the light'], ['dive', 'dive-nine', '9:00, clear'], ['dive', 'dive-rain', 'noon, rain']] },
  { change: 'figure', ticket: 'OT3-2527, OT3-1519', good: 'the breastplate is the same at midnight and at noon, and the outline is smooth', bad: 'brighter or bluer armour at noon; stairs along the shoulders',
    pictures: [['now', 'figure-midnight', 'midnight'], ['now', 'figure-noon', 'noon']] },
  { change: 'figure with a torch', ticket: 'OT3-2871 (off until the maintainer says yes)', good: 'with the switch the skin and the steel still show their texture', bad: 'white skin with it on as well; or the whole figure dark',
    pictures: [['now', 'figure-torch', 'as it is now'], ['other', 'figure-torch', 'with ?peoplecap=1']] },
];

export function planOf(env = process.env) {
  const only = (env.S2215_BOOTS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const n of only) if (!BOOTS.some((b) => b.name === n)) throw new Error(`S2215_BOOTS: ${n} is none of ${BOOTS.map((b) => b.name).join(', ')}`);
  const minutes = env.S2215_MINUTES ? Number(env.S2215_MINUTES) : 30;
  if (!(minutes > 0)) throw new Error(`S2215_MINUTES: ${env.S2215_MINUTES} is no number of minutes`);
  return { boots: BOOTS.filter((b) => (only.length ? only.includes(b.name) : !b.asked)), minutes };
}

export const fileOf = (boot, shot) => `${boot}-${shot}.png`;
const text = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** `have`: the files that were taken. `problems`: what went wrong, said on the page. */
export function pageOf(have, problems = []) {
  const rows = ROWS.filter((r) => !r.pictures.every(([b]) => BOOTS.find((x) => x.name === b).asked) || r.pictures.some(([b, s]) => have.has(fileOf(b, s)))).map((r) => `<h2>${text(r.change)} <small>${text(r.ticket)}</small></h2><p><b>Good:</b> ${text(r.good)}. <b>Fault:</b> ${text(r.bad)}.</p><div>`
    + r.pictures.map(([b, s, what]) => (have.has(fileOf(b, s)) ? `<figure><a href="${fileOf(b, s)}"><img src="${fileOf(b, s)}"></a><figcaption>${text(what)}</figcaption></figure>`
      : `<figure class="none">not taken: ${text(what)}</figure>`)).join('') + '</div>').join('\n');
  return '<!doctype html><meta charset="utf-8"><title>s2215: five changes nobody has seen</title><style>body{font:16px sans-serif;margin:16px;background:#fff;color:#111}'
    + 'div{display:flex;flex-wrap:wrap;gap:8px}figure{margin:0;width:48%}img{width:100%}.none{padding:40px;background:#eee}</style>'
    + `<h1>Five changes nobody has seen</h1><p>WebGPU, tier high. Click a picture for its full size.</p>\n${rows}\n`
    + (problems.length ? `<h2>Went wrong</h2><ul>${problems.map((p) => `<li>${text(p)}</li>`).join('')}</ul>\n` : '');
}

const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";
const wearing = (id) => `String(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(id)}) >= 0`;

async function take(ctx, c, boot, name, out) {
  const s = SHOTS[name], png = join(out, fileOf(boot.name, name));
  try {
    for (const [id, slot] of s.wear ?? []) {
      await c.cmd(`equip:${id}:${slot}`);
      await c.waitFor(wearing(id), 30_000, `${id} is worn`);
    }
    if (s.pose) await reachPose(ctx, c, s.pose, { rec: boot.rec });
    // Under water there is air for 20 s: the place was loaded from the bank just before.
    if (s.dive) await ctx.sleep(4000);
    else if (s.pose) await settleScene(ctx, c, { minS: 6, quietS: 3, capS: 45 });
    if (s.hold) {
      await c.cmd(`equip:${s.hold}:16`);
      await c.waitFor(wearing(s.hold), 30_000, `${s.hold} is in the hand`);
      await c.cmd('stance:weapon');
      await ctx.sleep(3000);
    }
    if (s.open) {
      await c.cmd('ui:Interface');
      await c.waitFor('String(window.omw.state.uiMode||"none") === "Interface"', 15_000, 'the inventory is open');
      await ctx.sleep(3000);
    }
    const st = await shoot(c, png);
    if (!(st.colours > 60 && st.meanLum > 2 && st.meanLum < 250)) throw new Error(`an empty picture (${st.colours} colours, brightness ${st.meanLum})`);
    ctx.log(`  S2215 ${boot.name} ${name}: ${st.colours} colours, brightness ${st.meanLum}`);
  } finally { // whatever went wrong: the next picture has nothing open, nothing drawn and no torch
    if (s.open) await closeWindows(ctx, c).catch(() => {});
    if (s.hold) await c.cmd('stance:none').catch(() => {});
    for (const [id, slot] of s.wear ?? []) if (id === TORCH[0]) await c.cmd(`unequip:${slot}`).catch(() => {});
    if (s.dive) await snapToSpot(ctx, c, BANK).catch(() => {});
    if (s.open || s.hold) await ctx.sleep(1500);
  }
}

async function shootBoot(ctx, boot, out, have, problems) {
  const bad = (m) => { problems.push(`${boot.name}: ${m}`); ctx.log(`  S2215 ${boot.name}: PROBLEM ${m}`); };
  let c = null;
  try {
    c = await bootClient(ctx, 'webgpu', `five-${boot.name}`, boot.query, boot.startCell ? { startCell: boot.startCell } : {});
    await c.eval(HIDE_PAGE_NOTES);
    const cfg = String(await c.eval(READ_CFG).catch(() => '')).split('\n');
    for (const l of boot.lines) if (!cfg.includes(l)) bad(`settings.cfg lacks "${l}"`);
    await setupCamera(ctx, c, boot.rec);
    const pin = await pinViewDistance(ctx, c, { to: 'max' });
    if (!pin.ok) bad(pin.problem);
    for (const g of boot.groups) {
      if (!boot.startCell) await snapToSpot(ctx, c, START); // Fargoth is here: ChangeWeather runs on him
      const clock = await pinHour(ctx, c, g.hour);
      if (clock.problem) bad(`${g.hour}:00: ${clock.problem}`);
      const force = () => forceWeather(ctx, c, boot.regions, WEATHER[g.weather], boot.rec);
      const filed = await force();
      for (const r of boot.regions) if (!filed.includes(r)) bad(`${g.weather} not filed in ${r}`);
      const sky = await awaitSky(ctx, c, WEATHER[g.weather], { timeoutS: 180 });
      if (!sky.arrived) bad(`${g.weather} at ${g.hour}:00: ${sky.reason ?? 'the weather never came'} after ${sky.waitedS} s`);
      if (g.shots.some((n) => SHOTS[n].wet)) await ctx.sleep(35_000); // the ground soaks in 30 s
      for (const name of g.shots) {
        try { await take(ctx, c, boot, name, out); have.add(fileOf(boot.name, name)); } catch (e) { bad(`${name}: ${errMsg(e)}`); }
      }
    }
    for (const l of faultLines(c)) bad(l);
  } catch (e) { bad(errMsg(e)); } finally { await c?.close?.(); }
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: pictures for the eye (set MEASURE_ON=1)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const plan = planOf(), out = join(ROOT, 'wasm-build', 'harness-out', 's2215'), have = new Set(), problems = [], t0 = Date.now();
  mkdirSync(out, { recursive: true });
  for (const boot of plan.boots) {
    const min = (Date.now() - t0) / 60_000;
    if (min > plan.minutes) { ctx.log(`S2215 ${boot.name}: left out, ${Math.round(min)} minutes are over`); continue; }
    await shootBoot(ctx, boot, out, have, problems);
    writeFileSync(join(out, 'index.html'), pageOf(have, problems));
    ctx.log(`S2215 ${boot.name}: done after ${Math.round((Date.now() - t0) / 60_000)} min, ${have.size} pictures`);
  }
  // Numbers beside the eye, not a verdict: how far each picture of a row is from the row's first.
  for (const r of ROWS) for (const [b, s] of r.pictures.slice(1)) {
    const [b0, s0] = r.pictures[0];
    if (!have.has(fileOf(b0, s0)) || !have.has(fileOf(b, s))) continue;
    const d = comparePngs(join(out, fileOf(b0, s0)), join(out, fileOf(b, s)));
    ctx.log(`S2215 ${r.change}: ${b}-${s} against ${b0}-${s0}: ${d.error ?? `${Math.round(d.diffShare * 1000) / 10}% differ, brightness ${d.lumShift ?? '?'}`}`);
  }
  ctx.log(`S2215 the page to show: ${join(out, 'index.html')}`);
  assert.equal(problems.length, 0, `${problems.length} problem(s): ${problems.join('; ').slice(0, 1500)}`);
  ctx.log(`PASS: ${have.size} pictures taken; how they look is for the eye`);
}
