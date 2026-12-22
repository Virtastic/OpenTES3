// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2027 (OT3-2279, finding 927): A FRIEND'S NEW ARMOUR DOES NOT STOP THE GAME OF WHO LOOKS AT IT. Another player's
// body and gear are in no cell's list, so the frame that drew them read their files with the game stopped.
//
// A stands beside B in Seyda Neen. B is a fresh client (a cold store), once as the page ships ("wait") and once with
// &bodywait=0 on the same bake ("block", the control). Every streamed read then takes LATENCY_MS longer
// (ctx.shapeStreamedData) and A puts on armour nobody near Seyda Neen wears. Read on B: StreamFS.missLog's archive
// rows (reads the game stood still for), the friend's gear as B's game has it, and the "read ahead" line.
// VERDICT: "wait": no archive read of LATENCY_MS, every piece on the friend, and the line; "block": one or more.
// RETAIL DATA + managed peer + TEST_HOOKS (equip:, the puppets mirror) + an engine bake with OT3-2279. Unrun
// at commit time.
//   HARNESS_LANES=1 SCENARIOS="s2027" ... ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { num } from './_measure.mjs';
import { BOOT, RETAIL } from './_phase.mjs';
import { draftMissing } from './_draft.mjs';

export const LATENCY_MS = num('S2027_LATENCY_MS', 700);
/** Per pass its own set, or the second would find A wearing it already: [record, slot (types.Actor.EQUIPMENT_SLOT)]. */
export const SETS = { wait: [['daedric_cuirass', 1], ['daedric_boots', 7]], block: [['glass_cuirass', 1], ['glass_boots', 7]] };
export const timeoutMs = 35 * 60_000;

/** missLog rows [t0, waited, file, start, bytes, named] of the archives that took a shaped read's time. */
export const coldReads = (rows, latencyMs = LATENCY_MS) => rows.filter((m) => m[1] >= latencyMs && /\.bsa(\?|$)/i.test(String(m[2])))
  .map((m) => `${String(m[2]).split('/').pop().replace(/\?.*$/, '')}@${Math.round(m[3] / 1048576)}MB ${Math.round(m[1])} ms`);

/** null when the pass is what it should be, else why not. */
export function verdict(p) {
  if (!p.worn) return `${p.pass}: the friend never wore it on this screen`;
  if (p.pass === 'block') return p.reads.length ? null : 'the control never blocked: the files were on the device, or the link was not shaped';
  if (p.reads.length) return `the game stood still for ${p.reads.join(', ')}`;
  return p.line ? null : 'no "read ahead" line: nothing waited, so nothing is proved';
}

async function onePass(ctx, a, pass) {
  const set = SETS[pass];
  const b = await ctx.launchClient(`see-${pass}`, pass === 'block' ? '&bodywait=0' : '', BOOT);
  try {
    await b.dismissTour().catch(() => {});
    const who = String(Math.round(Number(await a.eval('window.omw.state.playerId'))));
    const onB = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(who)}]||{})`;
    await b.waitFor(`!!${onB}.eq`, 300_000, `${pass}: B sees A`);
    await ctx.sleep(25_000); // the arrival's own reads are not this scenario's
    const t0 = Number(await b.eval('performance.now()'));
    await ctx.shapeStreamedData({ latencyMs: LATENCY_MS });
    for (const [rec, slot] of set) await a.cmd(`equip:${rec}:${slot}`);
    const worn = await b.waitFor(`(function(){ var e = ${onB}.eq || []; return ${JSON.stringify(set.map(([r]) => r))}.every(function(r){ return e.indexOf(r) >= 0; }); })()`, 60_000, `${pass}: A's armour on B's screen`)
      .then(() => true, () => false);
    await ctx.sleep(3_000);
    return { pass, worn, reads: coldReads(JSON.parse(await b.eval(`JSON.stringify(StreamFS.missLog(${t0}))`))),
      line: b.logMatches(/\[mp\] player #\d+: gear read ahead for [\d.]+ s/).length > 0 };
  } finally {
    await ctx.shapeStreamedData({}).catch(() => {});
    try { b.close(); } catch { /* gone */ }
    await ctx.sleep(3_000);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (draftMissing(ctx, 'openmw/files/data/scripts/mp/bodywait.lua', 'function M.due', 'other players are shown when their files are here (OT3-2279)')) return;
  const a = await ctx.launchClient('wear927', '', BOOT);
  await a.dismissTour().catch(() => {});
  for (const pass of ['wait', 'block']) {
    const p = await onePass(ctx, a, pass);
    ctx.log(`${pass}: ${JSON.stringify(p)}`);
    const why = verdict(p);
    assert.equal(why, null, why ?? '');
  }
  a.close();
  ctx.log('PASS: OT3-2279 (a friend changed armour and nobody stood still for it)');
}
