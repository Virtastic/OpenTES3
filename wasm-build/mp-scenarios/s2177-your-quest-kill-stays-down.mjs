// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2177: WHOM YOUR QUEST BROUGHT IN AND YOU KILLED STAYS DOWN, AND STAYS THERE (findings 1482 and 1483). One player, nobody else in
// the world. Feruren Oran, the first writ of the Morag Tong, stands in his cornerclub only for whoever was given the writ.
//   1. A joins at Eno Hlaalu (the answer itself switches Oran on), goes to him and kills him.
//   2. A stays beside the body. The simulator stands its one copy up again for the next character: that must not reach A's page (1482).
//      The body lies there after 12 s, opens, and gives up its ring (1483).
//   3. A leaves, comes back, and the body lies there and opens again (1483).
// Before the fixes: Oran got up on A's screen a moment after he fell, and his body went away after 8 s.
// THE LINES: "[mp] revive applied: feruren oran" in A's CONSOLE is fault 1482. The same line in the server log (simpeer.output) is the
// simulator's own copy and is right.
// NOT JUDGED instead of a verdict: his death was not booked as A's alone (no phase.phase_copy_death), or, for 1482, the simulator never
// stood its copy up (no world.revive_done): then the old code would pass too.
// SEAMS (logged): the ways by PositionCell, the blows by hitn:, more health. The join, the opening and the taking are played.
// RETAIL DATA + managed peer + TEST_HOOKS + phase tables; script classes ON or OFF. Images: server with "CL (OT3-2693)" and
// "CL (OT3-2694)". About 5 minutes. Unrun at commit.
import assert from 'node:assert/strict';
import { converse, scriptMove } from './_contract.mjs';
import { stageOf } from './_dialogue.mjs';
import { countOf, toughen } from './_journey.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { BOOT, RETAIL, SEYDA, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { stageWithin } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;

export const ENO = 'eno hlaalu', ORAN = 'feruren oran', QUEST = 'mt_writoran', JOIN = 'join the morag tong', JOINED = '205646955323927419';
export const HALL = 'Vivec, Arena Hidden Area', CLUB = 'Vivec, Elven Nations Cornerclub', VIA = 'brethas deras', RING = 'common_ring_05';
/** Beside Eno, and beside Oran. */
export const AT_ENO = { x: 540, y: 298, z: 25 }, AT_ORAN = { x: -374, y: -160, z: -506 };
export const WATCH_MS = 13_000, BLIP_MS = 1_000;
export const CLAIMS = {
  1482: 'whom you killed does not get up again on your screen',
  1483: 'the body stays where it fell, opens, and lies there when you come back',
};
export const UP_AGAIN = /\[mp\] revive applied(?: \(queued\))?: feruren oran/i;

/** `seen`: [{ s: 'up' | 'dead' | 'gone', ms }], ms after A saw him dead, one entry a change, the first is that death.
 *  `applied`: UP_AGAIN lines in A's console since the blow. */
export function staysDown({ seen, applied }) {
  const up = seen.find((x) => x.s === 'up');
  assert.ok(!up, `he got up again on A's screen, or never fell there, ${up?.ms} ms after his death (${applied} revive lines in A's console)`);
  assert.equal(applied, 0, `A's page was told to stand him up (${applied} revive lines in A's console)`);
}
/** The same record: the body is on the screen for the whole time, to the end (`until` ms). One missed look (BLIP_MS) is no absence. */
export function staysThere({ seen, until }) {
  for (const [i, x] of seen.entries()) {
    const end = seen[i + 1]?.ms ?? until;
    assert.ok(x.s !== 'gone' || end - x.ms <= BLIP_MS, `the body was gone from A's screen ${x.ms} ms after the death`);
  }
  assert.equal(seen.at(-1)?.s, 'dead', `${until} ms after the death he is "${seen.at(-1)?.s}" on A's screen`);
}

