// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2169: YOU ARE BACK WHERE YOU HIRED HIM BEFORE HE IS (finding 1460, OT3-2661). One player and Botrir (MV_RecoverWidowmaker),
// the quest that stopped at 50 in the solo run of fa9f1157.
//   1. A meets Botrir in 13,9, hears about the witch and offers to help: his result script has him follow (a private copy).
//   2. A goes to Seyda Neen, he is carried along and stands on A's screen there.
//   3. A goes back to his home. The page is there first: the cell's state still says that he is away. He follows some
//      seconds later. He must be on A's screen, switched on, near A, and answer when A talks to him.
// Before the fix the home's state switched off the one object the page has for him, and his own move home was
// ignored after that: the peer had him beside A, and A never saw him again.
// SEAMS (logged): the two journeys are made with Position. The talk, the topic and the answer are played.
// RETAIL DATA + managed peer + TEST_HOOKS + phase tables. Script classes OFF or ON: the follow is a line's, both are fine.
// Images: engine (page Lua) AND peer image (server) must contain the commit "CL (OT3-2661)". About 6 minutes. Unrun at commit.
import assert from 'node:assert/strict';
import { converse, scriptMove } from './_contract.mjs';
import { heldByPeer } from './_dayone.mjs';
import { poseOf } from './_journey.mjs';
import { BOOT, RETAIL, realTables, srvEvents } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;

export const WHO = 'botrir', QUEST = 'MV_RecoverWidowmaker', HOME = '13,9', TOWN = '-2,-9', VIA = 'vodunius nuccius';
export const HAIL = '20486297913023010416', TOPIC = 'witch nearby', STORY = '8740270002906713552', YES = '1982225914140222963', AFTER = '70761743163833078';
/** A's places: beside him at home, and on the way into Seyda Neen (s183's landing). */
export const AT_HOME = { x: 109205, y: 75986, z: 850 }, IN_TOWN = { x: -10199, y: -71534, z: 232 };
export const NEAR = 1_500;

export const CLAIMS = { 1460: 'a companion you brought home is on your screen there, also when you arrive first' };
/** `row` = actorProbe's (null: not on the screen), `off` = switched off in the cell, `d` = how far from A. */
export function judge({ where, crossed, row, off, d }) {
  assert.ok(crossed, `he never came to ${where} on the server: nothing is proved about the screen`);
  assert.ok(!off, `he is switched off on A's screen in ${where}, and the peer has him beside A`);
  assert.ok(row, `he is not on A's screen in ${where}`);
  assert.ok(row.dead !== true, `he is dead in ${where}`);
  assert.ok(d <= NEAR, `he stands ${Math.round(d)} u from A in ${where}`);
}

const position = (p) => `Player->Position ${p.x} ${p.y} ${p.z} 0`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables (he would be the shared NPC)'); return; }
  if (!ctx.startSimPeer(TOWN)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const a = await ctx.launchClient('home-a', '', BOOT);
    const crossing = (to, since) => srvEvents(ctx, 'phase.escort_crossed', 1e9).find((e) => e.to === to && Date.parse(e.ts) >= since);
    /** Waits until he has come to `where` on the server, then up to 20 s for A's screen. */
    const look = async (where, since) => {
      let crossed;
      for (const end = Date.now() + 60_000; !(crossed = crossing(where, since)) && Date.now() < end;) await ctx.sleep(500);
      let seen;
      for (const end = Date.now() + 20_000; ;) {
        const row = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[WHO] ?? null, me = await poseOf(a);
        const off = JSON.parse(await a.eval('window.omw.state.actorProbeOff||"{}"'))[WHO] !== undefined;
        seen = { where, crossed: crossed !== undefined, row, off, d: row && me ? Math.hypot(row.x - me.x, row.y - me.y) : Infinity };
        if ((row && !off && seen.d <= NEAR) || Date.now() > end) break;
        await ctx.sleep(500);
      }
      ctx.log(`  ${where}: ${JSON.stringify(seen)} crossing ${JSON.stringify(crossed ?? null)}`);
      return seen;
    };

    await v.need('A hires him', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is there');
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A is settled');
      await heldByPeer(a, TOWN);
      ctx.log('SEAM: the way to 13,9 by Position');
      await scriptMove(ctx, a, VIA, position(AT_HOME), /^13,9$/, 'beside Botrir');
      await heldByPeer(a, HOME);
      const since = Date.now();
      await converse(ctx, a, WHO, [{ greets: HAIL }, { topic: TOPIC, expectInfo: STORY }, { choice: 1, expectInfo: YES }]);
      for (const end = Date.now() + 30_000; !srvEvents(ctx, 'phase.escort', 1e9).some((e) => Date.parse(e.ts) >= since);) {
        assert.ok(Date.now() < end, 'he said yes and no copy of his follows A (no phase.escort)');
        await ctx.sleep(500);
      }
      await ctx.sleep(4_000); // the copy stands and has its Follow
    });
    await v.need('he comes along to Seyda Neen', async () => {
      const since = Date.now();
      ctx.log('SEAM: to Seyda Neen by Position');
      await scriptMove(ctx, a, WHO, position(IN_TOWN), /^-2,-9$/, 'in Seyda Neen');
      judge(await look(TOWN, since));
      await ctx.sleep(3_000);
    });
    await v.beat([1460], 'back at his home, A first', async () => {
      const since = Date.now();
      ctx.log('SEAM: back to 13,9 by Position');
      await scriptMove(ctx, a, VIA, position(AT_HOME), /^13,9$/, 'back at his home');
      judge(await look(HOME, since));
    });
    await v.beat([1460], 'and he answers there', () => converse(ctx, a, WHO, [{ topic: TOPIC, expectInfo: AFTER }]));
    const errs = a.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
