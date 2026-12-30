// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2482 (OT3-3771, ?roomcolour=1): DARK ROOMS WHOSE FAINT COLOUR WAS LIFTED WITH THEIR LIGHT, without and with the switch: a propylon chamber,
// the Shrine of Azura, two rooms of Sotha Sil, and Hircine's maze (last: its Hounds hunt whoever comes; they and Sotha Sil's fabricants are killed first).
// A measurement: it SKIPS unless MEASURE_ON=1. Retail with both expansions, managed peer, TEST_HOOKS, one client after the other.
// JUDGED: the switch's line, the pose, that a room was drawn, shader errors, WebGPU faults, and in the maze that the blue falls and the light does not.
// NOT judged: whether it looks good. Out, in wasm-build/harness-out/room-colour/: index.html, index.json, the pictures.
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS="s2482" ... bash ci/jenkins/run-harness.sh   # about 20 min a tier, a guess
//   S2482_TIERS=mid,low (mid alone when unset), S2482_RENDERER=webgl2, S2482_ROOMS=udok,maze (all when unset)
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: every `rec` answers mwscript: there; a propylon chamber is a valid ?start= cell; the Hounds die to 900-point blows.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { measuring } from './_measure.mjs';
import { RETAIL, ROOT, srvEvents } from './_phase.mjs';
import { atPose, bootClient, comparePngs, errMsg, faultLines, poseHolds, shoot } from './_abrun.mjs';
import { setupCamera } from './_fixedpose.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { toughen } from './_journey.mjs';
import { jump } from './_trib.mjs';
import { ROOM_MIN_DETAIL, decodePng, detailShare } from '../image-diff.mjs';
import { SERVER_RULES, SHADER_ERROR_RE, shaderErrors } from '../look-ab.mjs';
import { HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';
import { LINE, ROOMS, START, castOf, mazeWrong, queryOf, sheet, shotName } from '../room-looks.mjs';

const OUT = join(ROOT, 'wasm-build', 'harness-out', 'room-colour');
const RENDERER = process.env.S2482_RENDERER === 'webgl2' ? 'webgl2' : 'webgpu';
const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);
const TIERS = list(process.env.S2482_TIERS || 'mid').filter((s) => /^(low|mid|high)$/.test(s));
const ASKED = list(process.env.S2482_ROOMS), WANTED = ROOMS.filter((r) => !ASKED.length || ASKED.includes(r.name));
const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";

export const windowSize = process.env.MEASURE_WINDOW || '1920,1080';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = (10 + 50 * Math.max(1, TIERS.length)) * 60_000;
export const serverRules = SERVER_RULES;

/** Until none has died for 12 s: hitn: takes the nearest living one wherever it stands (as s1461). */
async function clearFoes(ctx, c, rec) {
  const dead = () => srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === rec).length;
  // Udok has one body, and it may be dead already: then there is nobody to wait for, and the picture is taken all the same.
  const there = await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 60_000, 'the simulator runs the room').then(() => true, () => false);
  if (!there) return ctx.log(`  ${c.name}: nobody in the room for 60 s, so nothing of ${rec} to kill`);
  const d0 = dead();
  let last = d0, since = Date.now();
  for (const until = Date.now() + 120_000; Date.now() < until && Date.now() - since < 12_000; await ctx.sleep(1_000)) {
    await c.cmd(`hitn:${rec}:900`);
    if (dead() !== last) { last = dead(); since = Date.now(); }
  }
  ctx.log(`  ${c.name}: ${last - d0} of ${rec} dead`);
}

async function side(ctx, tier, on) {
  const name = `${tier} ${on ? 'on' : 'off'}`, problems = [], say = (m) => { problems.push(`${name}: ${m}`); ctx.log(`  ${name}: PROBLEM ${m}`); };
  let c = null, stop = null;
  try {
    for (const r of WANTED) rmSync(join(OUT, shotName(tier, r.name, on)), { force: true }); // a picture of an earlier run is no half of this pair
    c = await bootClient(ctx, RENDERER, `rooms-${tier}-${on ? 'on' : 'off'}`, queryOf(tier, on), { startCell: START });
    await c.eval(HIDE_PAGE_NOTES);
    if (String(await c.eval(READ_CFG).catch(() => '')).split('\n').includes(LINE) !== on) say(`settings.cfg ${on ? 'lacks' : 'has'} "${LINE}"`);
    let here = ROOMS[0];
    await setupCamera(ctx, c, here.rec);
    for (const r of WANTED) try {
      if (r.actors && !stop) { maxHp[c.name] = await toughen(ctx, c, 8); stop = keepFull(ctx, c); }
      if (r !== here) { await jump(ctx, c, here.rec, r.cell, r, 'the next picture'); here = r; }
      if (r.foe) await clearFoes(ctx, c, r.foe);
      await atPose(ctx, c, r, { rec: r.rec });
      const png = join(OUT, shotName(tier, r.name, on));
      await shoot(c, png);
      const detail = detailShare(decodePng(readFileSync(png)));
      if (!(detail >= ROOM_MIN_DETAIL)) say(`${r.name}: not a drawn room (detail in ${detail} of the picture)`);
      const drift = await poseHolds(c, r);
      if (drift) say(`${r.name}: ${drift}`);
    } catch (e) { say(`${r.name}: ${errMsg(e)}`); }
    for (const l of shaderErrors(c.logMatches(SHADER_ERROR_RE)).slice(0, 3)) say(`shader: ${l.slice(0, 200)}`);
    if (RENDERER === 'webgpu') for (const l of faultLines(c)) say(l);
  } catch (e) { say(`ERROR ${errMsg(e)}`); } finally { await stop?.(); await c?.close?.(); }
  return problems;
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1)'); return; }
  if (!RETAIL || !['Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(ROOT, 'play', 'mwdata', f)))) { ctx.log('SKIP: Morrowind, Tribunal and Bloodmoon required in play/mwdata'); return; }
  if (!ctx.startSimPeer('2,-13')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(TIERS.length && WANTED.length, 'S2482_TIERS names no tier, or S2482_ROOMS no room');
  mkdirSync(OUT, { recursive: true });
  const problems = [], rows = [];
  for (const tier of TIERS) {
    problems.push(...await side(ctx, tier, false), ...await side(ctx, tier, true));
    for (const r of WANTED) {
      const at = (on) => join(OUT, shotName(tier, r.name, on)), row = { tier, room: r.name, off: null, on: null };
      rows.push(row);
      if (!existsSync(at(false)) || !existsSync(at(true))) { problems.push(`${tier} ${r.name}: no pair`); continue; }
      [row.off, row.on] = [false, true].map((on) => castOf(decodePng(readFileSync(at(on)))));
      comparePngs(at(false), at(true), at(true).replace(/\.png$/, '-diff.png'));
      ctx.log(`  ${tier} ${r.name}: light ${row.off.light.toFixed(0)} and ${row.on.light.toFixed(0)} of 255, blue against red ${row.off.blue.toFixed(2)} and ${row.on.blue.toFixed(2)}`);
      const wrong = r.name === 'maze' ? mazeWrong(row.off, row.on) : null;
      if (wrong) problems.push(`${tier}: ${wrong}`);
    }
  }
  writeFileSync(join(OUT, 'index.json'), `${JSON.stringify({ renderer: RENDERER, rows, problems }, null, 1)}\n`);
  writeFileSync(join(OUT, 'index.html'), sheet(rows, RENDERER));
  assert.equal(problems.length, 0, problems.join('; ').slice(0, 1500));
  ctx.log('PASS: every room, a pair each; the look is for the eye');
}