const isCell = (cell) => new RegExp(`^${cell}$`, 'i');
const lineTo = (p, cell) => `Player->PositionCell ${p.x} ${p.y} ${p.z} 0 "${cell}"`;
/** Every change of him on A's screen, by the page's own clock (a look from here takes longer than some of them last). */
const RECORD = `(function(){var w=window.__s2177={seen:[]};w.timer=setInterval(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(ORAN)}];`
  + `var s=!r?'gone':r.dead===true?'dead':'up',l=w.seen[w.seen.length-1];if(!l||l.s!==s)w.seen.push({s:s,t:Date.now()});},100);return 1;})()`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables (Oran would be the shared NPC)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const a = await v.need('A takes the writ', async () => {
      const c = await ctx.launchClient('writ', '', { ...BOOT, startCell: HALL });
      await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is there');
      await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A is settled');
      await c.waitFor(standingExpr(ENO), 120_000, `A sees ${ENO}`);
      ctx.log(`SEAM (${c.name}): more health`);
      maxHp[c.name] = await toughen(ctx, c, 2);
      await converse(ctx, c, ENO, [{ topic: JOIN }, { choice: 1, expectInfo: JOINED }]);
      assert.ok(await stageWithin(c, QUEST, 10, 30_000), `${QUEST} is not 10`);
      return c;
    });
    const stop = keepFull(ctx, a);
    try {
      const lines = () => a.logMatches(UP_AGAIN).length;
      const mode = async () => String(await a.eval('window.omw.state.uiMode||""'));
      const opens = async (when) => {
        await a.cmd(`activate:${ORAN}`);
        for (const end = Date.now() + 10_000; Date.now() < end && await mode() !== 'Container';) await ctx.sleep(200);
        assert.equal(await mode(), 'Container', `${when} the body does not open`);
        await a.cmd('svc:close:Container');
        await a.waitFor('String(window.omw.state.uiMode||"") !== "Container"', 10_000, 'the window closes');
      };
      const kill = await v.need('A kills him', async () => {
        ctx.log(`SEAM (${a.name}): to ${ORAN} by PositionCell`);
        await scriptMove(ctx, a, ENO, lineTo(AT_ORAN, CLUB), isCell(CLUB), 'beside Oran');
        await a.waitFor(standingExpr(ORAN), 120_000, `${ORAN} stands there for A`);
        await a.eval(RECORD);
        const before = lines(), at = Date.now();
        const seen = async () => JSON.parse(await a.eval('JSON.stringify(window.__s2177.seen)'));
        const since = (event) => srvEvents(ctx, event, 1e9).filter((e) => Date.parse(e.ts) >= at);
        const book = () => since('phase.phase_copy_death').find((e) => String(e.recordId).toLowerCase() === ORAN && (e.names ?? []).includes(a.name));
        // The page's rows are newer only every so often: up again 0.2 s after his death he may never read dead there.
        const fell = async () => (await seen()).some((x, i) => i > 0 && x.s !== 'up') || lines() > before || !!book();
        for (let blow = 1; blow <= 4 && !await fell(); blow++) { // never one more once he fell: he may be up again (1482)
          await a.cmd(`hitn:${ORAN}:400`);
          for (const end = Date.now() + 6_000; Date.now() < end && !await fell();) await ctx.sleep(200);
        }
        assert.ok(await fell(), `${ORAN} did not die of four blows`);
        await ctx.sleep(WATCH_MS);
        const now = Number(await a.eval('Date.now()')), all = await seen();
        const down = all.findIndex((x, i) => i > 0 && x.s !== 'up'), first = down < 0 ? all.length - 1 : down;
        const t0 = down < 0 ? now - WATCH_MS : all[first].t; // never dead on this screen: one entry, 'up', from the blow on
        noDeath(ctx, a.name, 'beside him');
        const booked = book();
        const asked = booked && since('world.revive_done').find((e) => e.refKey === booked.refKey);
        const k = { seen: all.slice(first).map((x) => ({ s: x.s, ms: Math.max(0, x.t - t0) })), until: now - t0, applied: lines() - before, booked, asked };
        ctx.log(`  on A's screen: ${JSON.stringify(k.seen)}; ${k.applied} revive lines in A's console; ${QUEST} reads ${await stageOf(a, QUEST)}`);
        ctx.log(`  the server: ${JSON.stringify(booked ?? null)}; the simulator's copy stands again: ${JSON.stringify(asked ?? null)}`);
        return k;
      });
      if (!kill.booked) { for (const n of [1482, 1483]) v.skip(n, 'the server did not book his death as A\'s alone'); return; }
      if (!kill.asked) v.skip(1482, 'the simulator never stood its copy up again: the old code would pass too');
      else await v.beat([1482], 'he stays down', async () => staysDown(kill));
      const lay = await v.beat([1483], `${Math.round(WATCH_MS / 1000)} s beside the body`, async () => staysThere(kill));
      if (lay) await v.beat([1483], 'the body opens and gives up its ring', async () => {
        await opens('beside it');
        await a.eval("window.omw.state.lootTest = ''; 1");
        await a.cmd(`loot:${ORAN}:${RING}`);
        await a.waitFor('String(window.omw.state.lootTest||"") !== ""', 15_000, 'the take is answered');
        await ctx.sleep(3_000); // a refused take is given back
        assert.equal(await countOf(a, RING), 1, `the ring is not in the pack (${await a.eval('window.omw.state.lootTest')})`);
      });
      await v.beat([1483], 'after coming back', async () => {
        ctx.log(`SEAM (${a.name}): away and back by PositionCell`);
        await scriptMove(ctx, a, VIA, lineTo(AT_ENO, HALL), isCell(HALL), 'back at Eno');
        await a.waitFor(standingExpr(ENO), 60_000, `A sees ${ENO}`);
        await scriptMove(ctx, a, ENO, lineTo(AT_ORAN, CLUB), isCell(CLUB), 'at the body again');
        await a.waitFor(standingExpr(VIA), 60_000, `A sees ${VIA}`);
        await ctx.sleep(5_000);
        const row = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[ORAN] ?? null;
        assert.ok(row, 'the body is not there');
        assert.equal(row.dead, true, 'he stands there alive');
        await opens('after coming back');
      });
    } finally { await stop(); }
    const errs = a.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
