// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2096 (OT3-2302, finding 830): RECORDS THE WEBGPU PIPELINES A RELEASE SHIPS FOR FIRST VISITS. Per variant
// (wasm-build/pipeline-tour.mjs VARIANTS: which baked shaders and targets the settings choose) one retail client per leg
// (LEGS), each with an empty storage and nothing prepared (?wgprewarm=0): a new character on the prison ship, through
// creation and off the ship; the tour of places, hours, weathers, windows, a torch, a drawn weapon, a spell; Mournhold.
// What it drew with is in its localStorage, first drawn first, and goes to
// wasm-build/harness-out/gpu-pipelines/<variant>-<leg>.txt after every stop. Then, in the worktree the run came from:
//   node wasm-build/webgpu/pipeline-list.mjs write      (-> play/gpu-pipelines.txt, to be committed)
//
// TWO FORMS: S2096_FORM=short (the default) takes the stops a new player meets first and starts none after 25 minutes a
// variant; full takes every stop. Both end a variant once 256 are recorded. At the end the stops are ranked by new pipelines
// per minute: that ranking, not a guess, decides what the short form should hold.
//
// FAILS: the page chose another variant than asked for, a WebGPU error, a stop not reached (what was recorded is kept, but
// the list then lacks that place), fewer than MIN_RECORDS pipelines. Stops left out for time are said, not failed. The list
// goes by shader content, not by engine: a recording from the test images is good for the production build of the same
// shaders.
//
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2096 \
//     [HARNESS_DOCKER_ARGS='-e S2096_VARIANTS=low,igpu -e S2096_FORM=full'] ... bash ci/jenkins/run-harness.sh
// S2096_QUERY='&rainlite=1' goes after every variant's own switches: a tier recorded with a look that becomes its default only
// later. A run removes the files of its own variants alone, so the tiers can be recorded one after the other in one worktree.
// S2096_ONLY=under-water,seyda-docks: only these stops of one leg, in this order (a name may come twice; S2096_TIMES=5: five clients, one after the other), into <variant>-9-only.txt beside the
// files of a run before; it says how many pipelines those files did not have.
// RETAIL DATA + managed peer + TEST_HOOKS. Ran 2026-12-24 (65b8c54f): 240 of high with HDR, 235 of high, 140 of built-in graphics in 48 minutes.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { acceptSkip, bootClient, errMsg } from './_abrun.mjs';
import { chargenNameOwn, chargenPicks, closeWindows, escapeWindows, leaveShip } from './_dayone.mjs';
import { forceWeather, pinHour, poseNow, setupCamera, settleScene, snapToSpot } from './_fixedpose.mjs';
import { enterDoor } from './_journey.mjs';
import { ROOT, awaitSky } from './_webgpuab.mjs';
import { RETAIL, gpuErrors } from './_wgproof.mjs';
import { SERVER_RULES, faceCommand } from '../look-ab.mjs';
import { placeCommand, standing } from '../ghost-looks.mjs';
import { BUDGET_MIN, LEGS, LOOKS, MIN_RECORDS, formOf, legsOnly, recordedFile, stopsOf, variantsOf, worth } from '../pipeline-tour.mjs';
import { MAX_ENTRIES, mergeRecorded } from '../webgpu/pipeline-list.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const FORM = formOf(process.env.S2096_FORM);
const EXTRA = process.env.S2096_QUERY ?? '';
if (EXTRA && !/^(&\w+=[\w.-]+)+$/.test(EXTRA)) throw new Error(`S2096_QUERY: "${EXTRA}" is not &name=value`);
const ONLY = legsOnly(process.env.S2096_ONLY, process.env.S2096_TIMES), TOUR = ONLY ?? LEGS;
/** A leg begun just before the budget ends still boots and finishes its stop. */
export const timeoutMs = variantsOf(process.env.S2096_VARIANTS).length * (BUDGET_MIN[FORM] + 15) * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1280,720';

const STORED = `(function(){ for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i);
  if (k && k.indexOf('omw.wgpu.prewarm/') === 0) return localStorage.getItem(k) || ''; } return ''; })()`;
const OUTDOORS = '/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))';

