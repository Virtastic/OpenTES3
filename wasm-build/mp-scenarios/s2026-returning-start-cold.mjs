// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2026 (OT3-2220, finding 924): A RETURNING PLAYER ON A DEVICE THAT HOLDS NO GAME FILES IS NOT KEPT WAITING FOR A
// PLACE NOBODY SEES. They used to stand at the game's default start (cell 0,0) until the server's record moved them
// home: 81 pieces of 2 MB read one at a time with the page frozen, then home the same way.
//
// One character is saved in Seyda Neen. Then it returns twice, each time in a fresh browser profile (a cold store),
// without ?start, every streamed read LATENCY_MS longer (ctx.shapeStreamedData):
//   "room"     the page as it ships: the boot room, home named when the record arrives;
//   "default"  the same bake with &bootroom=0: the default start (the control, and what a translated data set gets).
// Read before the loading screen lifts: StreamFS.missLog's archive rows (reads the page stood still for), the
// __omwBoot marks, and the cells the server recorded.
// VERDICT: "room" stands still for at most a third of what "default" does, both end at the saved spot, and the
// server never hears of the room. A last client that has nothing saved leaves the room for the default start.
// RETAIL DATA + TEST_HOOKS + an engine bake with OT3-2220. Unrun at commit time.
//   HARNESS_LANES=1 SCENARIOS="s2026" ... ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { num } from './_measure.mjs';
import { BOOT, RETAIL, SEYDA } from './_phase.mjs';
import { draftMissing } from './_draft.mjs';

export const LATENCY_MS = num('S2026_LATENCY_MS', 250);
export const ROOM = 'unknown shipwreck, cabin'; // bootroom.lua KEY; s2026plan.test.ts compares them
export const timeoutMs = 45 * 60_000;
const NEAR = 400;

/** missLog rows [t0, waited, file, start, bytes, named] that were archive reads before `until` (page ms). */
export const archiveReads = (rows, until) => rows.filter((m) => m[0] < until && /\.bsa(\?|$)/i.test(String(m[2])))
  .reduce((o, m) => ({ n: o.n + 1, ms: Math.round(o.ms + m[1]) }), { n: 0, ms: 0 });

/** The cells player `id` was recorded in, in order, from the server's log lines. */
export const cellsOf = (lines, id) => lines.map((l) => { try { return JSON.parse(l.slice(l.indexOf('{'))); } catch { return null; } })
  .filter((e) => e && e.event === 'player.cell_change' && Number(e.id) === id).map((e) => String(e.cellKey));

/** null when the two passes are what they should be, else why not. */
export function verdict(room, def) {
  for (const p of [room, def]) {
    if (p.away > NEAR) return `${p.pass}: ended ${Math.round(p.away)} units from the saved spot`;
    if (p.cells.includes(ROOM)) return `${p.pass}: the server was told of the boot room`;
    if (!p.cells.length) return `${p.pass}: the server's log has no cell for this session`;
    if (p.cells[0] !== SEYDA) return `${p.pass}: the first cell the server heard of was ${p.cells[0]}`;
  }
  if (!room.waited) return 'room: no "[mp] home ..." line: the player never waited in the room';
  if (def.reads.ms < 5 * LATENCY_MS) return `default: only ${def.reads.n} cold reads (${def.reads.ms} ms): the store was not cold, nothing is proved`;
  if (room.reads.ms * 3 > def.reads.ms) return `room: stood still ${room.reads.ms} ms in ${room.reads.n} reads, the default start ${def.reads.ms} ms in ${def.reads.n}`;
  return null;
}

const poseOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');

async function onePass(ctx, pass, saved) {
  await ctx.shapeStreamedData({ latencyMs: LATENCY_MS });
  const c = await ctx.launchClient('back924', pass === 'default' ? '&bootroom=0' : '', { ...BOOT, startCell: '' });
  try {
    await c.waitFor('window.__omwBoot && window.__omwBoot.released !== undefined', 400_000, `${pass}: the loading screen lifted`);
    const boot = JSON.parse(await c.eval('JSON.stringify(window.__omwBoot)'));
    const reads = archiveReads(JSON.parse(await c.eval('JSON.stringify(StreamFS.missLog(0))')), boot.released);
    const id = Number(await c.eval('window.omw.state.playerId'));
    await ctx.sleep(4_000);
    const at = await poseOf(c);
    return { pass, reads, boot, away: at ? Math.hypot(at.x - saved.x, at.y - saved.y) : Infinity,
      waited: c.logMatches(/\[mp\] home (read ahead|still on its way) after [\d.]+ s/).length > 0,
      cells: cellsOf(String(ctx.serverLogTail?.(1e9) ?? '').split('\n'), id) };
  } finally {
    await ctx.shapeStreamedData({}).catch(() => {});
    try { c.close(); } catch { /* gone */ }
    await ctx.sleep(3_000);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (draftMissing(ctx, 'openmw/apps/openmw/mwmp/bootroom.hpp', 'kBootRoom', 'the room a returning player waits in (OT3-2220)')) return;
  const first = await ctx.launchClient('back924', '', BOOT);
  await first.dismissTour().catch(() => {});
  await first.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'the character is settled');
  await first.eval(`window.omw.send('walk:0,1,1500')`);
  await ctx.sleep(12_000); // the walk, then the debounced save
  const saved = await poseOf(first);
  assert.ok(saved && Number.isFinite(saved.x), 'no pose before leaving');
  first.close();
  await ctx.sleep(3_000);

  const room = await onePass(ctx, 'room', saved), def = await onePass(ctx, 'default', saved);
  for (const p of [room, def]) ctx.log(`${p.pass}: ${JSON.stringify(p)}`);
  const why = verdict(room, def);
  assert.equal(why, null, why ?? '');

  const fresh = await ctx.launchClient('fresh924', '', { ...BOOT, startCell: '' });
  await fresh.waitFor(`(function(){ var k = String(window.omw.state.cell || ''); return window.omw.state.state === 'Joined' && k !== '' && k !== ${JSON.stringify(ROOM)}; })()`, 120_000,
    'a character with nothing saved left the boot room');
  ctx.log(`nothing saved: out of the room, at ${await fresh.eval('window.omw.state.cell')}`);
  fresh.close();
  ctx.log(`PASS: OT3-2220 (cold return: stood still ${room.reads.ms} ms, before ${def.reads.ms} ms)`);
}
