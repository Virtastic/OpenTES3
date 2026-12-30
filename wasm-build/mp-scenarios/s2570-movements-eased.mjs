// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2570 (OT3-2570): THE SAME MOVEMENTS, TODAY AND EASED (?animblend=1), ON FILM for the maintainer to judge. A
// measurement, not a gate: it SKIPS unless MEASURE_ON=1. Retail, the managed sim peer, two clients at a time.
//
// One player acts, a second films: first a client without the switch, then one with it. Three scenes each, the plan is
// wasm-build/motion-looks.mjs (server/test/motionplan.test.ts):
//   friend   the other player walks, stops, turns, draws, strikes twice, puts the sword away, jumps, sneaks off
//   hands    the camera's own hands in first person, with four weapon changes in a second
//   own      the camera's own figure in third person
// FAILS when the switch did not reach the engine; a walk, turn, draw or weapon change did not happen (read from the
// one who acts, and for the friend from the camera's copy of them too); the view is the wrong person; a film or still is
// missing or stands still; the server refused a movement; or the console has a Lua error, a shader error or a WebGPU
// fault. NOT judged: whether it looks better.
// Out, in wasm-build/harness-out/s2570/: index.html (the page to show), <scene>-<off|on>.webm, stills, index.json.
//
// S2570_LOOK=legturn films ?legturn=1 instead (OT3-3787): one scene, the friend runs at an angle; out in
// harness-out/s2570-legturn/.
//
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS="s2570" ENGINE_TAG=... PEER_TAG=... \
//     bash ci/jenkins/run-harness.sh        S2570_RENDERER=webgl2 films on WebGL2 (HARNESS_RENDERER=webgl2)
// The switch is the page's; the engine needs a1d32e3ea (without it the reading of the GPU's time fails faultLines).
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring } from './_measure.mjs';
import { RETAIL } from './_phase.mjs';
import { atPose, bootClient, errMsg, faultLines } from './_abrun.mjs';
import { srvLines } from './_dayone.mjs';
import { forceWeather, pinHour, pinViewDistance, poseNow, setupCamera, snapToSpot } from './_fixedpose.mjs';
import { awaitSky } from './_webgpuab.mjs';
import { SERVER_RULES, SHADER_ERROR_RE, angleDiff, faceCommand, shaderErrors } from '../look-ab.mjs';
import { HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';
import { LOOKS, MARK, REGION, STRIP, WEAPONS, actScript, clipName, filmScript, motionSheet, stillName } from '../motion-looks.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const LOOK_NAME = process.env.S2570_LOOK || 'animblend', LOOK = LOOKS[LOOK_NAME];
if (!LOOK) throw new Error(`S2570_LOOK=${LOOK_NAME}: one of ${Object.keys(LOOKS).join(', ')}`);
const OUT = join(ROOT, 'wasm-build', 'harness-out', LOOK_NAME === 'animblend' ? 's2570' : `s2570-${LOOK_NAME}`);
const RENDERER = process.env.S2570_RENDERER === 'webgl2' ? 'webgl2' : 'webgpu';
export const windowSize = process.env.MEASURE_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const serverRules = SERVER_RULES;

const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";

/** On the mark, facing as the scene begins, the sword worn and put away. */
async function onMark(ctx, c, mark) {
  await c.cmd('stance:none');
  const at = await snapToSpot(ctx, c, mark);
  await c.cmd(faceCommand(at, mark.yaw, mark.pitch));
  await c.cmd(`use:${WEAPONS[0]}`);
  await ctx.sleep(1500);
}
async function arm(ctx, c) {
  for (const w of WEAPONS) await c.cmd(`give:${w}`);
  await ctx.sleep(3000);
}

const camMode = async (c) => (await poseNow(c).catch(() => null))?.cam?.mode ?? '?';
async function until(ctx, what, ok, ms = 20_000) {
  for (const end = Date.now() + ms; ; await ctx.sleep(300)) {
    const got = await ok();
    if (got) return got;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms / 1000} s`);
  }
}
/** The camera's copy of the mover: { x, y, stance (0 nothing, 1 weapon), jumps }, or null. */
const copyOf = (c, id) => c.eval(`JSON.stringify(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(id)}]||null)`).then((r) => JSON.parse(String(r))).catch(() => null);

async function film(ctx, camera, actor, scene, side) {
  const friend = scene.who === 'actor', who = friend ? actor : camera, problems = [];
  const id = String(await actor.eval('window.omw.state.playerId'));
  await onMark(ctx, who, scene.from);
  if (friend) await atPose(ctx, camera, scene.view);
  else await snapToSpot(ctx, actor, { ...MARK, y: MARK.y + 600 }); // north of the mark, where these scenes never look
  if (scene.third) await camera.cmd('cam:3p');
  const view = scene.third ? 'ThirdPerson' : 'FirstPerson';
  await until(ctx, `the camera in ${view}`, async () => (await camMode(camera)) === view);
  await until(ctx, `${WEAPONS[0]} worn`, async () => String(await who.eval('window.omw.state.equippedIds||""')).includes(WEAPONS[0]));
  const near = (q) => q && Math.hypot(q.x - scene.from.x, q.y - scene.from.y) < 60;
  const before = friend ? await until(ctx, 'the mover on the mark in the camera\'s world', async () => { const q = await copyOf(camera, id); return near(q) && q; }, 40_000) : null;
  const p = await until(ctx, 'the one who acts on the mark', async () => { const q = await poseNow(who).catch(() => null); return near(q) && q; });
  let far = 0, off = 360, broke = null, over = false;
  const stances = [], copies = [];
  await camera.eval('window.__omwFilming=""');
  const done = camera.evalAsync(filmScript(scene, !friend)).catch((e) => { broke = e; }).finally(() => { over = true; });
  await until(ctx, 'the recorder runs', async () => broke || (await camera.eval('window.__omwFilming||""')) === scene.name);
  if (broke) throw broke;
  if (friend) await actor.eval(actScript(scene.acts));
  for (const end = Date.now() + scene.seconds * 1000; Date.now() < end && !over; await ctx.sleep(200)) {
    const [q, st, copy] = await Promise.all([poseNow(who).catch(() => null), who.eval('window.omw.state.stance||""').catch(() => ''), friend ? copyOf(camera, id) : null]);
    if (q) far = Math.max(far, Math.hypot(q.x - p.x, q.y - p.y));
    if (q && scene.turnsTo) off = Math.min(off, Math.abs(angleDiff((q.yaw * 180) / Math.PI, scene.turnsTo)));
    if (st && st !== stances.at(-1)) stances.push(String(st));
    if (copy) copies.push(copy);
  }
  const got = await done;
  if (broke) throw broke;
  const r = JSON.parse(got), webm = Buffer.from(r.webm, 'base64'), clip = clipName(scene.name, side);
  writeFileSync(join(OUT, clip), webm);
  const stills = r.stills.map((s) => {
    const file = stillName(scene.name, side, s.at, s.i);
    writeFileSync(join(OUT, file), Buffer.from(s.jpg, 'base64'));
    return { at: s.at, i: s.i, file };
  });
  const want = scene.at.length * STRIP.n, seen = new Set(r.stills.map((s) => s.jpg)).size;
  if (webm.length < 100_000) problems.push(`the film has only ${webm.length} bytes`);
  if (stills.length < want) problems.push(`${stills.length} stills of ${want}`);
  if (seen < want / 2) problems.push(`the film stands still: ${seen} different pictures of ${want}`);
  if (scene.acts.some(([, a]) => a.startsWith('walk:')) && far < 60) problems.push(`nobody walked (${Math.round(far)} units)`);
  if (scene.turnsTo && off > 3) problems.push(`the turn to ${scene.turnsTo} degrees ended ${Math.round(off)} short`);
  const drawn = stances.indexOf('weapon');
  if (!scene.unarmed && (drawn < 0 || !stances.slice(drawn).some((x) => x !== 'weapon'))) problems.push(`drawn and put away not seen (${stances.join(', ') || 'no stance'})`);
  if (scene.ends) {
    const worn = String(await who.eval('window.omw.state.equippedIds||""'));
    if (!worn.includes(scene.ends)) problems.push(`after the weapon changes ${worn || 'nothing'} is worn, not ${scene.ends}`);
  }
  if (friend && !scene.unarmed) {
    const at = copies.findIndex((q) => q.stance === 1);
    if (at < 0 || !copies.slice(at).some((q) => q.stance === 0)) problems.push('the camera\'s copy of the mover never drew and put away');
    if (!copies.some((q) => q.jumps > before.jumps)) problems.push('the camera\'s copy of the mover never jumped');
  }
  if ((await camMode(camera)) !== view) problems.push(`the camera left ${view}`);
  ctx.log(`  ${scene.name} ${side}: ${Math.round(webm.length / 1000)} kB, ${stills.length} of ${want} stills (${seen} different), moved ${Math.round(far)} units, stance ${stances.join(' > ')}`);
  return { clip, stills, far: Math.round(far), problems };
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-1,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const shots = {}, failures = [];
  const actor = await bootClient(ctx, RENDERER, 'mover');
  await arm(ctx, actor);
  for (const [n, take] of LOOK.takes.entries()) {
    let c = null;
    const bad = (what) => { failures.push(`${take.side}: ${what}`); ctx.log(`  PROBLEM ${take.side}: ${what}`); };
    try {
      c = await bootClient(ctx, RENDERER, `camera${n + 1}`, take.query);
      await c.eval(HIDE_PAGE_NOTES);
      const has = String(await c.eval(READ_CFG).catch(() => '')).split('\n').includes(LOOK.line);
      if (has !== (take.side === 'on')) bad(`settings.cfg ${has ? 'has' : 'lacks'} "${LOOK.line}"`);
      const clock = await pinHour(ctx, c, 12);
      if (clock.problem) bad(clock.problem);
      await setupCamera(ctx, c); // beside Fargoth: its script lines run on him
      if (!(await forceWeather(ctx, c, [REGION], 0)).length) bad('the clear sky was not filed');
      const vd = await pinViewDistance(ctx, c);
      if (vd.problem) bad(vd.problem);
      await arm(ctx, c);
      const sky = await awaitSky(ctx, c, 0);
      if (!sky.arrived) ctx.log(`  ${c.name}: the clear sky had not come after ${sky.waitedS} s`);
      for (const s of LOOK.scenes) {
        try {
          const shot = await film(ctx, c, actor, s, take.side);
          (shots[s.name] ??= {})[take.side] = shot;
          for (const p of shot.problems) bad(`${s.name}: ${p}`);
        } catch (e) { bad(`${s.name}: ${errMsg(e)}`); }
      }
      for (const l of shaderErrors(c.logMatches(SHADER_ERROR_RE)).slice(0, 3)) bad(`shader: ${l.slice(0, 200)}`);
      if (RENDERER === 'webgpu') for (const l of faultLines(c)) bad(l);
      for (const l of c.luaErrors().slice(0, 3)) bad(`Lua: ${l.slice(0, 200)}`);
    } catch (e) { bad(errMsg(e)); } finally { await c?.close?.(); }
    writeFileSync(join(OUT, 'index.json'), JSON.stringify({ renderer: RENDERER, shots, failures }, null, 1) + '\n');
    writeFileSync(join(OUT, 'index.html'), motionSheet(shots, RENDERER, LOOK));
  }
  for (const l of actor.luaErrors().slice(0, 3)) failures.push(`mover: Lua: ${l.slice(0, 200)}`);
  const refused = srvLines(ctx, /conn\.move_refused/, 5);
  if (refused.length) failures.push(`the server refused a movement: ${refused.trim().slice(0, 200)}`);
  ctx.log(`the page to show: ${join(OUT, 'index.html')}`);
  assert.equal(failures.length, 0, failures.join('; ').slice(0, 2000));
}