/** Things a player does that draw with pipelines of their own. Each is left as it was found. */
const ACTS = {
  windows: async (ctx, c) => {
    for (const mode of ['Interface', 'Journal']) { await c.cmd(`ui:${mode}`); await ctx.sleep(4_000); await closeWindows(ctx, c); }
  },
  torch: async (ctx, c) => { await c.cmd('give:torch'); await ctx.sleep(1_500); await c.cmd('equip:torch:17'); await ctx.sleep(3_000); },
  weapon: async (ctx, c) => {
    for (const id of ['iron longsword', 'iron flamesword']) { // plain, then the enchantment's glow
      await c.cmd(`give:${id}`); await ctx.sleep(1_500); await c.cmd(`equip:${id}:16`); await c.cmd('stance:weapon');
      await ctx.sleep(2_500); await c.cmd('press:500'); await ctx.sleep(2_000);
    }
    await c.cmd('stance:none');
  },
  spell: async (ctx, c) => { // a bolt; then an effect on oneself (additive, a moving texture): no mesh in the tour's places has that kind
    await c.cmd('stance:spell');
    for (const [id, school] of [['fire bite', 'destruction'], ['hearth heal', 'restoration']]) {
      await c.cmd(`learnspell:${id}`); await c.cmd(`setskill:${school}:65`); await c.cmd('setmp:40'); await ctx.sleep(1_500);
      for (let i = 0; i < 3; i++) { await c.cmd('press:500'); await ctx.sleep(2_000); }
    }
    await c.cmd('stance:none');
  },
  // OT3-1177: the flash of a cast goes over a whole body: skin, clothes, hair with holes in it, each a shader of its own with the
  // glow on it. In first person that is only the hands. In a fight they would all be new in the same picture.
  glow: async (ctx, c) => {
    await c.cmd('cam:3p'); await ctx.sleep(1_500);
    try {
      await c.cmd('stance:spell'); await c.cmd('setmp:40'); await ctx.sleep(1_500);
      for (let i = 0; i < 3; i++) { await c.cmd('press:500'); await ctx.sleep(2_500); } // hearth heal, learned in `spell`
      await c.cmd('stance:none');
    } finally { await setupCamera(ctx, c, 'fargoth'); }
  },
  // OT3-2475: ghosts have two states of their own near by (the first 8 in view), another for the ones after them.
  ghosts: async (ctx, c, stop) => {
    const p = await poseNow(c), dump = 'String(window.omw.state.ghostDump||"")';
    await c.cmd(faceCommand(p, stop.yaw, 5));
    try {
      for (let i = 0; i < 12; i++) await c.cmd(placeCommand({ kind: 'ghost', record: ['ranis athrys', 'imperial guard'][i % 2],
        ahead: 260 + 110 * Math.floor(i / 4), right: 80 * (i % 4 - 1.5) }, { ...p, yaw: stop.yaw }));
      await c.waitFor(`(${standing})(${dump}) >= 12`, 40_000, '12 ghosts stand there');
      await ctx.sleep(4_000);
    } finally { await c.cmd('ghosttest:clear'); }
    await c.waitFor(`${dump} === ""`, 20_000, 'the ghosts are gone');
  },
};

/** The parts of a new game that are no place to go to. */
const DRIVES = {
  creation: async (ctx, c) => { // the name, the race with its turning figure, class, birthsign
    await escapeWindows(ctx, c);
    await chargenNameOwn(ctx, c, 'Tavia', 60_000);
    await chargenPicks(ctx, c);
  },
  offShip: async (ctx, c) => { await leaveShip(ctx, c); },
};

async function visit(ctx, c, stop) {
  if (stop.drive) await DRIVES[stop.drive](ctx, c);
  else if (stop.here) { /* where this client began */ }
  else if (stop.interior) await enterDoor(ctx, c, stop.interior);
  else {
    if (!await c.eval(OUTDOORS)) { await c.cmd('door:enter'); await c.waitFor(OUTDOORS, 60_000, 'back outdoors'); await ctx.sleep(1_500); }
    await snapToSpot(ctx, c, stop.spot);
  }
  const problems = [];
  if (stop.hour !== undefined) { const clock = await pinHour(ctx, c, stop.hour); if (clock.problem) problems.push(clock.problem); }
  for (const [region, weather] of stop.sky ?? [])
    if (!(await forceWeather(ctx, c, [region], weather)).length) problems.push(`weather ${weather} not filed in ${region}`);
  if (stop.weather !== undefined) {
    const sky = await awaitSky(ctx, c, stop.weather, { timeoutS: 180 });
    if (sky.mirror && !sky.arrived) problems.push(`the sky is not weather ${stop.weather}: ${sky.reason}`);
  }
  await settleScene(ctx, c, { minS: 6, quietS: 4, capS: 60 });
  const p = await poseNow(c);
  if (!p) throw new Error('no pose mirror');
  if (stop.spot && Math.hypot(p.x - stop.spot.x, p.y - stop.spot.y) > 1_500) problems.push(`stands at ${Math.round(p.x)},${Math.round(p.y)}, not at the stop`);
  for (const [yaw, pitch] of LOOKS) { await c.cmd(faceCommand(p, (stop.yaw ?? 0) + yaw, pitch)); await ctx.sleep(2_500); }
  for (const act of stop.acts ?? []) await ACTS[act](ctx, c, stop).catch((e) => problems.push(`${act}: ${errMsg(e)}`));
  if (problems.length) throw new Error(problems.join('; '));
}

