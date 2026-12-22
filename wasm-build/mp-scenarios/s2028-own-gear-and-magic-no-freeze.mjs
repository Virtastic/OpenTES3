// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2028 (OT3-2369, OT3-2370, findings 928 and 929): PUTTING ON NEW ARMOUR AND SUMMONING A CREATURE DO NOT STOP THE GAME.
// No cell's list names either, so the frame that drew them read their files with the game stopped.
//
// Two fresh clients (a cold store each), one after the other: "ahead" as the page ships, and "before" with
// &idleahead=0 on the same bake (the control). Each learns Summon Scamp; "ahead" then waits until the idle list has
// run dry and logs what it downloaded (the extra a first visit costs). Then every streamed read takes LATENCY_MS
// longer (ctx.shapeStreamedData), the player puts on armour never seen before (equip:, so nothing of it is read ahead:
// this is the wait of finding 928) and summons a scamp (read ahead, finding 929).
// VERDICT: "ahead": no archive read of LATENCY_MS, the armour worn, the scamp called, and pieces fetched in idle
// time; "before": one read or more. RETAIL DATA + managed peer + TEST_HOOKS + an engine bake with OT3-2369. Unrun at commit time.
//   HARNESS_LANES=1 SCENARIOS="s2028" ... ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { num } from './_measure.mjs';
import { BOOT, RETAIL } from './_phase.mjs';
import { draftMissing } from './_draft.mjs';
import { prepareCast, SUMMON_SCAMP } from './_spell.mjs';
import { coldReads } from './s2027-friend-gear-no-freeze.mjs';

export const LATENCY_MS = num('S2028_LATENCY_MS', 700);
export const SET = [['daedric_cuirass', 1], ['daedric_boots', 7]]; // types.Actor.EQUIPMENT_SLOT
export const timeoutMs = 35 * 60_000;

/** null when the pass is what it should be, else why not. */
export function verdict(p) {
  if (!p.worn) return `${p.pass}: the armour was never worn`;
  if (!p.cast) return `${p.pass}: the summons never took`;
  if (p.pass === 'before') return p.reads.length ? null : 'the control never blocked: the files were on the device, or the link was not shaped';
  if (!p.idle) return 'nothing was fetched in idle time';
  return p.reads.length ? `the game stood still for ${p.reads.join(', ')}` : null;
}

/** Pieces fetched in idle time, once that number has stood still for `quietMs`. */
async function idleDone(ctx, c, quietMs = 40_000, maxMs = 8 * 60_000) {
  const read = async () => Number(await c.eval('StreamFS.stats().idleFetched || 0'));
  let n = await read(), since = Date.now();
  for (const end = Date.now() + maxMs; Date.now() < end && Date.now() - since < quietMs;) {
    await ctx.sleep(2_000);
    const now = await read();
    if (now !== n) { n = now; since = Date.now(); }
  }
  return n;
}

async function onePass(ctx, pass) {
  const c = await ctx.launchClient(`own-${pass}`, pass === 'before' ? '&idleahead=0' : '', BOOT);
  try {
    await c.dismissTour().catch(() => {});
    await c.waitFor('window.omw.state.journalSynced === "true"', 120_000, `${pass}: in the world`);
    await prepareCast(c, ctx, SUMMON_SCAMP, 'conjuration');
    await ctx.sleep(25_000); // the arrival's own reads are not this scenario's
    const idle = pass === 'ahead' ? await idleDone(ctx, c) : 0;
    if (pass === 'ahead') ctx.log(`RESULT idle download of a first visit: ${idle} pieces, ${idle * 2} MB`);
    const t0 = Number(await c.eval('performance.now()'));
    await ctx.shapeStreamedData({ latencyMs: LATENCY_MS });
    for (const [rec, slot] of SET) await c.cmd(`equip:${rec}:${slot}`);
    const worn = await c.waitFor(`(function(){ var e = String(window.omw.state.equippedIds||''); return ${JSON.stringify(SET.map(([r]) => r))}.every(function(r){ return e.indexOf(r) >= 0; }); })()`, 60_000, `${pass}: the armour is worn`)
      .then(() => true, () => false);
    await ctx.sleep(8_000); // longer than the wait may last
    let cast = false;
    for (let i = 0; i < 5 && !cast; i++) {
      await c.cmd(`setmp:${c.mpPool}`);
      await c.cmd('press:500');
      await ctx.sleep(2_000);
      await c.eval("window.omw.state.actives = null; 'cleared'");
      await c.cmd('actives');
      await c.waitFor("typeof window.omw.state.actives === 'string'", 10_000, `${pass}: actives answered`);
      cast = String(await c.eval('window.omw.state.actives')).split(',').includes(SUMMON_SCAMP);
    }
    await ctx.sleep(6_000); // the scamp comes from the sim peer
    return { pass, worn, cast, idle, reads: coldReads(JSON.parse(await c.eval(`JSON.stringify(StreamFS.missLog(${t0}))`)), LATENCY_MS) };
  } finally {
    await ctx.shapeStreamedData({}).catch(() => {});
    try { c.close(); } catch { /* gone */ }
    await ctx.sleep(3_000);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (draftMissing(ctx, 'openmw/apps/openmw/mwmp/kithold.hpp', 'class KitHold', 'the player\'s own gear is put on when its files are here (OT3-2369)')) return;
  for (const pass of ['ahead', 'before']) {
    const p = await onePass(ctx, pass);
    ctx.log(`${pass}: ${JSON.stringify(p)}`);
    const why = verdict(p);
    assert.equal(why, null, why ?? '');
  }
  ctx.log('PASS: OT3-2369, OT3-2370 (new armour and a summons, and nobody stood still)');
}