/** One variant: its legs in order. Returns what went wrong; `rows` gets what each stop was worth. */
async function record(ctx, variant, dir, rows) {
  const missed = [], left = [], texts = new Map();
  const count = () => mergeRecorded([...texts.values()]).variants.get(variant.name)?.length ?? 0;
  const over = (t0) => Date.now() - t0 > BUDGET_MIN[FORM] * 60_000 || count() >= MAX_ENTRIES;
  const t0 = Date.now();
  for (const leg of TOUR) {
    const stops = stopsOf(leg, FORM);
    if (!stops.length) continue;
    if (over(t0)) { left.push(...stops.map((s) => s.name)); continue; }
    let c = null;
    try {
      const query = `${variant.query}${leg.query ?? ''}${EXTRA}&wgprewarm=0`, name = `list-${variant.id}-${leg.id}`;
      c = leg.newGame ? await ctx.launchClient(name, query, { ...RETAIL, newGame: true, renderer: 'webgpu', charId: `c${randomBytes(12).toString('hex')}` })
        : await bootClient(ctx, 'webgpu', name, query, leg.startCell ? { startCell: leg.startCell } : {});
      if (leg.newGame) await c.dismissTour(15_000).catch(() => {});
      assert.equal(await c.eval('(globalThis.__omwGpuList||{}).variant || ""'), variant.name, 'the page works out this variant from the settings');
      const began = String(await c.eval('window.omw.state.cell||""'));
      if (leg.startCell && began.toLowerCase() !== leg.startCell.toLowerCase()) throw new Error(`began in "${began}", not in "${leg.startCell}"`);
      if (leg.camera) await setupCamera(ctx, c, leg.camera);
      for (const stop of stops) {
        if (over(t0)) { left.push(stop.name); continue; }
        const before = count(), at = Date.now();
        try { await visit(ctx, c, stop); } catch (e) { missed.push(`${variant.id} ${stop.name}: ${errMsg(e)}`); }
        await ctx.sleep(3_000); // the engine saves what is new at most every 2 s
        const text = recordedFile(variant.name, String(await c.eval(STORED)), texts.get(leg.id));
        texts.set(leg.id, text);
        writeFileSync(join(dir, `${variant.id}-${leg.id}.txt`), text);
        const row = { name: `${variant.id} ${stop.name}`, added: count() - before, s: Math.round((Date.now() - at) / 1000) };
        rows.push(row);
        ctx.log(`S2096 ${row.name}: +${row.added} in ${row.s} s, ${count()} in all, ${Math.round((Date.now() - t0) / 60_000)} min`);
      }
      for (const l of gpuErrors(c).slice(0, 3)) missed.push(`${variant.id} ${leg.id}: ${l.slice(0, 300)}`);
    } catch (e) { missed.push(`${variant.id} ${leg.id}: ${errMsg(e)}`); } finally { await c?.close?.(); }
  }
  if (left.length) ctx.log(`NOTE ${variant.id}: ${count() >= MAX_ENTRIES ? 'the list is full' : `${BUDGET_MIN[FORM]} minutes are over`}, not visited: ${left.join(', ')}`);
  if (!ONLY && count() < MIN_RECORDS) missed.push(`${variant.id}: ${count()} pipelines recorded, expected ${MIN_RECORDS} or more`);
  return missed;
}

export default async function run(ctx) {
  const skip = acceptSkip(ctx);
  if (skip) { ctx.log(`SKIP: ${skip}`); return; }
  const dir = join(ROOT, 'wasm-build', 'harness-out', 'gpu-pipelines');
  mkdirSync(dir, { recursive: true });
  const missed = [], rows = [];
  for (const v of variantsOf(process.env.S2096_VARIANTS)) {
    for (const leg of TOUR) rmSync(join(dir, `${v.id}-${leg.id}.txt`), { force: true }); // an older run's
    const had = new Set(readdirSync(dir).filter((f) => f.startsWith(`${v.id}-`)).flatMap((f) => mergeRecorded([readFileSync(join(dir, f), 'utf8')]).variants.get(v.name) ?? []).map((x) => x.key));
    missed.push(...await record(ctx, v, dir, rows));
    if (ONLY) {
      const now = mergeRecorded(ONLY.map((l) => join(dir, `${v.id}-${l.id}.txt`)).filter((x) => existsSync(x)).map((x) => readFileSync(x, 'utf8'))).variants.get(v.name) ?? [];
      ctx.log(`S2096 ONLY ${v.id}: ${now.length} recorded, ${now.filter((x) => !had.has(x.key)).length} of them not in the ${had.size} recorded before`);
    }
  }
  for (const r of worth(rows)) ctx.log(`S2096 WORTH ${r.perMin} a minute: ${r.name} (+${r.added} in ${r.s} s)`);
  for (const m of missed) ctx.log(`MISSED ${m}`);
  assert.equal(missed.length, 0, `${missed.length} problem(s), the first: ${missed[0]}`);
  ctx.log(`PASS: ${FORM} form recorded in ${dir}; next: node wasm-build/webgpu/pipeline-list.mjs write`);
}
